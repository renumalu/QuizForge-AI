import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { listPublicQuizzes } from "@/lib/quiz.functions";
import { Plus } from "lucide-react";

const QUIZZES_URL = "https://quizforgeapp.lovable.app/quizzes";

export const Route = createFileRoute("/quizzes")({
  head: () => ({
    meta: [
      { title: "Browse Public Quizzes — QuizForge" },
      {
        name: "description",
        content:
          "Browse and take free public quizzes across CS, math, science and more. Auto-graded with per-question explanations.",
      },
      { property: "og:title", content: "Browse Public Quizzes — QuizForge" },
      {
        property: "og:description",
        content:
          "Free auto-graded practice quizzes with instant explanations and retake support.",
      },
      { property: "og:url", content: QUIZZES_URL },
      { property: "og:type", content: "website" },
    ],
    links: [{ rel: "canonical", href: QUIZZES_URL }],
  }),
  component: QuizList,
});

function QuizList() {
  const { data, isLoading } = useQuery({
    queryKey: ["public-quizzes"],
    queryFn: () => listPublicQuizzes(),
  });

  return (
    <>
      <Header />
      <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
      <div className="mx-auto max-w-6xl px-4 py-10">
        <div className="mb-6 flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Quizzes</h1>
            <p className="text-sm text-muted-foreground">
              Public practice quizzes — pick one, or create your own.
            </p>
          </div>
          <Button asChild>
            <Link to="/quizzes/new">
              <Plus className="mr-2 h-4 w-4" /> Create quiz
            </Link>
          </Button>
        </div>

        {isLoading ? (
          <div className="text-sm text-muted-foreground">Loading quizzes…</div>
        ) : !data?.length ? (
          <Card className="p-8 text-center text-sm text-muted-foreground">
            No quizzes yet. Be the first to create one!
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {data.map((q) => (
              <Card key={q.id} className="flex flex-col p-5">
                <div className="flex items-center gap-2">
                  {q.subject && <Badge variant="secondary">{q.subject}</Badge>}
                  {q.difficulty && <Badge variant="outline">{q.difficulty}</Badge>}
                </div>
                <h2 className="mt-3 line-clamp-2 text-base font-semibold">{q.title}</h2>
                <p className="mt-1 line-clamp-3 flex-1 text-sm text-muted-foreground">
                  {q.description ?? "Practice quiz."}
                </p>
                <Button asChild className="mt-4">
                  <Link to="/quiz/$quizId" params={{ quizId: q.id }}>
                    Start quiz
                  </Link>
                </Button>
              </Card>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
