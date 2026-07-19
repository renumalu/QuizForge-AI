import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { useMemo, useState } from "react";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Badge } from "@/components/ui/badge";
import { getQuizForTaking, submitAttempt } from "@/lib/quiz.functions";
import { toast } from "sonner";
import { CheckCircle2, XCircle } from "lucide-react";

const SITE_URL = "https://quizforgeapp.lovable.app";

export const Route = createFileRoute("/quiz/$quizId")({
  loader: async ({ params }) => {
    try {
      const res = await getQuizForTaking({ data: { quizId: params.quizId } });
      return { title: res.quiz.title as string, description: (res.quiz.description as string | null) ?? null };
    } catch {
      return { title: "Quiz", description: null };
    }
  },
  head: ({ params, loaderData }) => {
    const url = `${SITE_URL}/quiz/${params.quizId}`;
    const title = loaderData?.title ?? "Quiz";
    const desc =
      loaderData?.description ??
      `Take the "${title}" quiz on QuizForge — auto-graded with per-question explanations.`;
    return {
      meta: [
        { title: `${title} — QuizForge Quiz` },
        { name: "description", content: desc.slice(0, 155) },
        { property: "og:title", content: `${title} — QuizForge Quiz` },
        { property: "og:description", content: desc.slice(0, 155) },
        { property: "og:url", content: url },
        { property: "og:type", content: "article" },
      ],
      links: [{ rel: "canonical", href: url }],
      scripts: [
        {
          type: "application/ld+json",
          children: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Quiz",
            name: title,
            description: desc,
            url,
            educationalUse: "Practice",
            learningResourceType: "Quiz",
            provider: { "@type": "Organization", name: "QuizForge", url: SITE_URL },
          }),
        },
      ],
    };
  },
  component: TakeQuiz,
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
interface Result {
  attemptId: string | null;
  score: number;
  total: number;
  breakdown: Breakdown[];
}

function formatAnswer(val: unknown, options: string[] | null, type: Question["type"]) {
  if (val === null || val === undefined || (Array.isArray(val) && val.length === 0)) return "—";
  if (type === "mcq" && typeof val === "number") {
    return options?.[val] ?? String(val);
  }
  if (type === "multi" && Array.isArray(val)) {
    return val.map((i) => options?.[i as number] ?? String(i)).join(", ");
  }
  if (typeof val === "object" && val !== null) {
    const o = val as Record<string, unknown>;
    if ("index" in o) return options?.[o.index as number] ?? String(o.index);
    if ("indices" in o && Array.isArray(o.indices))
      return (o.indices as number[]).map((i) => options?.[i] ?? String(i)).join(", ");
    if ("value" in o) return String(o.value);
  }
  return String(val);
}

