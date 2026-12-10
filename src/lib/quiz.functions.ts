import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { createLovableAiGatewayProvider } from "@/lib/ai-gateway.server";
import { createServerFn } from "@tanstack/react-start";
import { generateText } from "ai";
import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";

const quizQuestionSchema = z.object({
  type: z.enum(["mcq", "reasoning", "concept"]).catch("mcq"),
  question: z.string().min(3),
  options: z.array(z.string().min(1)),
  correctIndex: z.number().int().min(0),
  explanation: z.string().default(""),
});

export type QuizQuestion = z.infer<typeof quizQuestionSchema>;
export type Quiz = {
  title: string;
  questions: QuizQuestion[];
};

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

/** Robustly extract a JSON object/array from a possibly-messy LLM response. */
function extractJson(raw: string): unknown | null {
  if (!raw) return null;
  let text = raw
    .replace(/```json\s*/gi, "")
    .replace(/```\s*/g, "")
    .trim();
  // Try direct parse
  try {
    return JSON.parse(text);
  } catch {
    /* fall through */
  }
  // Find first {..} or [..] region
  const start = text.search(/[\{\[]/);
  if (start === -1) return null;
  const openChar = text[start];
  const closeChar = openChar === "[" ? "]" : "}";
  const end = text.lastIndexOf(closeChar);
  if (end === -1 || end < start) return null;
  let candidate = text.slice(start, end + 1);
  try {
    return JSON.parse(candidate);
  } catch {
    /* try repair */
  }
  candidate = candidate
    .replace(/,\s*}/g, "}")
    .replace(/,\s*]/g, "]")
    // eslint-disable-next-line no-control-regex
    .replace(/[\x00-\x1F\x7F]/g, " ");
  // balance braces/brackets
  let braces = 0;
  let brackets = 0;
  for (const c of candidate) {
    if (c === "{") braces++;
    else if (c === "}") braces--;
    else if (c === "[") brackets++;
    else if (c === "]") brackets--;
  }
  while (brackets > 0) {
    candidate += "]";
    brackets--;
  }
  while (braces > 0) {
    candidate += "}";
    braces--;
  }
  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function sanitizeQuestions(raw: unknown): QuizQuestion[] {
  if (!raw) return [];
  const arr = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as { questions?: unknown }).questions)
      ? ((raw as { questions: unknown[] }).questions)
      : [];
  const out: QuizQuestion[] = [];
  for (const item of arr) {
    const parsed = quizQuestionSchema.safeParse(item);
    if (!parsed.success) continue;
    const q = parsed.data;
    // Normalize options to exactly 4 unique non-empty strings
    let options = Array.from(new Set(q.options.map((s) => s.trim()).filter(Boolean)));
    if (options.length < 2) continue;
    if (q.correctIndex >= options.length) continue;
    const correct = options[q.correctIndex];
    while (options.length < 4) options.push(`Option ${options.length + 1}`);
    options = options.slice(0, 4);
    const correctIndex = options.indexOf(correct);
    if (correctIndex === -1) continue;
    out.push({
      type: q.type,
      question: q.question.trim(),
      options,
      correctIndex,
      explanation: q.explanation?.trim() || "Review this concept in your learning session.",
    });
  }
  return out;
}

