import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";
import { listMyKits } from "@/lib/study-kit.functions";

export const Route = createFileRoute("/_authenticated/library")({
  head: () => ({
    meta: [
      { title: "My Study Kits — QuizForge" },
      { name: "description", content: "Browse every YouTube-generated study kit you've saved for revision." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Library,
});

function Library() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const { data, isLoading } = useQuery({
    queryKey: ["my-kits"],
    queryFn: () => listMyKits(),
    enabled: !!user,
  });

  return (
    <>
      <Header />
      <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
      <div className="mx-auto max-w-4xl px-4 py-10">
        <h1 className="text-2xl font-bold tracking-tight">My study kits</h1>
        <div className="mt-6 grid gap-3">
          {isLoading || loading ? (
            <p className="text-sm text-muted-foreground">Loading…</p>
          ) : !data?.length ? (
            <Card className="p-6 text-sm text-muted-foreground">
              No kits yet. <Link to="/study" className="underline">Generate one from YouTube</Link>.
            </Card>
          ) : (
            data.map((k) => (
              <Link key={k.id} to="/kit/$kitId" params={{ kitId: k.id }}>
                <Card className="p-4 hover:border-primary/60">
                  <p className="font-medium">{k.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {new Date(k.created_at).toLocaleString()}
                  </p>
                </Card>
              </Link>
            ))
          )}
        </div>
      </div>
    </>
  );
}
