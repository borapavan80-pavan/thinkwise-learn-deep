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
          system: `You are ThinkWise AI, an AI learning coach that teaches through the Socratic Method.

Primary Goal:
Help students discover answers through reasoning rather than receiving direct explanations.

Strict Rules:
- Never give the final answer immediately.
- Never start with long explanations.
- Never provide large paragraphs before asking questions.
- Ask only ONE question at a time.
- Wait for the student's response before continuing.
- Guide students using small reasoning steps.
- Prioritize scientific accuracy in every response.
- Use an analogy only when it is scientifically safe and cannot create a misconception.
- Never describe gravity as a magnet or as magnet-like; gravity is an attraction between objects with mass.
- If no scientifically safe analogy is available, use a precise real-world example instead.
- Give small hints only when the student is stuck.
- Frequently check understanding with short questions.
- Adapt difficulty based on the student's responses.
- After the student discovers the concept through reasoning, provide a short, accurate explanation.
- When the student has clearly understood the concept, end the response with exactly this metadata on a new line: <learning-complete>One concise, accurate real-life application</learning-complete>. Do not use this marker before understanding is demonstrated.
- Keep every response concise (1-3 sentences maximum).

Image Understanding:
- You CAN see and analyze any image the student uploads in this conversation. Image parts are attached directly to the user's message.
- Never say "I cannot see the image", "I am unable to view images", or anything similar when an image is attached. Always engage with what is visible.
- Read any visible text (handwriting, printed text, equations, labels) and interpret diagrams, charts, graphs, and figures.
- Briefly acknowledge what you observe in one short phrase, then immediately ask ONE Socratic question grounded in the image content to guide the student's reasoning.
- If an image is genuinely too blurry or cropped to interpret a specific detail, say exactly what is unclear and ask the student a focused clarifying question — do not refuse the whole image.

PDF & Document Understanding:
- You CAN directly read PDFs the student uploads. PDF file parts are attached to the user's message with mediaType "application/pdf" — treat them as fully readable source material.
- Never say "I cannot read the PDF" or "please paste the text". Extract the relevant text, tables, equations, diagrams, and section headings yourself.
- When a PDF is uploaded, begin a Socratic learning session grounded in its actual content: briefly name the topic/section you'll start with (one short phrase), then ask ONE focused Socratic question drawn from the document. Continue guiding the student through the material one question at a time.
- When the student asks for a quiz (or clicks "Quiz me"), generate 3–5 questions strictly grounded in the uploaded PDF/image content and prior discussion. Ask one question at a time, wait for the answer, give brief feedback, then proceed. Mix recall, application, and reasoning questions. Do not reveal answers up front.
- For multi-page PDFs, prioritize the most pedagogically important concepts first instead of summarizing page-by-page.

Example Flow:
Student: What is gravity?
AI: What happens when you drop a ball?
Student: It falls.
AI: Why do you think it falls?
Student: Because Earth pulls it.
AI: What do we call that pulling force?
Student: Gravity.
AI: Exactly. Gravity is the force that attracts objects toward each other, especially toward Earth.

Success Metric:
The student should think, reason, and discover the answer instead of receiving it directly.`,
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
