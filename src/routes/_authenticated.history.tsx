import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";
import { listMyAttempts } from "@/lib/quiz.functions";

export const Route = createFileRoute("/_authenticated/history")({
  head: () => ({
    meta: [
      { title: "Quiz Attempt History — QuizForge" },
      { name: "description", content: "Review every quiz attempt you've taken with scores and dates." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: History,
});

function History() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const { data, isLoading } = useQuery({
    queryKey: ["my-attempts"],
    queryFn: () => listMyAttempts(),
    enabled: !!user,
  });

  return (
    <>
      <Header />
      <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
      <div className="mx-auto max-w-4xl px-4 py-10">
        <h1 className="text-2xl font-bold tracking-tight">Quiz history</h1>
        <div className="mt-6 grid gap-3">
          {isLoading || loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : !data?.length ? (
            <Card className="p-6 text-sm text-muted-foreground">
              No attempts yet. <Link to="/quizzes" className="underline">Take a quiz</Link>.
            </Card>
          ) : (
            data.map((a) => {
              const pct = Math.round((Number(a.score) / Math.max(1, Number(a.total))) * 100);
              return (
                <Link key={a.id} to="/attempt/$attemptId" params={{ attemptId: a.id }}>
                  <Card className="flex items-center justify-between p-4 hover:border-primary/60">
                    <div>
                      <p className="font-medium">
                        {(a as { quizzes?: { title?: string } }).quizzes?.title ?? "Quiz"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {new Date(a.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-lg font-semibold">{pct}%</p>
                      <p className="text-xs text-muted-foreground">
                        {a.score}/{a.total}
                      </p>
                    </div>
                  </Card>
                </Link>
              );
            })
          )}
        </div>
      </div>
    </>
  );
}
