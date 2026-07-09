import { ThinkWiseMark } from "@/components/thinkwise-mark";
import { supabase } from "@/integrations/supabase/client";
import { createTopic, listTopics } from "@/lib/topics.functions";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ThinkWise AI — Your Socratic Study Coach" },
      {
        name: "description",
        content:
          "ThinkWise AI teaches one concept at a time with analogies, layered explanations, and Socratic questions so you build real understanding — not just answers.",
      },
      { property: "og:title", content: "ThinkWise AI — Your Socratic Study Coach" },
      {
        property: "og:description",
        content:
          "Learn by thinking. ThinkWise AI guides you through concepts with analogies and Socratic questions that build lasting intuition.",
      },
      { property: "og:url", content: "https://thinkwise-learn-deep.lovable.app/" },
    ],
    links: [{ rel: "canonical", href: "https://thinkwise-learn-deep.lovable.app/" }],
  }),
  component: Index,
});

function Index() {
  const navigate = useNavigate();
  const topicsFn = useServerFn(listTopics);
  const createFn = useServerFn(createTopic);
  useEffect(() => {
    let active = true;
    supabase.auth
      .getUser()
      .then(async ({ data }) => {
        if (!active) return;
        if (!data.user) {
          navigate({ to: "/auth", replace: true });
          return;
        }
        const topics = await topicsFn();
        const topic = topics[0] ?? (await createFn({ data: { title: "New topic" } }));
        if (active)
          navigate({ to: "/learn/$slug", params: { slug: topic.slug }, replace: true });
      })
      .catch(() => navigate({ to: "/auth", replace: true }));
    return () => {
      active = false;
    };
  }, [navigate, topicsFn, createFn]);
  return (
    <main className="grid min-h-screen place-items-center bg-background px-6">
      <div className="max-w-xl text-center">
        <ThinkWiseMark className="mx-auto size-12" />
        <h1 className="mt-6 font-serif text-4xl leading-tight">
          ThinkWise AI — Your Socratic Study Coach
        </h1>
        <p className="mt-4 text-base leading-7 text-muted-foreground">
          ThinkWise AI helps you learn by thinking. Every lesson uses analogies,
          layered explanations, and one guiding question at a time so you build
          real intuition — for maths, science, coding, and any concept you're
          curious about.
        </p>
        <p className="mt-6 font-serif text-lg">Opening your thinking space…</p>
      </div>
    </main>
  );
}
