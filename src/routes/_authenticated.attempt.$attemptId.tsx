import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { getAttempt, getQuizForTaking } from "@/lib/quiz.functions";
import { CheckCircle2, XCircle, ChevronLeft, ChevronRight, Filter } from "lucide-react";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/attempt/$attemptId")({
  head: () => ({
    meta: [{ title: "Review — QuizForge" }, { name: "robots", content: "noindex" }],
  }),
  component: AttemptPage,
});

type Question = {
  id: string;
  position: number;
  type: "mcq" | "multi" | "nat";
  prompt: string;
  options: string[] | null;
  marks: number;
};

interface Breakdown {
  question_id: string;
  correct: boolean;
  awarded: number;
  marks: number;
  user_answer: unknown;
  correct_answer: unknown;
  explanation: string | null;
}

function fmtAnswer(val: unknown, opts: string[] | null, type: Question["type"]) {
  if (val === null || val === undefined || (Array.isArray(val) && val.length === 0)) return "—";
  if (type === "mcq" && typeof val === "number") return opts?.[val] ?? String(val);
  if (type === "multi" && Array.isArray(val)) return val.map((i) => opts?.[i as number] ?? String(i)).join(", ");
  if (typeof val === "object" && val !== null) {
    const o = val as Record<string, unknown>;
    if ("index" in o) return opts?.[o.index as number] ?? String(o.index);
    if ("indices" in o && Array.isArray(o.indices)) return (o.indices as number[]).map((i) => opts?.[i] ?? String(i)).join(", ");
    if ("value" in o) return String(o.value);
  }
  return String(val);
}

