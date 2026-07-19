import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Youtube, Loader2, Sparkles, AlertTriangle, CheckCircle2,
  RefreshCw, Circle, FileText, Layers, ListChecks, RotateCw,
} from "lucide-react";
import {
  checkYoutubeCaptions,
  prepareKitTranscript,
  generateKitSummary,
  generateKitFlashcards,
  generateKitQuiz,
} from "@/lib/study-kit.functions";
import { toast } from "sonner";
import { MarkdownNotes } from "@/components/MarkdownNotes";

export const Route = createFileRoute("/_authenticated/study")({
  head: () => ({
    meta: [
      { title: "AI Study Hub — YouTube to Notes | QuizForge" },
      {
        name: "description",
        content:
          "Paste a YouTube link. Get an AI summary, flashcards and a quiz you can retake — perfect for college revision.",
      },
      { property: "og:title", content: "AI Study Hub — YouTube to Notes | QuizForge" },
      { property: "og:description", content: "Turn any YouTube lecture into notes, flashcards and a practice quiz." },
      { property: "og:url", content: "https://quizforgeappai.lovable.app/study" },
    ],
    links: [{ rel: "canonical", href: "https://quizforgeappai.lovable.app/study" }],
  }),
  component: StudyHub,
});

type CheckState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "ok"; videoId: string; note?: string | null }
  | { status: "error"; code: string; message: string };

type StepId = "transcript" | "summary" | "flashcards" | "quiz";
type StepStatus = "pending" | "running" | "done" | "error";
type StepState = { status: StepStatus; error?: string };

const STEP_META: { id: StepId; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: "transcript", label: "Fetch transcript", icon: Youtube },
  { id: "summary", label: "Generate summary", icon: FileText },
  { id: "flashcards", label: "Build flashcards", icon: Layers },
  { id: "quiz", label: "Generate quiz", icon: ListChecks },
];

// Retry a step up to 2 times on transient failures.
async function withRetry<T>(fn: () => Promise<T>, isTransient = (m: string) => /reach youtube|network|timed out|try again|fetch|timeout/i.test(m)): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try { return await fn(); } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      if (attempt < 3 && isTransient(msg)) {
        await new Promise((r) => setTimeout(r, 500 * attempt));
        continue;
      }
      throw e;
    }
  }
  throw lastErr;
}

