import { createClient } from "@supabase/supabase-js";
import { createFileRoute } from "@tanstack/react-router";
import type { Database } from "@/integrations/supabase/types";
import {
  ATTACHMENT_BUCKET,
  ATTACHMENT_LIMITS,
  ATTACHMENT_URL_PREFIX,
} from "@/lib/attachments.server";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
};

function jsonError(message: string, status: number) {
  return new Response(JSON.stringify({ error: message }), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

export const Route = createFileRoute("/api/attachments")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const authHeader = request.headers.get("authorization");
        if (!authHeader?.startsWith("Bearer ")) return jsonError("Sign in required", 401);

        const url = process.env.SUPABASE_URL;
        const key = process.env.SUPABASE_PUBLISHABLE_KEY;
        if (!url || !key) return jsonError("Uploads are not configured.", 500);

        const token = authHeader.slice(7);
        const db = createClient<Database>(url, key, {
          global: { headers: { Authorization: authHeader } },
          auth: { persistSession: false },
        });
        const { data: claims, error: claimsError } = await db.auth.getClaims(token);
        const userId = claims?.claims?.sub;
        if (claimsError || !userId) return jsonError("Session expired", 401);

        let form: FormData;
        try {
          form = await request.formData();
        } catch {
          return jsonError("Invalid upload", 400);
        }
        const file = form.get("file");
        if (!(file instanceof File)) return jsonError("No file provided", 400);

        const type = file.type;
        const isImage = (ATTACHMENT_LIMITS.image.types as readonly string[]).includes(type);
        const isPdf = (ATTACHMENT_LIMITS.pdf.types as readonly string[]).includes(type);
        if (!isImage && !isPdf)
          return jsonError("Only JPG, PNG, WEBP images and PDF files are supported.", 415);

        const maxBytes = isImage
          ? ATTACHMENT_LIMITS.image.maxBytes
          : ATTACHMENT_LIMITS.pdf.maxBytes;
        if (file.size > maxBytes)
          return jsonError(
            `${isImage ? "Images" : "PDFs"} must be ${Math.round(maxBytes / (1024 * 1024))} MB or smaller.`,
            413,
          );

        const objectPath = `${userId}/${crypto.randomUUID()}.${EXTENSIONS[type]}`;
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error: uploadError } = await supabaseAdmin.storage
          .from(ATTACHMENT_BUCKET)
          .upload(objectPath, new Uint8Array(await file.arrayBuffer()), {
            contentType: type,
            upsert: false,
          });
        if (uploadError) {
          console.error("Attachment upload failed", uploadError.message);
          return jsonError("Couldn’t upload that file. Please try again.", 502);
        }

        return new Response(
          JSON.stringify({
            url: `${ATTACHMENT_URL_PREFIX}${objectPath}`,
            mediaType: type,
            filename: file.name,
          }),
          { headers: { "Content-Type": "application/json" } },
        );
      },
    },
  },
});
