import { auth, defineMcp } from "@lovable.dev/mcp-js";
import listTopics from "./tools/list_topics";
import getTopic from "./tools/get_topic";
import listQuizAttempts from "./tools/list_quiz_attempts";

// The OAuth issuer MUST be the direct Supabase host, not the `.lovable.cloud`
// proxy. VITE_SUPABASE_PROJECT_ID is inlined by Vite at build time.
const projectRef = import.meta.env.VITE_SUPABASE_PROJECT_ID ?? "project-ref-unset";

export default defineMcp({
  name: "thinkwise-mcp",
  title: "ThinkWise AI",
  version: "0.1.0",
  instructions:
    "Read-only access to a ThinkWise learner's topics, Socratic conversations, and quiz history. Use `list_topics` to browse, `get_topic` to read a conversation by slug, and `list_quiz_attempts` for quiz history.",
  auth: auth.oauth.issuer({
    issuer: `https://${projectRef}.supabase.co/auth/v1`,
    acceptedAudiences: "authenticated",
  }),
  tools: [listTopics, getTopic, listQuizAttempts],
});