function StudyHub() {
  const [url, setUrl] = useState("");
  const [check, setCheck] = useState<CheckState>({ status: "idle" });
  const [running, setRunning] = useState(false);
  const [kitId, setKitId] = useState<string | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [summary, setSummary] = useState<string | null>(null);
  const [cards, setCards] = useState<{ front: string; back: string }[]>([]);
  const [quizId, setQuizId] = useState<string | null>(null);
  const [steps, setSteps] = useState<Record<StepId, StepState>>({
    transcript: { status: "pending" }, summary: { status: "pending" },
    flashcards: { status: "pending" }, quiz: { status: "pending" },
  });
  const navigate = useNavigate();

  const validate = useServerFn(checkYoutubeCaptions);
  const prep = useServerFn(prepareKitTranscript);
  const genSummary = useServerFn(generateKitSummary);
  const genCards = useServerFn(generateKitFlashcards);
  const genQuiz = useServerFn(generateKitQuiz);

  function setStep(id: StepId, s: StepState) {
    setSteps((prev) => ({ ...prev, [id]: s }));
  }

  function resetPipeline() {
    setKitId(null); setTitle(null); setSummary(null); setCards([]); setQuizId(null);
    setSteps({
      transcript: { status: "pending" }, summary: { status: "pending" },
      flashcards: { status: "pending" }, quiz: { status: "pending" },
    });
  }

  async function runCheck() {
    if (!url.trim()) return;
    setCheck({ status: "checking" });
    try {
      const res = await validate({ data: { url } });
      if (res.ok) setCheck({ status: "ok", videoId: res.videoId, note: res.note });
      else setCheck({ status: "error", code: res.code, message: res.message });
    } catch (e) {
      setCheck({ status: "error", code: "network", message: e instanceof Error ? e.message : "Check failed." });
    }
  }

  async function runStep<T>(id: StepId, fn: () => Promise<T>): Promise<T | null> {
    setStep(id, { status: "running" });
    try {
      const out = await withRetry(fn);
      setStep(id, { status: "done" });
      return out;
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Step failed";
      setStep(id, { status: "error", error: msg });
      return null;
    }
  }

  async function runTranscript(): Promise<string | null> {
    const res = await runStep("transcript", () => prep({ data: { url } }));
    if (!res) return null;
    setKitId(res.kitId);
    if (res.cached) {
      if (res.title) setTitle(res.title);
      if (res.summaryReady) setStep("summary", { status: "done" });
      if (res.cardsReady) setStep("flashcards", { status: "done" });
      if (res.quizId) { setQuizId(res.quizId); setStep("quiz", { status: "done" }); }
    }
    return res.kitId;
  }

  async function runSummaryStep(id: string) {
    const res = await runStep("summary", () => genSummary({ data: { kitId: id } }));
    if (res) { setTitle(res.title); setSummary(res.summary_md); }
    return res;
  }
  async function runCardsStep(id: string) {
    const res = await runStep("flashcards", () => genCards({ data: { kitId: id } }));
    if (res) setCards(res.cards.map((c) => ({ front: c.front, back: c.back })));
    return res;
  }
  async function runQuizStep(id: string) {
    const res = await runStep("quiz", () => genQuiz({ data: { kitId: id } }));
    if (res) setQuizId(res.quizId);
    return res;
  }

  async function handleGenerate() {
    if (!url.trim() || running) return;
    setRunning(true);
    resetPipeline();
    try {
      const id = await runTranscript();
      if (!id) return;
      // Step 2-4 run sequentially so UI reveals results progressively.
      if (steps.summary.status !== "done") {
        const s = await runSummaryStep(id);
        if (!s) return;
      }
      if (steps.flashcards.status !== "done") {
        await runCardsStep(id);
      }
      if (steps.quiz.status !== "done") {
        await runQuizStep(id);
      }
      toast.success("Study kit ready!");
    } finally {
      setRunning(false);
    }
  }

  async function retryStep(id: StepId) {
    if (running) return;
    setRunning(true);
    try {
      if (id === "transcript") {
        const kId = await runTranscript();
        if (kId) {
          if (steps.summary.status !== "done") await runSummaryStep(kId);
          if (steps.flashcards.status !== "done") await runCardsStep(kId);
          if (steps.quiz.status !== "done") await runQuizStep(kId);
        }
      } else if (kitId) {
        if (id === "summary") await runSummaryStep(kitId);
        else if (id === "flashcards") await runCardsStep(kitId);
        else if (id === "quiz") await runQuizStep(kitId);
      }
    } finally { setRunning(false); }
  }

  const anyError = Object.values(steps).some((s) => s.status === "error");
  const allDone = Object.values(steps).every((s) => s.status === "done");
  const pipelineStarted = Object.values(steps).some((s) => s.status !== "pending");

  return (
    <>
      <Header />
      <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
      <div className="mx-auto max-w-3xl px-4 py-10">
        <div className="mb-8 text-center">
          <div className="mx-auto grid h-12 w-12 place-items-center rounded-xl bg-primary/10 text-primary">
            <Sparkles className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-3xl font-bold tracking-tight">AI Study Hub</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Turn any YouTube lecture into notes, flashcards and a practice quiz.
          </p>
        </div>

        <Card className="p-6">
          <div className="grid gap-3">
            <Label htmlFor="url" className="flex items-center gap-2">
              <Youtube className="h-4 w-4" /> YouTube link
            </Label>
            <div className="flex gap-2">
              <Input
                id="url"
                placeholder="Video, Shorts, playlist, channel, or @handle link"
                value={url}
                onChange={(e) => { setUrl(e.target.value); setCheck({ status: "idle" }); }}
                disabled={running}
              />
              <Button
                variant="outline" onClick={runCheck}
                disabled={running || !url.trim() || check.status === "checking"}
                title="Check that this video has usable captions"
                aria-label="Check captions"
              >
                {check.status === "checking" ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    <span className="sr-only">Checking captions…</span>
                  </>
                ) : (
                  "Check captions"
                )}
              </Button>
            </div>

            {check.status === "ok" && (
              <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-4 w-4" />
                {check.note ?? "Captions detected — ready to generate."}
              </div>
            )}
            {check.status === "error" && (
              <div className="grid gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-200">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-medium">{check.message}</p>
                    <ul className="mt-1 list-disc pl-4 text-[11px] opacity-80">
                      <li>For channel or playlist links, QuizForge picks the first recent video with usable captions.</li>
                      <li>Private, age-restricted, live, and no-caption videos cannot be converted.</li>
                      <li>If a channel has mixed videos, paste one lecture video link for the fastest result.</li>
                    </ul>
                  </div>
                </div>
                <Button size="sm" variant="ghost" onClick={runCheck} className="self-end">
                  <RefreshCw className="mr-1 h-3 w-3" /> Retry
                </Button>
              </div>
            )}

            <Button onClick={handleGenerate} disabled={running || !url.trim()}>
              {running ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Building kit…</> : "Generate study kit"}
            </Button>
            <p className="text-xs text-muted-foreground">
              4 steps: fetch captions → summary → flashcards → quiz. Results appear as each finishes.
            </p>
          </div>
        </Card>

        {pipelineStarted && (
          <Card className="mt-6 p-6">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-sm font-semibold">Build progress</h2>
              {allDone && kitId && (
                <Button size="sm" asChild>
                  <Link to="/kit/$kitId" params={{ kitId }}>Open kit →</Link>
                </Button>
              )}
            </div>
            <ol className="grid gap-3">
              {STEP_META.map(({ id, label, icon: Icon }) => {
                const s = steps[id];
                return (
                  <li key={id} className="flex items-start gap-3 rounded-md border border-border/60 bg-card/40 p-3">
                    <div className="mt-0.5">
                      {s.status === "done" ? <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                        : s.status === "running" ? <Loader2 className="h-5 w-5 animate-spin text-primary" />
                        : s.status === "error" ? <AlertTriangle className="h-5 w-5 text-amber-500" />
                        : <Circle className="h-5 w-5 text-muted-foreground/50" />}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-center gap-2 text-sm font-medium">
                        <Icon className="h-4 w-4" /> {label}
                      </div>
                      {s.status === "running" && <p className="mt-1 text-xs text-muted-foreground">Working…</p>}
                      {s.status === "error" && (
                        <div className="mt-1 flex items-center gap-2">
                          <p className="text-xs text-amber-600 dark:text-amber-300">{s.error}</p>
                          <Button size="sm" variant="outline" onClick={() => retryStep(id)} disabled={running}>
                            <RotateCw className="mr-1 h-3 w-3" /> Try again
                          </Button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            {anyError && !running && (
              <div className="mt-4 flex justify-end">
                <Button size="sm" variant="outline" onClick={handleGenerate}>
                  <RotateCw className="mr-1 h-3 w-3" /> Restart from scratch
                </Button>
              </div>
            )}
          </Card>
        )}

        {title && (
          <Card className="mt-6 p-6">
            <h2 className="text-lg font-semibold">{title}</h2>
            {summary && (
              <div className="mt-3">
                <MarkdownNotes content={summary} />
              </div>
            )}
          </Card>
        )}

        {cards.length > 0 && (
          <div className="mt-6">
            <h3 className="mb-3 text-sm font-semibold">Flashcards ({cards.length})</h3>
            <div className="grid gap-3 sm:grid-cols-2">
              {cards.slice(0, 6).map((c, i) => (
                <div key={i} className="rounded-lg border border-border/60 bg-card p-4">
                  <p className="text-xs uppercase tracking-wide text-muted-foreground">Q</p>
                  <p className="text-sm">{c.front}</p>
                  <p className="mt-2 text-xs uppercase tracking-wide text-muted-foreground">A</p>
                  <p className="text-sm text-muted-foreground">{c.back}</p>
                </div>
              ))}
            </div>
            {cards.length > 6 && (
              <p className="mt-2 text-xs text-muted-foreground">+ {cards.length - 6} more inside the kit.</p>
            )}
          </div>
        )}

        {quizId && (
          <div className="mt-6 flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => navigate({ to: "/quiz/$quizId", params: { quizId } })}>
              Take the quiz →
            </Button>
            {kitId && (
              <Button size="sm" asChild>
                <Link to="/kit/$kitId" params={{ kitId }}>Open full kit</Link>
              </Button>
            )}
          </div>
        )}

        <div className="mt-8 text-center text-sm text-muted-foreground">
          Want to plan revision instead?{" "}
          <Link to="/planner" className="underline">Open the study planner</Link>
        </div>
      </div>
    </>
  );
}
