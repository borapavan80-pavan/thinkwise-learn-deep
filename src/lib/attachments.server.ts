// Server-only helpers for chat attachments stored in the private
// "chat-attachments" bucket. Messages persist only the storage reference;
// bytes are hydrated for the single turn the model needs them.

export const ATTACHMENT_BUCKET = "chat-attachments";
export const ATTACHMENT_URL_PREFIX = "/api/public/files/";

export const ATTACHMENT_LIMITS = {
  image: { maxBytes: 5 * 1024 * 1024, types: ["image/jpeg", "image/png", "image/webp"] },
  pdf: { maxBytes: 10 * 1024 * 1024, types: ["application/pdf"] },
} as const;

const PATH_PATTERN = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(png|jpg|jpeg|webp|pdf)$/i;

export function isAttachmentPath(path: string) {
  return PATH_PATTERN.test(path);
}

/** Extract the storage object path from a persisted attachment URL. */
export function attachmentPathFromUrl(url: unknown): string | null {
  if (typeof url !== "string" || !url.startsWith(ATTACHMENT_URL_PREFIX)) return null;
  const path = url.slice(ATTACHMENT_URL_PREFIX.length);
  return isAttachmentPath(path) ? path : null;
}

export function attachmentOwner(path: string) {
  return path.split("/")[0] ?? "";
}

function toBase64(bytes: Uint8Array) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/** Download an attachment and return it as a data URL for a single model call. */
export async function attachmentDataUrl(
  path: string,
  mediaType: string,
): Promise<string | null> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data, error } = await supabaseAdmin.storage.from(ATTACHMENT_BUCKET).download(path);
  if (error || !data) {
    console.error("Failed to read attachment", path, error?.message);
    return null;
  }
  const bytes = new Uint8Array(await data.arrayBuffer());
  return `data:${mediaType};base64,${toBase64(bytes)}`;
}
