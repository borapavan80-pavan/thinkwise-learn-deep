import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { Json } from "@/integrations/supabase/types";
import { createServerFn } from "@tanstack/react-start";
import type { UIMessage } from "ai";
import { z } from "zod";

const storedMessageSchema = z.object({
  id: z.string(),
  role: z.enum(["system", "user", "assistant"]),
  parts: z.array(z.object({ type: z.string() }).passthrough()),
});

function parseStoredMessages(rows: { content: Json }[]): UIMessage[] {
  return rows.flatMap(({ content }) => {
    const parsed = storedMessageSchema.safeParse(content);
    return parsed.success ? [parsed.data as UIMessage] : [];
  });
}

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