function TakeQuiz() {
  const { quizId } = Route.useParams();
  const submit = useServerFn(submitAttempt);

  const { data, isLoading, error } = useQuery({
    queryKey: ["quiz", quizId],
    queryFn: () => getQuizForTaking({ data: { quizId } }),
  });

  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [submitting, setSubmitting] = useState(false);
  const [idx, setIdx] = useState(0);
  const [result, setResult] = useState<Result | null>(null);

  const questions = (data?.questions ?? []) as Question[];
  const current = questions[idx];
  const answered = useMemo(() => Object.keys(answers).length, [answers]);

  async function handleSubmit() {
    setSubmitting(true);
    try {
      const res = await submit({ data: { quizId, answers } });
      setResult(res as Result);
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Submission failed");
    } finally {
      setSubmitting(false);
    }
  }

  function handleRetake() {
    setResult(null);
    setAnswers({});
    setIdx(0);
  }

  if (isLoading) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
        <div className="mx-auto max-w-3xl px-4 py-10 text-sm text-muted-foreground">Loading quiz…</div>
      </>
    );
  }
  if (error || !data || !current) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-3xl px-4 pt-4"><BackButton /></div>
        <div className="mx-auto max-w-3xl px-4 py-10">
          <Card className="p-6 text-sm">
            {error instanceof Error ? error.message : "Quiz not available."}
          </Card>
        </div>
      </>
    );
  }

  // ---------- Result view ----------
  if (result) {
    const pct = Math.round((result.score / Math.max(1, result.total)) * 100);
    const qById = new Map(questions.map((q) => [q.id, q]));
    return (
      <>
        <Header />
        <div className="mx-auto max-w-3xl px-4 pt-4"><BackButton /></div>
        <div className="mx-auto max-w-3xl px-4 py-8">
          <Card className="p-8 text-center">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">
              {data.quiz.title} · Your score
            </p>
            <p className="mt-2 text-5xl font-bold tracking-tight">{pct}%</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {result.score} / {result.total} marks
            </p>
            {!result.attemptId && (
              <p className="mt-3 text-xs text-muted-foreground">
                Sign in next time to save this attempt to your history.
              </p>
            )}
            <div className="mt-6 flex justify-center gap-2">
              <Button asChild variant="outline">
                <Link to="/quizzes">Back to quizzes</Link>
              </Button>
              <Button onClick={handleRetake}>Retake</Button>
            </div>
          </Card>

          <h2 className="mt-8 mb-3 text-lg font-semibold">Answer review</h2>
          <div className="grid gap-3">
            {result.breakdown.map((b, i) => {
              const q = qById.get(b.question_id);
              return (
                <Card key={b.question_id} className="p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm">
                      {b.correct ? (
                        <CheckCircle2 className="h-4 w-4 text-emerald-500" />
                      ) : (
                        <XCircle className="h-4 w-4 text-destructive" />
                      )}
                      <span className="font-medium">
                        Question {i + 1} · {b.correct ? "Correct" : "Wrong"}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground">
                      {b.awarded}/{b.marks}
                    </span>
                  </div>
                  {q && <p className="mt-2 whitespace-pre-wrap text-sm">{q.prompt}</p>}
                  <div className="mt-2 grid gap-1 text-xs">
                    <div>
                      <span className="text-muted-foreground">Your answer: </span>
                      <span className={b.correct ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}>
                        {formatAnswer(b.user_answer, q?.options ?? null, q?.type ?? "mcq")}
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground">Correct answer: </span>
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {formatAnswer(b.correct_answer, q?.options ?? null, q?.type ?? "mcq")}
                      </span>
                    </div>
                  </div>
                  {b.explanation && (
                    <p className="mt-3 rounded-md bg-muted/50 p-3 text-sm">
                      <span className="font-medium">Explanation: </span>
                      {b.explanation}
                    </p>
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      </>
    );
  }

  // ---------- Quiz-taking view ----------
  return (
    <>
      <Header />
      <div className="mx-auto max-w-3xl px-4 pt-4"><BackButton /></div>
      <div className="mx-auto max-w-3xl px-4 py-8">

        <div className="mb-6">
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            {data.quiz.subject && <Badge variant="secondary">{data.quiz.subject}</Badge>}
            {data.quiz.difficulty && <Badge variant="outline">{data.quiz.difficulty}</Badge>}
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight">{data.quiz.title}</h1>
          {data.quiz.description && (
            <p className="mt-1 text-sm text-muted-foreground">{data.quiz.description}</p>
          )}
        </div>

        <div className="mb-4 flex items-center justify-between text-sm">
          <span>
            Question {idx + 1} of {questions.length}
          </span>
          <span className="text-muted-foreground">{answered} answered</span>
        </div>
        <Progress value={((idx + 1) / questions.length) * 100} className="mb-6" />

        <Card className="p-6">
          <div className="flex items-start justify-between gap-2">
            <p className="whitespace-pre-wrap text-base leading-relaxed">{current.prompt}</p>
            <Badge variant="outline" className="shrink-0">
              {current.type === "mcq"
                ? "Single choice"
                : current.type === "multi"
                  ? "Select all"
                  : "Numeric"}
            </Badge>
          </div>

          <div className="mt-5">
            {current.type === "mcq" && current.options && (
              <RadioGroup
                value={String(answers[current.id] ?? "")}
                onValueChange={(v) =>
                  setAnswers((a) => ({ ...a, [current.id]: Number(v) }))
                }
                className="grid gap-2"
              >
                {current.options.map((opt, i) => (
                  <label
                    key={i}
                    className="flex cursor-pointer items-center gap-3 rounded-md border border-border/60 p-3 hover:bg-accent/50"
                  >
                    <RadioGroupItem value={String(i)} />
                    <span className="text-sm">{opt}</span>
                  </label>
                ))}
              </RadioGroup>
            )}
            {current.type === "multi" && current.options && (
              <div className="grid gap-2">
                {current.options.map((opt, i) => {
                  const cur = (answers[current.id] as number[]) ?? [];
                  const checked = cur.includes(i);
                  return (
                    <label
                      key={i}
                      className="flex cursor-pointer items-center gap-3 rounded-md border border-border/60 p-3 hover:bg-accent/50"
                    >
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(v) => {
                          setAnswers((a) => {
                            const s = new Set((a[current.id] as number[]) ?? []);
                            if (v) s.add(i);
                            else s.delete(i);
                            return { ...a, [current.id]: Array.from(s).sort() };
                          });
                        }}
                      />
                      <span className="text-sm">{opt}</span>
                    </label>
                  );
                })}
              </div>
            )}
            {current.type === "nat" && (
              <div className="grid gap-1.5">
                <Label htmlFor="nat">Your answer</Label>
                <Input
                  id="nat"
                  type="number"
                  step="any"
                  value={(answers[current.id] as string) ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    setAnswers((a) => ({
                      ...a,
                      [current.id]: v === "" ? undefined : Number(v),
                    }));
                  }}
                />
              </div>
            )}
          </div>
        </Card>

        <div className="mt-6 flex items-center justify-between">
          <Button
            variant="outline"
            disabled={idx === 0}
            onClick={() => setIdx((i) => Math.max(0, i - 1))}
          >
            Previous
          </Button>
          {idx < questions.length - 1 ? (
            <Button onClick={() => setIdx((i) => Math.min(questions.length - 1, i + 1))}>
              Next
            </Button>
          ) : (
            <Button onClick={handleSubmit} disabled={submitting}>
              {submitting ? "Grading…" : "Submit quiz"}
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
