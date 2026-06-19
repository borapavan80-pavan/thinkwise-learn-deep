import { QuizMode } from "@/components/quiz-mode";
import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_authenticated/quiz")({
  head: () => ({
    meta: [
      { title: "Quiz Mode — ThinkWise AI" },
      {
        name: "description",
        content:
          "Test what you've learned with ThinkWise AI's Quiz Mode — MCQ and reasoning questions generated from your sessions.",
      },
    ],
  }),
  component: QuizMode,
});
