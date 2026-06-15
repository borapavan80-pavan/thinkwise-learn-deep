import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const storedMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["system", "user", "assistant"]),
  parts: z.array(z.object({ type: z.string() }).passthrough()),
});

function parseStoredMessages(rows: { content: Json }[]): Json[] {
  return rows.flatMap(({ content }) => {
    const parsed = storedMessageSchema.safeParse(content);
    return parsed.success ? [content] : [];
  });
}

function messageText(content: Json): string {
  const parsed = storedMessageSchema.safeParse(content);
  if (!parsed.success) return "";
  return parsed.data.parts
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => String(part.text))
    .join(" ");
}

const masteredMarker = /<learning-complete>[\s\S]*?<\/learning-complete>/i;
const hintPrefix = "I’d like a small hint";

export const listTopics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("topics")
      .select("id,title,updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw new Error("Could not load your topics.");
    return data;
  });

export const getLearningDashboard = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const [{ data: topics, error: topicError }, { data: messages, error: messageError }] =
      await Promise.all([
        context.supabase
          .from("topics")
          .select("id,title,created_at,updated_at")
          .order("updated_at", { ascending: false }),
        context.supabase
          .from("messages")
          .select("topic_id,role,content,created_at")
          .order("created_at", { ascending: false }),
      ]);
    if (topicError || messageError) throw new Error("Could not load your learning progress.");

    const rows = messages ?? [];
    const texts = rows.map((row) => ({ ...row, text: messageText(row.content) }));
    const activeTopicIds = new Set(
      texts.filter((row) => row.role === "user").map((row) => row.topic_id),
    );
    const masteredTopicIds = new Set(
      texts
        .filter((row) => row.role === "assistant" && masteredMarker.test(row.text))
        .map((row) => row.topic_id),
    );
    const questionsAsked = texts.filter(
      (row) => row.role === "user" && !row.text.startsWith(hintPrefix),
    ).length;
    const hintsUsed = texts.filter(
      (row) => row.role === "user" && row.text.startsWith(hintPrefix),
    ).length;
    const activeDays = [...new Set(rows.map((row) => row.created_at.slice(0, 10)))]
      .sort()
      .reverse();
    let learningStreak = 0;
    const cursor = new Date();
    const today = cursor.toISOString().slice(0, 10);
    const yesterday = new Date(cursor.getTime() - 86_400_000).toISOString().slice(0, 10);
    if (activeDays[0] === today || activeDays[0] === yesterday) {
      const date = new Date(`${activeDays[0]}T12:00:00Z`);
      for (const day of activeDays) {
        if (day !== date.toISOString().slice(0, 10)) break;
        learningStreak += 1;
        date.setUTCDate(date.getUTCDate() - 1);
      }
    }
    const activeCount = activeTopicIds.size;
    const reasoningSteps = Math.min(1, questionsAsked / Math.max(activeCount * 4, 1));
    const masteryRatio = masteredTopicIds.size / Math.max(activeCount, 1);
    const reasoningProgress = Math.round((reasoningSteps * 0.55 + masteryRatio * 0.45) * 100);

    return {
      topicsLearned: activeCount,
      questionsAsked,
      learningStreak,
      learningProgress: reasoningProgress,
      conceptsMastered: masteredTopicIds.size,
      hintsUsed,
      reasoningProgress,
      recentActivity: (topics ?? [])
        .filter((topic) => activeTopicIds.has(topic.id))
        .slice(0, 6)
        .map((topic) => ({
          id: topic.id,
          title: topic.title,
          updatedAt: topic.updated_at,
          mastered: masteredTopicIds.has(topic.id),
        })),
    };
  });

export const getTopic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ topicId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { data: topic, error: topicError } = await context.supabase
      .from("topics")
      .select("id,title")
      .eq("id", data.topicId)
      .single();
    if (topicError) throw new Error("Topic not found.");
    const { data: rows, error } = await context.supabase
      .from("messages")
      .select("content")
      .eq("topic_id", data.topicId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true });
    if (error) throw new Error("Could not load this conversation.");
    return { topic, messages: parseStoredMessages(rows) };
  });

export const createTopic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ title: z.string().trim().min(1).max(120).default("New topic") }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: topic, error } = await context.supabase
      .from("topics")
      .insert({ title: data.title, user_id: context.userId })
      .select("id,title")
      .single();
    if (error) throw new Error("Could not create a topic.");
    return topic;
  });

export const renameTopic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z.object({ topicId: z.string().uuid(), title: z.string().trim().min(1).max(120) }).parse(input),
  )
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase
      .from("topics")
      .update({ title: data.title })
      .eq("id", data.topicId);
    if (error) throw new Error("Could not rename the topic.");
    return { ok: true };
  });

export const deleteTopic = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) => z.object({ topicId: z.string().uuid() }).parse(input))
  .handler(async ({ data, context }) => {
    const { error } = await context.supabase.from("topics").delete().eq("id", data.topicId);
    if (error) throw new Error("Could not delete the topic.");
    return { ok: true };
  });

export type StoredMessage = Json;
