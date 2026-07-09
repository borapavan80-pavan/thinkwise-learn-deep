import { ThinkWiseMark } from "@/components/thinkwise-mark";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Reset your password — ThinkWise AI" },
      {
        name: "description",
        content:
          "Request a secure recovery link or choose a new password for your ThinkWise AI account.",
      },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Reset your password — ThinkWise AI" },
      {
        property: "og:description",
        content: "Securely recover access to your ThinkWise AI study coach account.",
      },
      { property: "og:url", content: "https://thinkwise-learn-deep.lovable.app/reset-password" },
    ],
    links: [
      { rel: "canonical", href: "https://thinkwise-learn-deep.lovable.app/reset-password" },
    ],
  }),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const isRecovery =
    typeof window !== "undefined" &&
    (window.location.hash.includes("type=recovery") ||
      window.location.search.includes("type=recovery"));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (isRecovery) {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) return setError(updateError.message);
      navigate({ to: "/" });
    } else {
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/reset-password`,
      });
      if (resetError) return setError(resetError.message);
      setMessage("Check your inbox for a secure reset link.");
    }
  }
  return (
    <main className="flex min-h-screen items-center justify-center bg-muted/45 px-6">
      <div className="w-full max-w-sm bg-background p-8 shadow-xl shadow-primary/5">
        <ThinkWiseMark />
        <h1 className="mt-7 font-serif text-4xl">
          {isRecovery ? "Choose a new password." : "Reset your password."}
        </h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">
          {isRecovery
            ? "Use at least eight characters."
            : "We’ll send a secure recovery link to your email."}
        </p>
        <form onSubmit={submit} className="mt-7 space-y-4">
          <div className="space-y-2">
            <Label htmlFor="reset-value">{isRecovery ? "New password" : "Email"}</Label>
            <Input
              id="reset-value"
              type={isRecovery ? "password" : "email"}
              minLength={isRecovery ? 8 : undefined}
              value={isRecovery ? password : email}
              onChange={(e) =>
                isRecovery ? setPassword(e.target.value) : setEmail(e.target.value)
              }
              required
              className="h-11"
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          {message && <p className="text-sm text-primary">{message}</p>}
          <Button type="submit" className="h-11 w-full">
            {isRecovery ? "Update password" : "Send reset link"}
          </Button>
        </form>
        <Button asChild variant="link" className="mt-5 px-0">
          <Link to="/auth">Back to sign in</Link>
        </Button>
      </div>
    </main>
  );
}