function AttemptPage() {
  const { attemptId } = Route.useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const { data, isLoading, error } = useQuery({
    queryKey: ["attempt", attemptId],
    queryFn: () => getAttempt({ data: { attemptId } }),
    enabled: !!user,
  });

  const quizId = data?.quiz_id as string | undefined;
  const quizQuery = useQuery({
    queryKey: ["quiz", quizId],
    queryFn: () => getQuizForTaking({ data: { quizId: quizId! } }),
    enabled: !!quizId,
  });

  const [idx, setIdx] = useState(0);
  const [showExplanationFirst, setShowExplanationFirst] = useState(true);
  const [revealed, setRevealed] = useState<Record<number, boolean>>({});
  const [filter, setFilter] = useState<"all" | "wrong" | "right">("all");

  const breakdown = useMemo<Breakdown[]>(
    () => (data?.breakdown as Breakdown[] | undefined) ?? [],
    [data],
  );
  const questions = (quizQuery.data?.questions ?? []) as Question[];
  const qById = useMemo(() => new Map(questions.map((q) => [q.id, q])), [questions]);

  const filtered = useMemo(() => {
    return breakdown
      .map((b, i) => ({ b, i }))
      .filter(({ b }) =>
        filter === "all" ? true : filter === "wrong" ? !b.correct : b.correct,
      );
  }, [breakdown, filter]);

  // Reset navigator when filter changes
  useEffect(() => {
    setIdx(0);
  }, [filter]);

  if (loading || isLoading) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
        <div className="mx-auto max-w-5xl px-4 py-10 text-sm text-muted-foreground">Loading…</div>
      </>
    );
  }
  if (error || !data) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-5xl px-4 py-10">
          <Card className="p-6 text-sm">
            {error instanceof Error ? error.message : "Not found."}
          </Card>
        </div>
      </>
    );
  }

  const pct = Math.round((Number(data.score) / Math.max(1, Number(data.total))) * 100);
  const current = filtered[idx];
  const currentB = current?.b;
  const currentQ = currentB ? qById.get(currentB.question_id) : undefined;
  const isRevealed = current ? !!revealed[current.i] || !showExplanationFirst : true;

  return (
    <>
      <Header />
      <div className="mx-auto max-w-6xl px-4 py-6">
        {/* Header card */}
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wider text-muted-foreground">
                {(data as { quizzes?: { title?: string } }).quizzes?.title ?? "Quiz"}
              </p>
              <p className="mt-1 text-3xl font-bold tracking-tight">{pct}%</p>
              <p className="text-xs text-muted-foreground">
                {data.score} / {data.total} marks · {new Date(data.created_at).toLocaleString()}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button asChild variant="outline" size="sm">
                <Link to="/history">History</Link>
              </Button>
              <Button asChild size="sm">
                <Link to="/quiz/$quizId" params={{ quizId: data.quiz_id }}>Retake quiz</Link>
              </Button>
            </div>
          </div>
        </Card>

        <div className="mt-4 grid gap-4 md:grid-cols-[220px_1fr]">
          {/* Sidebar navigator */}
          <Card className="p-4 md:sticky md:top-4 md:h-fit">
            <div className="mb-3 flex items-center justify-between">
              <p className="text-xs font-semibold">Questions</p>
              <span className="text-[11px] text-muted-foreground">{filtered.length}/{breakdown.length}</span>
            </div>
            <div className="mb-3 flex items-center gap-1 rounded-md border border-border/60 p-1 text-[11px]">
              {(["all", "wrong", "right"] as const).map((f) => (
                <button
                  key={f}
                  onClick={() => setFilter(f)}
                  className={cn(
                    "flex-1 rounded px-2 py-1 capitalize transition-colors",
                    filter === f ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent",
                  )}
                >
                  {f}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-5 gap-1.5 md:grid-cols-4">
              {filtered.map(({ b, i }, k) => (
                <button
                  key={b.question_id}
                  onClick={() => setIdx(k)}
                  title={`Q${i + 1} · ${b.correct ? "correct" : "wrong"}`}
                  className={cn(
                    "grid h-9 place-items-center rounded-md border text-xs font-medium transition-all",
                    k === idx
                      ? "border-primary ring-2 ring-primary/40"
                      : "border-border/60 hover:border-primary/60",
                    b.correct
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                      : "bg-destructive/10 text-destructive",
                  )}
                >
                  {i + 1}
                </button>
              ))}
              {!filtered.length && (
                <p className="col-span-full text-xs text-muted-foreground">
                  <Filter className="mr-1 inline h-3 w-3" />
                  Nothing matches this filter.
                </p>
              )}
            </div>
            <label className="mt-4 flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
              <input
                type="checkbox"
                checked={showExplanationFirst}
                onChange={(e) => {
                  setShowExplanationFirst(e.target.checked);
                  setRevealed({});
                }}
                className="h-3.5 w-3.5 accent-primary"
              />
              Explanation-first mode
            </label>
          </Card>

          {/* Main question detail */}
          <div>
            {current && currentB ? (
              <Card className="p-6">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm">
                    {currentB.correct ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                    ) : (
                      <XCircle className="h-4 w-4 text-destructive" />
                    )}
                    <span className="font-medium">
                      Question {current.i + 1} · {currentB.correct ? "Correct" : "Wrong"}
                    </span>
                  </div>
                  <span className="text-xs text-muted-foreground">
                    {currentB.awarded}/{currentB.marks}
                  </span>
                </div>

                {currentQ && (
                  <p className="mt-3 whitespace-pre-wrap text-base leading-relaxed">
                    {currentQ.prompt}
                  </p>
                )}

                {/* Explanation-first: show why before revealing answers */}
                {currentB.explanation && (
                  <div className="mt-4 rounded-md border border-primary/20 bg-primary/5 p-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-primary">
                      Explanation
                    </p>
                    <p className="mt-1 text-sm">{currentB.explanation}</p>
                  </div>
                )}

                {isRevealed ? (
                  <div className="mt-4 grid gap-2 text-sm">
                    <div className="rounded-md border border-border/60 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                        Your answer
                      </p>
                      <p
                        className={cn(
                          "mt-0.5",
                          currentB.correct
                            ? "text-emerald-600 dark:text-emerald-400"
                            : "text-destructive",
                        )}
                      >
                        {fmtAnswer(currentB.user_answer, currentQ?.options ?? null, currentQ?.type ?? "mcq")}
                      </p>
                    </div>
                    <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                        Correct answer
                      </p>
                      <p className="mt-0.5 text-emerald-700 dark:text-emerald-400">
                        {fmtAnswer(currentB.correct_answer, currentQ?.options ?? null, currentQ?.type ?? "mcq")}
                      </p>
                    </div>
                  </div>
                ) : (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-4"
                    onClick={() =>
                      setRevealed((r) => ({ ...r, [current.i]: true }))
                    }
                  >
                    Reveal answers
                  </Button>
                )}

                {/* Prev/Next nav */}
                <div className="mt-6 flex items-center justify-between border-t border-border/60 pt-4">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={idx === 0}
                    onClick={() => setIdx((i) => Math.max(0, i - 1))}
                  >
                    <ChevronLeft className="mr-1 h-4 w-4" /> Previous
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    {idx + 1} of {filtered.length}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={idx >= filtered.length - 1}
                    onClick={() => setIdx((i) => Math.min(filtered.length - 1, i + 1))}
                  >
                    Next <ChevronRight className="ml-1 h-4 w-4" />
                  </Button>
                </div>
              </Card>
            ) : (
              <Card className="p-6 text-sm text-muted-foreground">
                No questions match the current filter.
              </Card>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
