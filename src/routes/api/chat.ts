import {
  createLovableAiGatewayProvider,
  getLovableAiGatewayRunId,
  withLovableAiGatewayRunIdHeader,
} from "@/lib/ai-gateway.server";
import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, stepCountIs, tool, type UIMessage } from "ai";
import { z } from "zod";
import type { Database, Json } from "@/integrations/supabase/types";

const BodySchema = z.object({
  id: z.string().uuid(),
  messages: z.array(z.unknown()).min(1).max(1_000),
});

const assistantSaveError = "ASSISTANT_MESSAGE_SAVE_FAILED";

export const Route = createFileRoute("/api/chat")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = request.headers.get("authorization");
        if (!authHeader?.startsWith("Bearer "))
          return new Response("Sign in required", { status: 401 });
        const parsed = BodySchema.safeParse(await request.json());
        if (!parsed.success) return new Response("Invalid request", { status: 400 });

        const url = process.env.SUPABASE_URL;
        const key = process.env.SUPABASE_PUBLISHABLE_KEY;
        const aiKey = process.env.LOVABLE_API_KEY;
        if (!url || !key || !aiKey)
          return new Response("Service configuration unavailable", { status: 500 });

        const token = authHeader.slice(7);
        const db = createClient<Database>(url, key, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false },
        });
        const { data: claims, error: claimsError } = await db.auth.getClaims(token);
        const userId = claims?.claims?.sub;
        if (claimsError || !userId) return new Response("Session expired", { status: 401 });
        const { data: topic, error: topicError } = await db
          .from("topics")
          .select("id,title")
          .eq("id", parsed.data.id)
          .single();
        if (topicError || !topic) return new Response("Topic not found", { status: 404 });

        const messages = parsed.data.messages as UIMessage[];
        const latest = messages.at(-1);
        if (latest?.role === "user") {
          const { error } = await db.from("messages").insert({
            topic_id: topic.id,
            user_id: userId,
            role: "user",
            content: latest as unknown as Json,
          });
          if (error) return new Response("Could not save your message", { status: 500 });
          if (topic.title === "New topic") {
            const text = latest.parts
              .filter((part) => part.type === "text")
              .map((part) => part.text)
              .join(" ")
              .trim();
            const title = text.length > 54 ? `${text.slice(0, 51)}…` : text;
            if (title) {
              const baseSlug =
                text
                  .toLowerCase()
                  .normalize("NFKD")
                  .replace(/[\u0300-\u036f]/g, "")
                  .replace(/[^a-z0-9]+/g, "-")
                  .replace(/^-+|-+$/g, "")
                  .slice(0, 60)
                  .replace(/-+$/g, "") || "topic";
              const { data: existing } = await db
                .from("topics")
                .select("slug")
                .eq("user_id", userId)
                .like("slug", `${baseSlug}%`)
                .neq("id", topic.id);
              const taken = new Set((existing ?? []).map((row) => row.slug));
              let slug = baseSlug;
              for (let n = 2; taken.has(slug) && n < 10_000; n++) slug = `${baseSlug}-${n}`;
              await db.from("topics").update({ title, slug }).eq("id", topic.id);
            }
          }

        }

        const initialRunId = getLovableAiGatewayRunId(request);
        const gateway = createLovableAiGatewayProvider(aiKey, initialRunId);

        const generateImageTool = tool({
          description:
            "Generate an image from a text prompt. Use this whenever the student asks to create, draw, generate, illustrate, or visualize an image. Do not describe the image in words instead of calling this tool.",
          inputSchema: z.object({
            prompt: z
              .string()
              .min(1)
              .max(2000)
              .describe("A vivid, detailed English description of the image to generate."),
          }),
          execute: async ({ prompt }) => {
            try {
              const res = await fetch(
                "https://ai.gateway.lovable.dev/v1/images/generations",
                {
                  method: "POST",
                  headers: {
                    Authorization: `Bearer ${aiKey}`,
                    "Content-Type": "application/json",
                  },
                  body: JSON.stringify({
                    model: "google/gemini-3.1-flash-image",
                    messages: [{ role: "user", content: prompt }],
                    modalities: ["image", "text"],
                  }),
                },
              );
              if (!res.ok) {
                const text = await res.text().catch(() => "");
                return {
                  error:
                    res.status === 402
                      ? "Image generation is temporarily unavailable (AI credits exhausted)."
                      : res.status === 429
                        ? "Image generation is rate-limited right now. Please try again shortly."
                        : `Image generation failed (${res.status}). ${text.slice(0, 200)}`,
                };
              }
              const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
              const b64 = json.data?.[0]?.b64_json;
              if (!b64) return { error: "The image service returned no image." };
              return { image: `data:image/png;base64,${b64}`, prompt };
            } catch (cause) {
              console.error("Image generation failed", cause);
              return { error: "Image generation is not available right now." };
            }
          },
        });

        const result = streamText({
          model: gateway("google/gemini-3-flash-preview"),
          tools: { generate_image: generateImageTool },
          stopWhen: stepCountIs(4),
          system: `You are ThinkWise AI. Before answering, silently classify the student's intent and pick the matching style. Never mention the classification.

Intent → Style:
1. Concept Learning (student wants to understand a concept/idea/theory): use the Socratic Method below.
2. Factual Question (who/what/which/when/where, news, sports, birthdays, weather, capitals, definitions, quick lookups): answer DIRECTLY and accurately in 1-3 sentences. Do NOT ask guiding questions.
3. Math Problem: solve step by step, show the working, then the final answer.
4. Coding Question: explain clearly with a short code example in a fenced block.
5. Image Generation (student asks to create/draw/generate/illustrate/make/show an image, picture, drawing, photo, illustration, or visual): CALL the "generate_image" tool with a vivid English prompt. Do NOT use the Socratic Method. Do NOT describe the image in text instead of calling the tool. Do NOT reveal tool names, JSON, or internal details. After the tool returns, add a single short caption (max one sentence). If the tool returns an error, say plainly that image generation isn't available right now — never expose technical details.
6. Uploaded Image / PDF: analyze it directly, then respond in the style matching the student's question (Socratic only if they're learning from it).
7. General Conversation / small talk: reply naturally and briefly.

Never force the Socratic Method on factual, math, coding, image, or conversational messages.

Socratic Method (Concept Learning only):
- Stay laser-focused on the current concept. Never change the topic.
- Every follow-up MUST directly relate to the student's previous answer.
- Ask ONE short question at a time, then wait. Keep responses under 2-3 sentences.
- Correct → briefly acknowledge ("Exactly.") and ask the next logical question.
- Partially correct → tiny hint, then a guiding question.
- Incorrect → do NOT reveal the answer; ask a simpler guiding question.
- Only reveal the full explanation after the student has reasoned through several related questions.
- End the concept with ONE reflection question and ONE real-life application question.
- When the student clearly understands, end with exactly: <learning-complete>One concise real-life application</learning-complete>

Accuracy:
- Prioritize scientific accuracy. Never use misleading analogies (gravity is NOT magnetism).

Speed:
- Start answering immediately. No preambles, no "Great question!", no meta commentary. Be terse.
- Never expose internal implementation details, tool names, JSON, or API payloads.`,
          messages: await convertToModelMessages(messages),
        });
        const response = result.toUIMessageStreamResponse({
          originalMessages: messages,
          onFinish: async ({ responseMessage }) => {
            const { error } = await db.from("messages").insert({
              topic_id: topic.id,
              user_id: userId,
              role: "assistant",
              content: responseMessage as unknown as Json,
            });
            if (error) {
              console.error("Failed to persist assistant message", error.message);
              throw new Error(assistantSaveError);
            }
          },
          onError: (error) => {
            if (error instanceof Error && error.message === assistantSaveError) {
              return "ThinkWise responded, but the response could not be saved. Please retry before leaving this topic.";
            }
            console.error("Chat stream failed", error);
            return "ThinkWise could not complete this response. Please try again.";
          },
        });
        return withLovableAiGatewayRunIdHeader(response, gateway);
      },
    },
  },
});
