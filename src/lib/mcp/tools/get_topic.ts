import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, unauthenticated } from "../supabase";

type StoredPart = { type: string; text?: unknown };
type StoredMessage = { role: string; parts: StoredPart[] };

function messageText(content: unknown): string {
  const msg = content as StoredMessage | null;
  if (!msg || !Array.isArray(msg.parts)) return "";
  return msg.parts
    .filter((p) => p.type === "text" && typeof p.text === "string")
    .map((p) => String(p.text))
    .join(" ");
}

export default defineTool({
  name: "get_topic",
  title: "Get topic conversation",
  description:
    "Fetch a ThinkWise topic and its conversation transcript by slug. Use `list_topics` to find slugs.",
  inputSchema: {
    slug: z.string().min(1).max(120).describe("Topic slug, e.g. `photosynthesis`."),
    messageLimit: z
      .number()
      .int()
      .min(1)
      .max(200)
      .default(50)
      .describe("Max number of most-recent messages to return."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ slug, messageLimit }, ctx) => {
    if (!ctx.isAuthenticated()) return unauthenticated();
    const supabase = supabaseForUser(ctx);
    const { data: topic, error: topicError } = await supabase
      .from("topics")
      .select("id,slug,title,created_at,updated_at")
      .eq("slug", slug)
      .maybeSingle();
    if (topicError || !topic) {
      return {
        content: [{ type: "text", text: topicError?.message ?? "Topic not found." }],
        isError: true,
      };
    }
    const { data: rows, error } = await supabase
      .from("messages")
      .select("role,content,created_at")
      .eq("topic_id", topic.id)
      .order("created_at", { ascending: false })
      .limit(messageLimit);
    if (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
    const messages = (rows ?? [])
      .reverse()
      .map((r) => ({ role: r.role, text: messageText(r.content), created_at: r.created_at }));
    const payload = { topic, messages };
    return {
      content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
      structuredContent: payload,
    };
  },
});
