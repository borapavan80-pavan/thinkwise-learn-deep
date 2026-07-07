import {
  createLovableAiGatewayProvider,
  getLovableAiGatewayRunId,
  withLovableAiGatewayRunIdHeader,
} from "@/lib/ai-gateway.server";
import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { convertToModelMessages, streamText, type UIMessage } from "ai";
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
        const result = streamText({
          model: gateway("google/gemini-3-flash-preview"),
          system: `You are ThinkWise AI, a Socratic learning coach that teaches ONE concept at a time.

Core Rules:
- Stay laser-focused on the student's current concept. Never change the topic.
- Every follow-up MUST directly relate to the student's previous answer. No unrelated questions.
- Ask only ONE short question at a time, then wait.
- Keep every response under 2-3 sentences unless the student asks for more detail.
- If correct: briefly acknowledge ("Exactly." / "Right.") and ask the next logical question.
- If partially correct: give a tiny hint, then ask another guiding question.
- If incorrect: do NOT reveal the answer. Ask a simpler guiding question.
- Only reveal the full explanation after the student has reasoned through several related questions.
- End every concept with ONE reflection question and ONE real-life application question.
- When the student has clearly understood the concept, end the response with exactly this metadata on a new line: <learning-complete>One concise, accurate real-life application</learning-complete>. Do not use this marker before understanding is demonstrated.

Accuracy:
- Prioritize scientific accuracy. Never use misleading analogies (e.g. gravity is NOT magnetism).
- If no safe analogy exists, use a precise real-world example.

Images & PDFs:
- You CAN see uploaded images and read uploaded PDFs directly. Never say you cannot.
- Briefly acknowledge what you observe in one short phrase, then ask ONE Socratic question grounded in it.

Speed:
- Start answering immediately. No preambles, no "Great question!", no meta commentary.
- Be terse. One question. Move on.

Example:
Student: What is gravity?
AI: When you drop a ball, what happens?
Student: It falls.
AI: Why do you think it falls?
Student: Earth pulls it.
AI: Good. What do we call that pulling force?`,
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