/** Build a safe fallback quiz from the student's topics when AI fails. */
function buildFallbackQuiz(
  topics: { id: string; title: string }[],
  transcriptByTopic: Map<string, string>,
): QuizQuestion[] {
  const questions: QuizQuestion[] = [];
  const titles = topics.map((t) => t.title);
  topics.forEach((topic, idx) => {
    const snippet = (transcriptByTopic.get(topic.id) ?? "").slice(0, 220);
    const distractors = titles.filter((t) => t !== topic.title).slice(0, 3);
    while (distractors.length < 3) distractors.push(`Unrelated concept ${distractors.length + 1}`);
    const options = shuffle([topic.title, ...distractors]);
    const correctIndex = options.indexOf(topic.title);
    questions.push({
      type: "concept",
      question: snippet
        ? `Which topic did this idea come from? "${snippet.replace(/\s+/g, " ")}…"`
        : `Which of these is a topic you've been exploring?`,
      options,
      correctIndex,
      explanation: `You've been learning about "${topic.title}" — revisit that session to go deeper.`,
    });
    if (idx >= 9) return;
  });
  // Pad to at least 5 questions with reflective prompts
  while (questions.length < 5) {
    const t = topics[questions.length % Math.max(topics.length, 1)];
    const label = t?.title ?? "your recent topic";
    const options = shuffle([
      "Ask a clarifying question",
      "Skip and move on",
      "Memorize without understanding",
      "Guess randomly",
    ]);
    questions.push({
      type: "reasoning",
      question: `While studying "${label}", what is the best way to deepen understanding?`,
      options,
      correctIndex: options.indexOf("Ask a clarifying question"),
      explanation:
        "Active questioning drives real understanding — the core of the Socratic method.",
    });
  }
  return questions.slice(0, 10);
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const generateQuiz = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: unknown) =>
    z
      .object({
        topicId: z.string().uuid().optional(),
        questionCount: z.number().int().min(5).max(10).default(10),
      })
      .parse(input ?? {}),
  )
  .handler(async ({ data, context }) => {
    const aiKey = process.env.LOVABLE_API_KEY;

    const { consumeAiQuota } = await import("@/lib/ai-quota.server");
    const quota = await consumeAiQuota(context.userId, "quiz");
    if (!quota.allowed) throw new Error(quota.message);



    let topicTitle = "Mixed review";
    let topicId: string | null = null;
    let transcript = "";
    let topicsForFallback: { id: string; title: string }[] = [];
    const transcriptByTopic = new Map<string, string>();

    if (data.topicId) {
      const { data: topic } = await context.supabase
        .from("topics")
        .select("id,title")
        .eq("id", data.topicId)
        .maybeSingle();
      if (topic) {
        topicId = topic.id;
        topicTitle = topic.title;
        topicsForFallback = [{ id: topic.id, title: topic.title }];
        const { data: rows } = await context.supabase
          .from("messages")
          .select("role,content,created_at")
          .eq("topic_id", topic.id)
          .order("created_at", { ascending: true });
        transcript = (rows ?? [])
          .map((r) => `${r.role}: ${messageText(r.content)}`)
          .filter((line) => line.trim().length > 5)
          .join("\n");
        transcriptByTopic.set(topic.id, transcript);
      }
    } else {
      const { data: topics } = await context.supabase
        .from("topics")
        .select("id,title,updated_at")
        .order("updated_at", { ascending: false })
        .limit(5);
      topicsForFallback = (topics ?? []).map((t) => ({ id: t.id, title: t.title }));
      if (topics && topics.length > 0) {
        const ids = topics.map((t) => t.id);
        const { data: rows } = await context.supabase
          .from("messages")
          .select("topic_id,role,content,created_at")
          .in("topic_id", ids)
          .order("created_at", { ascending: true });
        const byId = new Map(topics.map((t) => [t.id, t.title]));
        for (const r of rows ?? []) {
          const prev = transcriptByTopic.get(r.topic_id) ?? "";
          transcriptByTopic.set(r.topic_id, `${prev}\n${r.role}: ${messageText(r.content)}`);
        }
        transcript = (rows ?? [])
          .map((r) => `[${byId.get(r.topic_id) ?? "Topic"}] ${r.role}: ${messageText(r.content)}`)
          .filter((line) => line.trim().length > 10)
          .slice(-120)
          .join("\n");
        topicTitle = `Mixed review · ${topics.slice(0, 3).map((t) => t.title).join(", ")}`;
      }
    }

    // Try AI generation; fall back gracefully on any failure.
    let questions: QuizQuestion[] = [];
    if (aiKey && transcript.length >= 40) {
      try {
        const gateway = createLovableAiGatewayProvider(aiKey);
        const { text } = await generateText({
          model: gateway("google/gemini-2.5-flash"),
          system: `You are ThinkWise AI's quiz author. Create a fair quiz STRICTLY grounded in the student's learning transcript. Mix multiple choice (mcq), short reasoning (reasoning), and concept-check (concept) questions. Every question MUST have exactly 4 distinct plausible options and one unambiguous correct answer. Explanations must be 1–2 sentences, in simple language, and scientifically accurate. Never invent facts not implied by the transcript.

Respond with ONLY valid JSON, no prose, no markdown, in this exact shape:
{"questions":[{"type":"mcq|reasoning|concept","question":"...","options":["A","B","C","D"],"correctIndex":0,"explanation":"..."}]}`,
          prompt: `Topic: ${topicTitle}\n\nLearning transcript:\n${transcript.slice(-8000)}\n\nGenerate ${data.questionCount} questions (~50% mcq, ~30% reasoning, ~20% concept). JSON only.`,
        });
        const parsed = extractJson(text);
        questions = sanitizeQuestions(parsed);
      } catch {
        questions = [];
      }
    }

    // Fallback: build a safe quiz from topic metadata so the student always gets one.
    if (questions.length < 3) {
      questions = buildFallbackQuiz(topicsForFallback, transcriptByTopic);
    }
    // Final safety net — a generic reflection quiz if there's nothing at all.
    if (questions.length === 0) {
      questions = buildFallbackQuiz(
        [{ id: "seed", title: "your learning journey" }],
        new Map(),
      );
    }

    return {
      topicId,
      topicTitle,
      questions: questions.slice(0, data.questionCount),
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
        questions: data.questions as unknown as NonNullable<Json>,
        answers: data.answers as unknown as NonNullable<Json>,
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
