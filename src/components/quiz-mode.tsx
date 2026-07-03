import { ThinkWiseMark } from "@/components/thinkwise-mark";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Shimmer } from "@/components/ai-elements/shimmer";
import {
  generateQuiz,
  listQuizAttempts,
  listQuizTopics,
  saveQuizAttempt,
  type QuizQuestion,
} from "@/lib/quiz.functions";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  ArrowRight,
  BrainCircuit,
  CheckCircle2,
  History,
  Loader2,
  Sparkles,
  Trophy,
  XCircle,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";

type Topic = { id: string; title: string };
type Attempt = {
  id: string;
  topic_title: string;
  score: number;
  total: number;
  created_at: string;
};
type Answer = { selectedIndex: number; correct: boolean } | null;
type QuizData = {
  topicId: string | null;
  topicTitle: string;
  questions: QuizQuestion[];
};

type Stage = "setup" | "loading" | "active" | "summary";

export function QuizMode() {
  const genFn = useServerFn(generateQuiz);
  const saveFn = useServerFn(saveQuizAttempt);
  const historyFn = useServerFn(listQuizAttempts);
  const topicsFn = useServerFn(listQuizTopics);

  const [topics, setTopics] = useState<Topic[]>([]);
  const [history, setHistory] = useState<Attempt[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string>("mixed");
  const [stage, setStage] = useState<Stage>("setup");
  const [quiz, setQuiz] = useState<QuizData | null>(null);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [error, setError] = useState("");
  const [bootLoading, setBootLoading] = useState(true);

  const currentAnswer = answers[currentIdx] ?? null;
  const revealed = currentAnswer !== null;

  useEffect(() => {
    let active = true;
    Promise.all([topicsFn(), historyFn()])
      .then(([t, h]) => {
        if (!active) return;
        setTopics(t as Topic[]);
        setHistory(h as Attempt[]);
      })
      .catch(() => active && setError("Could not load your learning history."))
      .finally(() => active && setBootLoading(false));
    return () => {
      active = false;
    };
  }, [topicsFn, historyFn]);

  const todaysTopic = topics[0];

  async function startQuiz(topicId: string | null) {
    setError("");
    setStage("loading");
    try {
      const result = await genFn({
        data: { topicId: topicId ?? undefined, questionCount: 10 },
      });
      const data = result as QuizData;
      setQuiz(data);
      setCurrentIdx(0);
      setSelected(null);
      setAnswers(new Array(data.questions.length).fill(null));
      setStage("active");
    } catch {
      // Never surface schema/technical errors to the learner.
      setError("We couldn't build a quiz right now. Please try again in a moment.");
      setStage("setup");
    }
  }

  function submitAnswer() {
    if (selected === null || !quiz || revealed) return;
    const q = quiz.questions[currentIdx];
    const correct = selected === q.correctIndex;
    setAnswers((prev) => {
      const next = [...prev];
      next[currentIdx] = { selectedIndex: selected, correct };
      return next;
    });
  }

  function prevQuestion() {
    if (currentIdx === 0) return;
    const idx = currentIdx - 1;
    setCurrentIdx(idx);
    setSelected(answers[idx]?.selectedIndex ?? null);
  }

  async function nextQuestion() {
    if (!quiz) return;
    if (currentIdx + 1 < quiz.questions.length) {
      const idx = currentIdx + 1;
      setCurrentIdx(idx);
      setSelected(answers[idx]?.selectedIndex ?? null);
      return;
    }
    const finalAnswers = answers.map(
      (a) => a ?? { selectedIndex: -1, correct: false },
    );
    const score = finalAnswers.filter((a) => a.correct).length;
    try {
      await saveFn({
        data: {
          topicId: quiz.topicId,
          topicTitle: quiz.topicTitle,
          score,
          total: quiz.questions.length,
          questions: quiz.questions,
          answers: finalAnswers,
        },
      });
      const fresh = await historyFn();
      setHistory(fresh as Attempt[]);
    } catch {
      // non-fatal
    }
    setStage("summary");
  }

  function backToSetup() {
    setStage("setup");
    setQuiz(null);
    setAnswers([]);
    setSelected(null);
    setCurrentIdx(0);
  }


  const headerEl = (
    <header className="border-b bg-sidebar/60">
      <div className="mx-auto flex h-18 max-w-5xl items-center justify-between px-5 py-4 md:px-8">
        <div className="flex items-center gap-3">
          <ThinkWiseMark />
          <div>
            <p className="font-semibold leading-none">ThinkWise</p>
            <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
              Quiz mode
            </p>
          </div>
        </div>
        <Button variant="outline" asChild>
          <Link to="/">
            <ArrowLeft /> Back to learning
          </Link>
        </Button>
      </div>
    </header>
  );

  if (bootLoading) {
    return (
      <main className="grid min-h-dvh place-items-center bg-background" role="status">
        <Shimmer>Preparing your quiz…</Shimmer>
      </main>
    );
  }

  return (
    <main className="min-h-dvh bg-background">
      {headerEl}
      <div className="mx-auto max-w-5xl px-5 py-8 md:px-8 md:py-12">
        {stage === "setup" && (
          <SetupView
            topics={topics}
            todaysTopic={todaysTopic}
            history={history}
            selectedTopic={selectedTopic}
            setSelectedTopic={setSelectedTopic}
            onStart={(topicId) => startQuiz(topicId)}
            error={error}
          />
        )}
        {stage === "loading" && (
          <div className="grid place-items-center py-24">
            <div className="flex flex-col items-center gap-3 text-muted-foreground">
              <Loader2 className="size-7 animate-spin text-primary" />
              <p className="text-sm">Crafting your quiz from what you've learned…</p>
            </div>
          </div>
        )}
        {stage === "active" && quiz && (
          <ActiveQuiz
            quiz={quiz}
            currentIdx={currentIdx}
            selected={selected}
            revealed={revealed}
            onSelect={setSelected}
            onSubmit={submitAnswer}
            onNext={nextQuestion}
            onPrev={prevQuestion}
            canGoPrev={currentIdx > 0}
          />
        )}
        {stage === "summary" && quiz && (
          <SummaryView
            quiz={quiz}
            answers={answers}
            onRestart={() => startQuiz(quiz.topicId)}
            onBack={backToSetup}
          />
        )}
      </div>
    </main>
  );
}

function SetupView({
  topics,
  todaysTopic,
  history,
  selectedTopic,
  setSelectedTopic,
  onStart,
  error,
}: {
  topics: Topic[];
  todaysTopic: Topic | undefined;
  history: Attempt[];
  selectedTopic: string;
  setSelectedTopic: (id: string) => void;
  onStart: (topicId: string | null) => void;
  error: string;
}) {
  return (
    <div className="space-y-10">
      <div className="max-w-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          Quiz mode
        </p>
        <h1 className="mt-3 font-serif text-4xl tracking-tight md:text-5xl">
          Test what you've reasoned through.
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          A short, focused quiz mixing multiple-choice and short reasoning questions —
          generated from your own learning sessions.
        </p>
      </div>

      <section
        aria-labelledby="todays-quiz"
        className="overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card shadow-sm"
      >
        <div className="grid gap-6 p-6 md:grid-cols-[1.4fr_1fr] md:p-8">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-primary">
              <Sparkles className="size-4" /> Today's quiz
            </div>
            <h2 id="todays-quiz" className="mt-3 font-serif text-2xl md:text-3xl">
              {todaysTopic
                ? `10 questions on ${todaysTopic.title}`
                : "Start your first quiz"}
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              {todaysTopic
                ? "We'll pull from your most recent learning conversations and mix in reasoning challenges."
                : "Explore a topic first, then come back to test what you've learned."}
            </p>
            <div className="mt-5 flex flex-wrap gap-3">
              <Button
                size="lg"
                disabled={!todaysTopic}
                onClick={() => onStart(todaysTopic?.id ?? null)}
              >
                <BrainCircuit /> Start Quiz
              </Button>
              {topics.length > 1 && (
                <Button
                  size="lg"
                  variant="outline"
                  onClick={() => onStart(null)}
                >
                  Mixed review
                </Button>
              )}
            </div>
            {error && (
              <p className="mt-4 text-sm text-destructive" role="alert">
                {error}
              </p>
            )}
          </div>
          <div className="hidden items-center justify-center md:flex">
            <div className="grid size-40 place-items-center rounded-full bg-primary/10 ring-1 ring-primary/20">
              <Trophy className="size-16 text-primary" />
            </div>
          </div>
        </div>
      </section>

      {topics.length > 0 && (
        <section aria-labelledby="pick-topic">
          <h3 id="pick-topic" className="font-serif text-xl">
            Or pick a topic
          </h3>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <TopicCard
              title="Mixed review"
              subtitle="Across your recent topics"
              active={selectedTopic === "mixed"}
              onClick={() => {
                setSelectedTopic("mixed");
                onStart(null);
              }}
            />
            {topics.map((t) => (
              <TopicCard
                key={t.id}
                title={t.title}
                subtitle="10 questions"
                active={selectedTopic === t.id}
                onClick={() => {
                  setSelectedTopic(t.id);
                  onStart(t.id);
                }}
              />
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="history">
        <div className="flex items-center gap-2">
          <History className="size-5 text-primary" />
          <h3 id="history" className="font-serif text-xl">
            Quiz history
          </h3>
        </div>
        <div className="mt-4 divide-y rounded-xl border bg-card px-5">
          {history.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground">
              No quizzes yet. Your past attempts will appear here.
            </p>
          ) : (
            history.map((h) => {
              const pct = Math.round((h.score / Math.max(h.total, 1)) * 100);
              return (
                <div
                  key={h.id}
                  className="flex items-center justify-between gap-4 py-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{h.topic_title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {new Date(h.created_at).toLocaleString(undefined, {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                      })}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground">
                      {h.score}/{h.total}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                        pct >= 80
                          ? "bg-primary/15 text-primary"
                          : pct >= 50
                            ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                            : "bg-destructive/15 text-destructive"
                      }`}
                    >
                      {pct}%
                    </span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}

function TopicCard({
  title,
  subtitle,
  active,
  onClick,
}: {
  title: string;
  subtitle: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`group rounded-xl border bg-card p-4 text-left shadow-sm transition-all hover:border-primary/60 hover:shadow-md ${
        active ? "border-primary ring-1 ring-primary" : ""
      }`}
    >
      <p className="line-clamp-2 font-medium">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      <div className="mt-4 flex items-center text-xs font-semibold text-primary">
        Start <ArrowRight className="ml-1 size-3.5 transition-transform group-hover:translate-x-0.5" />
      </div>
    </button>
  );
}

function ActiveQuiz({
  quiz,
  currentIdx,
  selected,
  revealed,
  onSelect,
  onSubmit,
  onNext,
  onPrev,
  canGoPrev,
}: {
  quiz: QuizData;
  currentIdx: number;
  selected: number | null;
  revealed: boolean;
  onSelect: (i: number) => void;
  onSubmit: () => void;
  onNext: () => void;
  onPrev: () => void;
  canGoPrev: boolean;
}) {
  const q = quiz.questions[currentIdx];
  const progress = ((currentIdx + (revealed ? 1 : 0)) / quiz.questions.length) * 100;
  const isLast = currentIdx + 1 >= quiz.questions.length;
  const isCorrect = revealed && selected === q.correctIndex;

  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-6">
        <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
          <span>
            Question {currentIdx + 1}/{quiz.questions.length}
          </span>
          <span
            className={`rounded-full px-2 py-0.5 text-[10px] ${
              q.type === "reasoning"
                ? "bg-primary/15 text-primary"
                : "bg-muted text-muted-foreground"
            }`}
          >
            {q.type === "reasoning" ? "Reasoning" : "Multiple choice"}
          </span>
        </div>
        <Progress value={progress} className="mt-3 h-2" />
      </div>

      <div className="rounded-2xl border bg-card p-6 shadow-sm md:p-8">
        <h2 className="font-serif text-xl leading-snug md:text-2xl">{q.question}</h2>
        <div className="mt-6 space-y-3">
          {q.options.map((opt, i) => {
            const isSelected = selected === i;
            const isCorrectOption = i === q.correctIndex;
            let stateClasses = "border bg-background hover:border-primary/60 hover:bg-accent/40";
            if (revealed) {
              if (isCorrectOption) {
                stateClasses = "border-primary bg-primary/10 text-foreground";
              } else if (isSelected) {
                stateClasses = "border-destructive bg-destructive/10";
              } else {
                stateClasses = "border bg-background opacity-70";
              }
            } else if (isSelected) {
              stateClasses = "border-primary bg-primary/5 ring-1 ring-primary";
            }
            return (
              <button
                key={i}
                type="button"
                disabled={revealed}
                onClick={() => onSelect(i)}
                className={`flex w-full items-start gap-3 rounded-xl px-4 py-3 text-left text-sm transition-all ${stateClasses}`}
              >
                <span
                  className={`mt-0.5 grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold ${
                    revealed && isCorrectOption
                      ? "bg-primary text-primary-foreground"
                      : revealed && isSelected
                        ? "bg-destructive text-destructive-foreground"
                        : isSelected
                          ? "bg-primary text-primary-foreground"
                          : "bg-muted text-muted-foreground"
                  }`}
                >
                  {String.fromCharCode(65 + i)}
                </span>
                <span className="flex-1 leading-6">{opt}</span>
                {revealed && isCorrectOption && (
                  <CheckCircle2 className="size-5 shrink-0 text-primary" />
                )}
                {revealed && isSelected && !isCorrectOption && (
                  <XCircle className="size-5 shrink-0 text-destructive" />
                )}
              </button>
            );
          })}
        </div>

        {revealed && (
          <div
            className={`mt-6 rounded-xl border p-4 ${
              isCorrect
                ? "border-primary/30 bg-primary/5"
                : "border-destructive/30 bg-destructive/5"
            }`}
          >
            <p
              className={`flex items-center gap-2 text-sm font-semibold ${
                isCorrect ? "text-primary" : "text-destructive"
              }`}
            >
              {isCorrect ? <CheckCircle2 className="size-4" /> : <XCircle className="size-4" />}
              {isCorrect ? "Correct!" : "Not quite."}
            </p>
            <p className="mt-2 text-sm leading-6 text-foreground/90">{q.explanation}</p>
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between gap-3">
        <Button
          size="lg"
          variant="ghost"
          disabled={!canGoPrev}
          onClick={onPrev}
        >
          Previous
        </Button>
        {!revealed ? (
          <Button size="lg" disabled={selected === null} onClick={onSubmit}>
            Check answer
          </Button>
        ) : (
          <Button size="lg" onClick={onNext}>
            {isLast ? "See results" : "Next question"} <ArrowRight />
          </Button>
        )}
      </div>
    </div>
  );
}

function SummaryView({
  quiz,
  answers,
  onRestart,
  onBack,
}: {
  quiz: QuizData;
  answers: Answer[];
  onRestart: () => void;
  onBack: () => void;
}) {
  const score = answers.filter((a) => a?.correct).length;
  const total = quiz.questions.length;
  const pct = Math.round((score / total) * 100);
  const verdict = useMemo(() => {
    if (pct >= 90) return { tone: "Outstanding", note: "You've mastered this material." };
    if (pct >= 70) return { tone: "Strong work", note: "A few concepts to revisit, then you're solid." };
    if (pct >= 50) return { tone: "Good effort", note: "Review the explanations and try again." };
    return { tone: "Keep going", note: "Head back to the topic and re-explore the key ideas." };
  }, [pct]);

  const strengths = useMemo(
    () =>
      quiz.questions
        .filter((_, i) => answers[i]?.correct)
        .slice(0, 4)
        .map((q) => q.question),
    [quiz, answers],
  );
  const weakConcepts = useMemo(
    () =>
      quiz.questions
        .filter((_, i) => !answers[i]?.correct)
        .slice(0, 4)
        .map((q) => q.question),
    [quiz, answers],
  );
  const recommendation = useMemo(() => {
    if (weakConcepts.length === 0)
      return `Move on to a new challenge — try quizzing yourself on a different topic to broaden your understanding.`;
    return `Revisit "${quiz.topicTitle}" and re-explore the ${weakConcepts.length} idea${weakConcepts.length > 1 ? "s" : ""} you missed above with ThinkWise AI.`;
  }, [weakConcepts, quiz.topicTitle]);

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <section className="rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card p-8 text-center shadow-sm">
        <Trophy className="mx-auto size-12 text-primary" />
        <h2 className="mt-4 font-serif text-3xl">{verdict.tone}</h2>
        <p className="mt-2 text-sm text-muted-foreground">{verdict.note}</p>
        <p className="mt-6 font-serif text-6xl text-primary">{pct}%</p>
        <p className="mt-1 text-sm text-muted-foreground">
          {score} of {total} correct · {quiz.topicTitle}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Button onClick={onRestart}>
            <BrainCircuit /> Retry quiz
          </Button>
          <Button variant="outline" onClick={onBack}>
            Quiz hub
          </Button>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-2">
        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <h3 className="flex items-center gap-2 font-serif text-lg text-primary">
            <CheckCircle2 className="size-4" /> Strengths
          </h3>
          {strengths.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              No correct answers yet — every attempt teaches you something.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm leading-6 text-foreground/90">
              {strengths.map((s, i) => (
                <li key={i} className="line-clamp-2">• {s}</li>
              ))}
            </ul>
          )}
        </div>
        <div className="rounded-2xl border bg-card p-5 shadow-sm">
          <h3 className="flex items-center gap-2 font-serif text-lg text-destructive">
            <XCircle className="size-4" /> Weak concepts
          </h3>
          {weakConcepts.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">
              None — you nailed every question in this quiz.
            </p>
          ) : (
            <ul className="mt-3 space-y-2 text-sm leading-6 text-foreground/90">
              {weakConcepts.map((s, i) => (
                <li key={i} className="line-clamp-2">• {s}</li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="rounded-2xl border border-primary/30 bg-primary/5 p-5">
        <h3 className="font-serif text-lg">What to learn next</h3>
        <p className="mt-2 text-sm leading-6 text-foreground/90">{recommendation}</p>
      </section>


      <section aria-labelledby="review">
        <h3 id="review" className="font-serif text-xl">
          Review
        </h3>
        <div className="mt-4 space-y-3">
          {quiz.questions.map((q, i) => {
            const a = answers[i];
            const correct = a?.correct;
            return (
              <div
                key={i}
                className={`rounded-xl border bg-card p-4 ${
                  correct ? "border-primary/30" : "border-destructive/30"
                }`}
              >
                <div className="flex items-start gap-3">
                  {correct ? (
                    <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-primary" />
                  ) : (
                    <XCircle className="mt-0.5 size-5 shrink-0 text-destructive" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium leading-6">{q.question}</p>
                    <p className="mt-2 text-xs text-muted-foreground">
                      Correct answer:{" "}
                      <span className="font-medium text-foreground">
                        {q.options[q.correctIndex]}
                      </span>
                    </p>
                    {!correct && a && a.selectedIndex >= 0 && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        Your answer:{" "}
                        <span className="font-medium text-destructive">
                          {q.options[a.selectedIndex]}
                        </span>
                      </p>
                    )}
                    <p className="mt-2 text-xs leading-5 text-foreground/80">{q.explanation}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
