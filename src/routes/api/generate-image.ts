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

        const { consumeAiQuota, quotaResponse } = await import("@/lib/ai-quota.server");
        const quota = await consumeAiQuota(userId, "image");
        if (!quota.allowed) return quotaResponse(quota, true);

        const { generateImageB64 } = await import("@/lib/image-generation.server");

        const image = await generateImageB64(aiKey, parsed.data.prompt);
        if (!image.ok) {
          return new Response(JSON.stringify({ error: image.message }), {
            status: 502,
            headers: { "Content-Type": "application/json" },
          });
        }

        // Store the image instead of inlining megabytes of base64 in the response/DB row.
        const bytes = Uint8Array.from(atob(image.b64), (char) => char.charCodeAt(0));
        const objectPath = `${userId}/${crypto.randomUUID()}.png`;
        const { error: uploadError } = await db.storage
          .from("generated-images")
          .upload(objectPath, bytes, { contentType: "image/png", upsert: false });
        if (uploadError) {
          console.error("Failed to store generated image", uploadError.message);
          return new Response(
            JSON.stringify({ error: "Couldn’t save the generated image. Please try again." }),
            { status: 502, headers: { "Content-Type": "application/json" } },
          );
        }
        const dataUrl = `/api/public/images/${objectPath}`;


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
            content: userMessage as unknown as NonNullable<Json>,
          },
          {
            topic_id: topic.id,
            user_id: userId,
            role: "assistant",
            content: assistantMessage as unknown as NonNullable<Json>,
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
