import { defineTool } from "@lovable.dev/mcp-js";
import { z } from "zod";
import { supabaseForUser, unauthenticated } from "../supabase";

export default defineTool({
  name: "list_quiz_attempts",
  title: "List quiz attempts",
  description:
    "List the signed-in user's ThinkWise quiz attempts (score, total, topic), most recent first.",
  inputSchema: {
    limit: z.number().int().min(1).max(100).default(20).describe("Max attempts to return."),
  },
  annotations: { readOnlyHint: true, idempotentHint: true, openWorldHint: false },
  handler: async ({ limit }, ctx) => {
    if (!ctx.isAuthenticated()) return unauthenticated();
    const { data, error } = await supabaseForUser(ctx)
      .from("quiz_attempts")
      .select("id,topic_id,topic_title,score,total,created_at")
      .order("created_at", { ascending: false })
      .limit(limit);
    if (error) {
      return { content: [{ type: "text", text: error.message }], isError: true };
    }
    const attempts = data ?? [];
    return {
      content: [{ type: "text", text: JSON.stringify(attempts, null, 2) }],
      structuredContent: { attempts },
    };
  },
});
