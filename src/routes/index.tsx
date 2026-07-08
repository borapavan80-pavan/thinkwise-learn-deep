import { ThinkWiseMark } from "@/components/thinkwise-mark";
import { supabase } from "@/integrations/supabase/client";
import { createTopic, listTopics } from "@/lib/topics.functions";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useEffect } from "react";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "ThinkWise AI — Learn by Thinking" },
      {
        name: "description",
        content:
          "An AI study coach that builds real understanding through clear explanations, analogies, and thoughtful questions.",
      },
      { property: "og:title", content: "ThinkWise AI — Learn by Thinking" },
      { property: "og:description", content: "An AI study coach that builds real understanding through clear explanations, analogies, and thoughtful questions." },
    ],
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
    <main className="grid min-h-screen place-items-center bg-background">
      <div className="text-center">
        <ThinkWiseMark className="mx-auto size-12" />
        <p className="mt-5 font-serif text-2xl">Opening your thinking space…</p>
      </div>
    </main>
  );
}
