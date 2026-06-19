import { ThinkWiseMark } from "@/components/thinkwise-mark";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { getLearningDashboard } from "@/lib/topics.functions";
import { listQuizAttempts } from "@/lib/quiz.functions";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  BookCheck,
  BrainCircuit,
  CalendarDays,
  CircleHelp,
  Flame,
  Gauge,
  Lightbulb,
  Trophy,
} from "lucide-react";
import { useEffect, useState } from "react";

type DashboardData = Awaited<ReturnType<typeof getLearningDashboard>>;
type QuizAttempt = Awaited<ReturnType<typeof listQuizAttempts>>[number];

// prettier-ignore
export function LearningDashboard() {
  const dashboardFn = useServerFn(getLearningDashboard);
  const quizFn = useServerFn(listQuizAttempts);
  const [data, setData] = useState<DashboardData | null>(null);
  const [quizzes, setQuizzes] = useState<QuizAttempt[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    dashboardFn()
      .then((result) => active && setData(result))
      .catch((cause) => active && setError(cause instanceof Error ? cause.message : "Progress unavailable."));
    quizFn()
      .then((rows) => active && setQuizzes(rows as QuizAttempt[]))
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [dashboardFn, quizFn]);

  if (!data && !error) {
    return (
      <main className="grid min-h-dvh place-items-center bg-background" role="status">
        <Shimmer>Gathering your learning progress…</Shimmer>
      </main>
    );
  }

  if (!data) {
    return <main className="grid min-h-dvh place-items-center bg-background p-6 text-destructive">{error}</main>;
  }

  const metrics = [
    { label: "Topics learned", value: data.topicsLearned, icon: BookCheck },
    { label: "Questions asked", value: data.questionsAsked, icon: CircleHelp },
    { label: "Learning streak", value: `${data.learningStreak} days`, icon: Flame },
    { label: "Learning progress", value: `${data.learningProgress}%`, icon: Gauge },
  ];

  return (
    <main className="min-h-dvh bg-background">
      <header className="border-b bg-sidebar/60">
        <div className="mx-auto flex h-18 max-w-6xl items-center justify-between px-5 md:px-8">
          <div className="flex items-center gap-3">
            <ThinkWiseMark />
            <div>
              <p className="font-semibold leading-none">ThinkWise</p>
              <p className="mt-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
                Learning dashboard
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" asChild>
              <Link to="/quiz">
                <BrainCircuit /> Quiz mode
              </Link>
            </Button>
            <Button variant="outline" asChild>
              <Link to="/">
                <ArrowLeft /> Back to learning
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <div className="mx-auto max-w-6xl px-5 py-10 md:px-8 md:py-14">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Your learning pulse</p>
          <h1 className="mt-3 font-serif text-4xl tracking-tight md:text-5xl">Progress built by thinking.</h1>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Every question, hint, and mastered idea contributes to your reasoning journey.
          </p>
        </div>

        <section aria-label="Learning overview" className="mt-9 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {metrics.map(({ label, value, icon: Icon }) => (
            <article key={label} className="rounded-xl border bg-card p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">{label}</p>
                <Icon className="size-4 text-primary" />
              </div>
              <p className="mt-5 font-serif text-3xl">{value}</p>
            </article>
          ))}
        </section>

        <div className="mt-8 grid gap-8 lg:grid-cols-[1.05fr_0.95fr]">
          <section aria-labelledby="tracker-title">
            <div className="flex items-center gap-2">
              <BrainCircuit className="size-5 text-primary" />
              <h2 id="tracker-title" className="font-serif text-2xl">Thinking tracker</h2>
            </div>
            <div className="mt-4 divide-y rounded-xl border bg-card px-5">
              <div className="flex items-center justify-between py-5">
                <div><p className="font-medium">Concepts mastered</p><p className="mt-1 text-xs text-muted-foreground">Ideas you reasoned through successfully</p></div>
                <span className="font-serif text-3xl text-primary">{data.conceptsMastered}</span>
              </div>
              <div className="flex items-center justify-between py-5">
                <div><p className="font-medium">Hints used</p><p className="mt-1 text-xs text-muted-foreground">Small nudges requested along the way</p></div>
                <span className="font-serif text-3xl">{data.hintsUsed}</span>
              </div>
              <div className="py-5">
                <div className="flex items-center justify-between"><p className="font-medium">Reasoning progress</p><span className="text-sm font-semibold text-primary">{data.reasoningProgress}%</span></div>
                <Progress value={data.reasoningProgress} className="mt-3" />
              </div>
            </div>
          </section>

          <section aria-labelledby="activity-title">
            <div className="flex items-center gap-2">
              <CalendarDays className="size-5 text-primary" />
              <h2 id="activity-title" className="font-serif text-2xl">Recent learning activity</h2>
            </div>
            <div className="mt-4 divide-y rounded-xl border bg-card px-5">
              {data.recentActivity.length ? data.recentActivity.map((activity) => (
                <Link
                  key={activity.id}
                  to="/learn/$slug"
                  params={{ slug: activity.slug }}

                  className="flex items-center justify-between gap-4 py-4 transition-colors hover:text-primary"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{activity.title}</p>
                    <p className="mt-1 text-xs text-muted-foreground">{new Date(activity.updatedAt).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</p>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
                    {activity.mastered ? <><BookCheck className="size-3.5 text-primary" /> Mastered</> : <><Lightbulb className="size-3.5" /> In progress</>}
                  </span>
                </Link>
              )) : (
                <p className="py-8 text-center text-sm text-muted-foreground">Ask your first question to begin tracking progress.</p>
              )}
            </div>
          </section>
        </div>

        <section aria-labelledby="quiz-history-title" className="mt-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="size-5 text-primary" />
              <h2 id="quiz-history-title" className="font-serif text-2xl">Recent quizzes</h2>
            </div>
            <Button variant="ghost" size="sm" asChild>
              <Link to="/quiz">Take a quiz</Link>
            </Button>
          </div>
          <div className="mt-4 divide-y rounded-xl border bg-card px-5">
            {quizzes.length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">
                No quizzes yet — head to Quiz Mode to test what you've learned.
              </p>
            ) : (
              quizzes.slice(0, 6).map((q) => {
                const pct = Math.round((q.score / Math.max(q.total, 1)) * 100);
                return (
                  <div key={q.id} className="flex items-center justify-between gap-4 py-4">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{q.topic_title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {new Date(q.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })} · {q.score}/{q.total}
                      </p>
                    </div>
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${pct >= 80 ? "bg-primary/15 text-primary" : pct >= 50 ? "bg-amber-500/15 text-amber-600 dark:text-amber-400" : "bg-destructive/15 text-destructive"}`}>{pct}%</span>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>
    </main>
  );
}
