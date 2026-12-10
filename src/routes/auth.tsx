import { ThinkWiseMark } from "@/components/thinkwise-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { lovable } from "@/integrations/lovable";
import { supabase } from "@/integrations/supabase/client";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { ArrowRight, Check } from "lucide-react";
import { useState, type FormEvent } from "react";

function safeNext(input: unknown): string {
  if (typeof input !== "string" || !input.startsWith("/") || input.startsWith("//")) return "/";
  return input;
}

export const Route = createFileRoute("/auth")({
  validateSearch: (s: Record<string, unknown>): { next?: string } => ({ next: safeNext(s.next) }),
  head: () => ({
    meta: [
      { title: "Sign in — ThinkWise AI" },
      {
        name: "description",
        content: "Sign in to ThinkWise AI and continue learning by understanding, not memorizing.",
      },
      { property: "og:title", content: "Sign in — ThinkWise AI" },
      { property: "og:description", content: "Your thoughtful AI study coach." },
      { property: "og:url", content: "https://pavan-ai.lovable.app/auth" },
      { name: "robots", content: "noindex" },
    ],
    links: [{ rel: "canonical", href: "https://pavan-ai.lovable.app/auth" }],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const { next } = Route.useSearch();
  const [mode, setMode] = useState<"signin" | "signup">("signin");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const result =
      mode === "signup"
        ? await supabase.auth.signUp({
            email,
            password,
            options: { emailRedirectTo: `${window.location.origin}${next}` },
          })
        : await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (result.error) return setError(result.error.message);
    if (mode === "signup" && !result.data.session)
      return setNotice("Check your inbox to confirm your account.");
    if (next && next !== "/") window.location.href = `${window.location.origin}${next}`;
    else navigate({ to: "/" });
  }

  async function googleSignIn() {
    setBusy(true);
    setError("");
    const result = await lovable.auth.signInWithOAuth("google", {
      redirect_uri: `${window.location.origin}${next}`,
    });
    setBusy(false);
    if (result.error) setError(result.error.message);
    else if (!result.redirected) {
      if (next && next !== "/") window.location.href = `${window.location.origin}${next}`;
      else navigate({ to: "/" });
    }
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1.05fr_.95fr]">
      <section className="relative hidden overflow-hidden bg-primary p-12 text-primary-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="absolute inset-0 opacity-20 [background-image:radial-gradient(circle_at_center,currentColor_1px,transparent_1px)] [background-size:28px_28px]" />
        <div className="relative flex items-center gap-3">
          <ThinkWiseMark className="[&_rect]:fill-primary-foreground [&_path]:stroke-primary [&_circle]:fill-primary" />
          <span className="text-lg font-semibold">ThinkWise AI</span>
        </div>
        <div className="relative max-w-xl">
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.22em] text-primary-foreground/65">
            A better way to understand
          </p>
          <h1 className="font-serif text-6xl leading-[1.05] tracking-tight">
            Learn by thinking,
            <br />
            <em className="font-normal">not memorizing.</em>
          </h1>
          <p className="mt-7 max-w-md text-lg leading-8 text-primary-foreground/70">
            Explore difficult ideas through analogies, thoughtful questions, and explanations that
            meet you where you are.
          </p>
        </div>
        <div className="relative flex gap-7 text-sm text-primary-foreground/70">
          <span className="flex items-center gap-2">
            <Check className="size-4" /> Layered explanations
          </span>
          <span className="flex items-center gap-2">
            <Check className="size-4" /> Your topics, saved
          </span>
        </div>
      </section>
      <section className="flex items-center justify-center bg-background px-6 py-12">
        <div className="w-full max-w-sm">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <ThinkWiseMark />
            <span className="font-semibold">ThinkWise AI</span>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            {mode === "signin" ? "Welcome back" : "Begin learning"}
          </p>
          <h2 className="mt-3 font-serif text-4xl tracking-tight">
            {mode === "signin" ? "Continue your thinking." : "Create your study space."}
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Your concepts and conversations stay private to your account.
          </p>
          <Button
            variant="outline"
            className="mt-8 h-11 w-full"
            onClick={googleSignIn}
            disabled={busy}
          >
            <span className="grid size-5 place-items-center rounded-full border border-current text-[10px] font-bold">
              G
            </span>{" "}
            Continue with Google
          </Button>
          <div className="my-6 flex items-center gap-3 text-xs text-muted-foreground">
            <div className="h-px flex-1 bg-border" />
            OR USE EMAIL
            <div className="h-px flex-1 bg-border" />
          </div>
          <form onSubmit={submit} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="email">Email</Label>
              <Input
                id="email"
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="h-11"
              />
            </div>
            <div className="space-y-2">
              <div className="flex justify-between">
                <Label htmlFor="password">Password</Label>
                {mode === "signin" && (
                  <a
                    href="/reset-password"
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Forgot password?
                  </a>
                )}
              </div>
              <Input
                id="password"
                type="password"
                minLength={8}
                autoComplete={mode === "signin" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="h-11"
              />
            </div>
            {error && (
              <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>
            )}
            {notice && (
              <p className="rounded-md bg-accent p-3 text-sm text-accent-foreground">{notice}</p>
            )}
            <Button type="submit" className="h-11 w-full" disabled={busy}>
              {busy ? "Please wait…" : mode === "signin" ? "Sign in" : "Create account"}
              <ArrowRight />
            </Button>
          </form>
          <p className="mt-7 text-center text-sm text-muted-foreground">
            {mode === "signin" ? "New to ThinkWise?" : "Already have an account?"}{" "}
            <Button
              variant="link"
              className="h-auto px-1"
              onClick={() => {
                setMode(mode === "signin" ? "signup" : "signin");
                setError("");
              }}
            >
              {mode === "signin" ? "Create an account" : "Sign in"}
            </Button>
          </p>
        </div>
      </section>
    </main>
  );
}
