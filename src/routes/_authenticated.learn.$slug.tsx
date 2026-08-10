import { ErrorBoundary } from "@/components/error-boundary";
import { TopicWorkspace } from "@/components/topic-workspace";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/learn/$slug")({
  head: () => ({
    meta: [
      { title: "Learning Space — ThinkWise AI" },
      {
        name: "description",
        content: "Build real understanding with your ThinkWise AI study coach.",
      },
      { property: "og:title", content: "Learning Space — ThinkWise AI" },
      { property: "og:description", content: "Learn by thinking, not memorizing." },
    ],
  }),
  component: LearnTopicPage,
});

function LearnTopicPage() {
  const { slug } = Route.useParams();
  return (
    <ErrorBoundary label="topic-workspace">
      <TopicWorkspace key={slug} slug={slug} />
    </ErrorBoundary>
  );
}
