import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import type { Database, Json } from "@/integrations/supabase/types";

const BodySchema = z.object({
  topicId: z.string().uuid(),
  prompt: z.string().min(1).max(2000),
});

function makeId() {
  return `img-${crypto.randomUUID()}`;
}

export const Route = createFileRoute("/api/generate-image")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = request.headers.get("authorization");
        if (!authHeader?.startsWith("Bearer "))
          return new Response(JSON.stringify({ error: "Sign in required" }), { status: 401 });

        const parsed = BodySchema.safeParse(await request.json().catch(() => null));
        if (!parsed.success)
          return new Response(JSON.stringify({ error: "Invalid request" }), { status: 400 });

        const url = process.env.SUPABASE_URL;
        const key = process.env.SUPABASE_PUBLISHABLE_KEY;
        const aiKey = process.env.LOVABLE_API_KEY;
        if (!url || !key || !aiKey)
          return new Response(JSON.stringify({ error: "Image generation is not configured." }), {
            status: 500,
          });

        const token = authHeader.slice(7);
        const db = createClient<Database>(url, key, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false },
        });
        const { data: claims, error: claimsError } = await db.auth.getClaims(token);
        const userId = claims?.claims?.sub;
        if (claimsError || !userId)
          return new Response(JSON.stringify({ error: "Session expired" }), { status: 401 });

        const { data: topic, error: topicError } = await db
          .from("topics")
          .select("id")
          .eq("id", parsed.data.topicId)
          .single();
        if (topicError || !topic)
          return new Response(JSON.stringify({ error: "Topic not found" }), { status: 404 });

        let dataUrl: string;
        try {
          const res = await fetch("https://ai.gateway.lovable.dev/v1/images/generations", {
            method: "POST",
            headers: { Authorization: `Bearer ${aiKey}`, "Content-Type": "application/json" },
            body: JSON.stringify({
              model: "google/gemini-3.1-flash-image",
              messages: [{ role: "user", content: parsed.data.prompt }],
              modalities: ["image", "text"],
            }),
          });
          if (!res.ok) {
            const detail = await res.text().catch(() => "");
            console.error("Image generation upstream failed", res.status, detail.slice(0, 300));
            const message =
              res.status === 402
                ? "Image generation is temporarily unavailable (AI credits exhausted)."
                : res.status === 429
                  ? "Image generation is busy right now. Please try again in a moment."
                  : "Image generation isn’t available right now. Please try again.";
            return new Response(JSON.stringify({ error: message }), { status: 502 });
          }
          const json = (await res.json()) as { data?: Array<{ b64_json?: string }> };
          const b64 = json.data?.[0]?.b64_json;
          if (!b64)
            return new Response(
              JSON.stringify({ error: "The image service returned no image. Please try again." }),
              { status: 502 },
            );
          dataUrl = `data:image/png;base64,${b64}`;
        } catch (cause) {
          console.error("Image generation request failed", cause);
          return new Response(
            JSON.stringify({ error: "Image generation isn’t available right now." }),
            { status: 502 },
          );
        }

        const userMessage = {
          id: makeId(),
          role: "user" as const,
          parts: [{ type: "text" as const, text: parsed.data.prompt }],
        };
        const assistantMessage = {
          id: makeId(),
          role: "assistant" as const,
          parts: [
            { type: "file" as const, mediaType: "image/png", url: dataUrl, filename: "image.png" },
            { type: "text" as const, text: "Here’s the image you asked for." },
          ],
        };

        const { error: saveError } = await db.from("messages").insert([
          {
            topic_id: topic.id,
            user_id: userId,
            role: "user",
            content: userMessage as unknown as Json,
          },
          {
            topic_id: topic.id,
            user_id: userId,
            role: "assistant",
            content: assistantMessage as unknown as Json,
          },
        ]);
        if (saveError) console.error("Failed to persist generated image", saveError.message);

        return new Response(
          JSON.stringify({ userMessage, assistantMessage, saved: !saveError }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
