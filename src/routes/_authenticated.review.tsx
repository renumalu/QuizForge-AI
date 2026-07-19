import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { listDueFlashcards, submitFlashcardReview } from "@/lib/srs.functions";
import { Brain, RotateCw, Sparkles } from "lucide-react";
import { toast } from "sonner";

const searchSchema = z.object({ kitId: z.string().uuid().optional() });

export const Route = createFileRoute("/_authenticated/review")({
  head: () => ({
    meta: [
      { title: "Flashcard Review — QuizForge" },
      { name: "description", content: "Spaced-repetition review sessions for flashcards from your study kits." },
      { name: "robots", content: "noindex" },
    ],
  }),
  validateSearch: (s) => searchSchema.parse(s),
  component: ReviewPage,
});

const RATINGS: { q: 0 | 3 | 4 | 5; label: string; hint: string; className: string }[] = [
  { q: 0, label: "Again", hint: "< 1 min", className: "bg-red-500/10 text-red-600 border-red-500/30 hover:bg-red-500/20" },
  { q: 3, label: "Hard", hint: "sooner", className: "bg-amber-500/10 text-amber-700 border-amber-500/30 hover:bg-amber-500/20" },
  { q: 4, label: "Good", hint: "normal", className: "bg-emerald-500/10 text-emerald-700 border-emerald-500/30 hover:bg-emerald-500/20" },
  { q: 5, label: "Easy", hint: "later", className: "bg-blue-500/10 text-blue-700 border-blue-500/30 hover:bg-blue-500/20" },
];

function ReviewPage() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const { kitId } = Route.useSearch();
  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const query = useQuery({
    queryKey: ["due-cards", kitId ?? null],
    queryFn: () => listDueFlashcards({ data: { kitId: kitId ?? null, limit: 30 } }),
    enabled: !!user,
  });
  const submit = useServerFn(submitFlashcardReview);

  const [index, setIndex] = useState(0);
  const [showBack, setShowBack] = useState(false);
  const [done, setDone] = useState(0);
  const [submitting, setSubmitting] = useState(false);

  const cards = query.data?.cards ?? [];
  const card = cards[index];

  async function rate(q: 0 | 3 | 4 | 5) {
    if (!card || submitting) return;
    setSubmitting(true);
    try {
      const res = await submit({ data: { cardId: card.id, quality: q } });
      toast.message(`Next due in ${res.interval} day${res.interval === 1 ? "" : "s"}`);
      setDone((d) => d + 1);
      setShowBack(false);
      setIndex((i) => i + 1);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save review");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading || !user) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
        <div className="mx-auto max-w-2xl px-4 py-10 text-sm text-muted-foreground">Loading…</div>
      </>
    );
  }

  if (query.isLoading) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-2xl px-4 py-10 text-sm text-muted-foreground">Loading due cards…</div>
      </>
    );
  }

  if (!cards.length) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-2xl px-4 py-10">
          <Card className="p-8 text-center">
            <Sparkles className="mx-auto h-8 w-8 text-primary" />
            <h1 className="mt-3 text-xl font-semibold">You're all caught up!</h1>
            <p className="mt-2 text-sm text-muted-foreground">
              No flashcards are due right now. Come back tomorrow, or build a new study kit to add more cards.
            </p>
            <div className="mt-5 flex justify-center gap-2">
              <Button asChild variant="outline">
                <Link to="/study">Build a study kit</Link>
              </Button>
              <Button asChild>
                <Link to="/dashboard">Back to dashboard</Link>
              </Button>
            </div>
          </Card>
        </div>
      </>
    );
  }

  if (!card) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-2xl px-4 py-10">
          <Card className="p-8 text-center">
            <Brain className="mx-auto h-8 w-8 text-primary" />
            <h1 className="mt-3 text-xl font-semibold">Session complete</h1>
            <p className="mt-2 text-sm text-muted-foreground">You reviewed {done} card{done === 1 ? "" : "s"}. Nice work.</p>
            <div className="mt-5 flex justify-center gap-2">
              <Button onClick={() => query.refetch().then(() => { setIndex(0); setDone(0); })} variant="outline">
                Load more due
              </Button>
              <Button asChild>
                <Link to="/dashboard">Back to dashboard</Link>
              </Button>
            </div>
          </Card>
        </div>
      </>
    );
  }

  const progressPct = Math.round((done / (done + cards.length - index)) * 100) || 0;

  return (
    <>
      <Header />
      <div className="mx-auto max-w-2xl px-4 py-8">
        <div className="mb-4 flex items-center justify-between text-xs text-muted-foreground">
          <span>
            Card {index + 1} of {cards.length}
            {card.kit_title && <> · {card.kit_title}</>}
          </span>
          <span>{done} reviewed</span>
        </div>
        <div className="mb-6 h-1.5 overflow-hidden rounded-full bg-muted">
          <div className="h-full bg-primary transition-all" style={{ width: `${progressPct}%` }} />
        </div>

        <Card
          onClick={() => setShowBack((s) => !s)}
          className="min-h-[240px] cursor-pointer p-8 text-center transition hover:border-primary/60"
        >
          <div className="mb-3 flex items-center justify-center gap-1 text-[10px] uppercase tracking-wide text-muted-foreground">
            <RotateCw className="h-3 w-3" /> {showBack ? "Answer" : "Question"} — tap to flip
          </div>
          <p className="whitespace-pre-wrap text-lg leading-relaxed">
            {showBack ? card.back : card.front}
          </p>
        </Card>

        <div className="mt-6">
          {!showBack ? (
            <Button className="w-full" size="lg" onClick={() => setShowBack(true)}>
              Show answer
            </Button>
          ) : (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {RATINGS.map((r) => (
                <button
                  key={r.q}
                  disabled={submitting}
                  onClick={() => rate(r.q)}
                  className={`rounded-md border px-3 py-3 text-sm font-medium transition disabled:opacity-50 ${r.className}`}
                >
                  <div>{r.label}</div>
                  <div className="text-[10px] opacity-70">{r.hint}</div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
