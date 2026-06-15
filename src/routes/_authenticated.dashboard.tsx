import { LearningDashboard } from "@/components/learning-dashboard";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Learning Dashboard — ThinkWise AI" },
      {
        name: "description",
        content: "Track your ThinkWise learning progress and reasoning growth.",
      },
    ],
  }),
  component: LearningDashboard,
});
