import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";
import { createServerFn } from "@tanstack/react-start";
import { generateObject } from "ai";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";

const quizQuestionSchema = z.object({
  type: z.enum(["mcq", "reasoning"]),
  question: z.string().min(3),
  options: z.array(z.string().min(1)).length(4),
  correctIndex: z.number().int().min(0).max(3),
  explanation: z.string().min(3),
});
const quizSchema = z.object({
  title: z.string(),
  questions: z.array(quizQuestionSchema).min(5).max(10),
});

export type QuizQuestion = z.infer<typeof quizQuestionSchema>;
export type Quiz = z.infer<typeof quizSchema>;

const storedMessageSchema = z.object({
  role: z.enum(["system", "user", "assistant"]),
  parts: z.array(z.object({ type: z.string() }).passthrough()),
});

function messageText(content: unknown): string {
  const parsed = storedMessageSchema.safeParse(content);
  if (!parsed.success) return "";
  return parsed.data.parts
    .filter((p) => p.type === "text" && typeof (p as { text?: unknown }).text === "string")
    .map((p) => String((p as { text?: unknown }).text))
    .join(" ");
}

export const generateQuiz = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({ topicId: z.string().uuid().optional(), questionCount: z.number().int().min(5).max(10).default(10) })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const aiKey = process.env.LOVABLE_API_KEY;
    if (!aiKey) throw new Error("AI service unavailable.");

    let topicTitle = "Mixed review";
    let topicId: string | null = null;
    let transcript = "";

    if (data.topicId) {
      const { data: topic } = await context.supabase
        .from("topics")
        .select("id,title")
        .eq("id", data.topicId)
        .maybeSingle();
      if (!topic) throw new Error("Topic not found.");
      topicId = topic.id;
      topicTitle = topic.title;
      const { data: rows } = await context.supabase
        .from("messages")
        .select("role,content,created_at")
        .eq("topic_id", topic.id)
        .order("created_at", { ascending: true });
      transcript = (rows ?? [])
        .map((r) => `${r.role}: ${messageText(r.content)}`)
        .filter((line) => line.trim().length > 5)
        .join("\n");
    } else {
      const { data: topics } = await context.supabase
        .from("topics")
        .select("id,title,updated_at")
        .order("updated_at", { ascending: false })
        .limit(5);
      if (!topics || topics.length === 0) {
        throw new Error("Learn at least one topic before taking a quiz.");
      }
      const ids = topics.map((t) => t.id);
      const { data: rows } = await context.supabase
        .from("messages")
        .select("topic_id,role,content,created_at")
        .in("topic_id", ids)
        .order("created_at", { ascending: true });
      const byId = new Map(topics.map((t) => [t.id, t.title]));
      transcript = (rows ?? [])
        .map((r) => `[${byId.get(r.topic_id) ?? "Topic"}] ${r.role}: ${messageText(r.content)}`)
        .filter((line) => line.trim().length > 10)
        .slice(-120)
        .join("\n");
      topicTitle = `Mixed review · ${topics.slice(0, 3).map((t) => t.title).join(", ")}`;
    }

    if (transcript.length < 40) {
      throw new Error("Not enough learning history yet — explore a topic first.");
    }

    const gateway = createLovableAiGatewayProvider(aiKey);
    const { object } = await generateObject({
      model: gateway("google/gemini-3-flash-preview"),
      schema: quizSchema,
      system: `You are ThinkWise AI's quiz author. Create a clean, fair quiz STRICTLY grounded in the student's learning transcript. Produce a mix of "mcq" (recall/concept) and "reasoning" (apply concept to a short scenario) questions. Every question MUST have exactly 4 distinct options and one unambiguous correct answer. Explanations must be 1–2 sentences and scientifically accurate. Never invent facts not implied by the transcript.`,
      prompt: `Topic: ${topicTitle}\n\nLearning transcript:\n${transcript.slice(-8000)}\n\nGenerate ${data.questionCount} questions (~60% mcq, ~40% reasoning).`,
    });

    return {
      topicId,
      topicTitle,
      questions: object.questions,
    };
  });

export const saveQuizAttempt = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        topicId: z.string().uuid().nullable(),
        topicTitle: z.string().min(1).max(200),
        score: z.number().int().min(0),
        total: z.number().int().min(1),
        questions: z.array(quizQuestionSchema),
        answers: z.array(
          z.object({ selectedIndex: z.number().int().min(-1).max(10), correct: z.boolean() }),
        ),
      })
      .parse(input),
  )
  .handler(async ({ data, context }) => {
    const { data: row, error } = await context.supabase
      .from("quiz_attempts")
      .insert({
        user_id: context.userId,
        topic_id: data.topicId,
        topic_title: data.topicTitle,
        score: data.score,
        total: data.total,
        questions: data.questions as unknown as Json,
        answers: data.answers as unknown as Json,
      })
      .select("id,created_at")
      .single();
    if (error) throw new Error("Could not save quiz attempt.");
    return row;
  });

export const listQuizAttempts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("quiz_attempts")
      .select("id,topic_title,score,total,created_at")
      .order("created_at", { ascending: false })
      .limit(20);
    if (error) throw new Error("Could not load quiz history.");
    return data ?? [];
  });

export const listQuizTopics = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("topics")
      .select("id,title,updated_at")
      .order("updated_at", { ascending: false });
    if (error) throw new Error("Could not load topics.");
    return data ?? [];
  });
