import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useAuth } from "@/hooks/use-auth";
import { createQuiz } from "@/lib/quiz.functions";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/quizzes/new")({
  head: () => ({
    meta: [{ title: "Create a quiz — QuizForge" }, { name: "robots", content: "noindex" }],
  }),
  component: NewQuiz,
});

type QDraft = {
  type: "mcq" | "multi" | "nat";
  prompt: string;
  options: string[];
  correctIndex: number;
  correctIndices: number[];
  correctValue: string;
  explanation: string;
  marks: number;
};

function blankQ(): QDraft {
  return {
    type: "mcq",
    prompt: "",
    options: ["", "", "", ""],
    correctIndex: 0,
    correctIndices: [],
    correctValue: "",
    explanation: "",
    marks: 1,
  };
}

function NewQuiz() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const create = useServerFn(createQuiz);

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [subject, setSubject] = useState("");
  const [difficulty, setDifficulty] = useState("medium");
  const [isPublic, setIsPublic] = useState(true);
  const [qs, setQs] = useState<QDraft[]>([blankQ()]);
  const [busy, setBusy] = useState(false);

  function updateQ(i: number, patch: Partial<QDraft>) {
    setQs((prev) => prev.map((q, idx) => (idx === i ? { ...q, ...patch } : q)));
  }

  async function handleSave() {
    if (!title.trim()) return toast.error("Give the quiz a title");
    setBusy(true);
    try {
      const questions = qs.map((q) => {
        const base: {
          type: "mcq" | "multi" | "nat";
          prompt: string;
          marks: number;
          explanation?: string;
          options?: string[];
          correct: Record<string, unknown>;
          tolerance?: number;
        } = {
          type: q.type,
          prompt: q.prompt,
          marks: q.marks,
          explanation: q.explanation || undefined,
          correct: {},
        };
        if (q.type === "mcq") {
          base.options = q.options;
          base.correct = { index: q.correctIndex };
        } else if (q.type === "multi") {
          base.options = q.options;
          base.correct = { indices: q.correctIndices };
        } else {
          base.correct = { value: Number(q.correctValue) };
          base.tolerance = 0.01;
        }
        return base;
      });
      const res = await create({
        data: {
          title,
          description: description || undefined,
          subject: subject || undefined,
          difficulty,
          is_public: isPublic,
          questions,
        },
      });
      toast.success("Quiz created!");
      navigate({ to: "/quiz/$quizId", params: { quizId: res.quizId } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to create");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) return null;

  return (
    <>
      <Header />
      <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
      <div className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="text-2xl font-bold tracking-tight">New quiz</h1>

        <Card className="mt-4 grid gap-4 p-6">
          <div className="grid gap-1.5">
            <Label htmlFor="t">Title</Label>
            <Input id="t" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="d">Description</Label>
            <Textarea id="d" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="s">Subject</Label>
              <Input id="s" value={subject} onChange={(e) => setSubject(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label>Difficulty</Label>
              <Select value={difficulty} onValueChange={setDifficulty}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="easy">Easy</SelectItem>
                  <SelectItem value="medium">Medium</SelectItem>
                  <SelectItem value="hard">Hard</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <Checkbox checked={isPublic} onCheckedChange={(v) => setIsPublic(!!v)} />
              Public
            </label>
          </div>
        </Card>

        <div className="mt-6 space-y-4">
          {qs.map((q, i) => (
            <Card key={i} className="grid gap-3 p-5">
              <div className="flex items-center justify-between">
                <p className="text-sm font-semibold">Question {i + 1}</p>
                {qs.length > 1 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setQs((p) => p.filter((_, idx) => idx !== i))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="grid gap-1.5">
                  <Label>Type</Label>
                  <Select value={q.type} onValueChange={(v) => updateQ(i, { type: v as QDraft["type"] })}>
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="mcq">Single choice (MCQ)</SelectItem>
                      <SelectItem value="multi">Multi-select</SelectItem>
                      <SelectItem value="nat">Numeric answer</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid gap-1.5">
                  <Label>Marks</Label>
                  <Input
                    type="number"
                    min={1}
                    max={10}
                    value={q.marks}
                    onChange={(e) => updateQ(i, { marks: Number(e.target.value) })}
                  />
                </div>
              </div>
              <div className="grid gap-1.5">
                <Label>Prompt</Label>
                <Textarea rows={2} value={q.prompt} onChange={(e) => updateQ(i, { prompt: e.target.value })} />
              </div>

              {(q.type === "mcq" || q.type === "multi") && (
                <div className="grid gap-2">
                  <Label className="text-xs">Options (mark correct)</Label>
                  {q.options.map((opt, oi) => (
                    <div key={oi} className="flex items-center gap-2">
                      {q.type === "mcq" ? (
                        <input
                          type="radio"
                          checked={q.correctIndex === oi}
                          onChange={() => updateQ(i, { correctIndex: oi })}
                          className="h-4 w-4"
                        />
                      ) : (
                        <Checkbox
                          checked={q.correctIndices.includes(oi)}
                          onCheckedChange={(v) => {
                            const s = new Set(q.correctIndices);
                            if (v) s.add(oi);
                            else s.delete(oi);
                            updateQ(i, { correctIndices: Array.from(s).sort() });
                          }}
                        />
                      )}
                      <Input
                        value={opt}
                        onChange={(e) => {
                          const opts = [...q.options];
                          opts[oi] = e.target.value;
                          updateQ(i, { options: opts });
                        }}
                        placeholder={`Option ${oi + 1}`}
                      />
                    </div>
                  ))}
                </div>
              )}
              {q.type === "nat" && (
                <div className="grid gap-1.5">
                  <Label>Correct numeric value</Label>
                  <Input
                    type="number"
                    step="any"
                    value={q.correctValue}
                    onChange={(e) => updateQ(i, { correctValue: e.target.value })}
                  />
                </div>
              )}
              <div className="grid gap-1.5">
                <Label>Explanation (optional)</Label>
                <Textarea
                  rows={2}
                  value={q.explanation}
                  onChange={(e) => updateQ(i, { explanation: e.target.value })}
                />
              </div>
            </Card>
          ))}
          <Button variant="outline" onClick={() => setQs((p) => [...p, blankQ()])}>
            <Plus className="mr-2 h-4 w-4" /> Add question
          </Button>
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <Button variant="outline" onClick={() => navigate({ to: "/quizzes" })}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={busy}>
            {busy ? "Saving…" : "Create quiz"}
          </Button>
        </div>
      </div>
    </>
  );
}
