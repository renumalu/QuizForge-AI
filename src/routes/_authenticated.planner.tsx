import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useQuery } from "@tanstack/react-query";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useAuth } from "@/hooks/use-auth";
import { generatePlan, listMyPlans } from "@/lib/planner.functions";
import { Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

export const Route = createFileRoute("/_authenticated/planner")({
  head: () => ({
    meta: [
      { title: "AI Study Planner — QuizForge" },
      { name: "description", content: "Build a day-by-day revision plan with your subjects, weak topics and hours per day." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Planner,
});

function Planner() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const gen = useServerFn(generatePlan);
  const plans = useQuery({ queryKey: ["my-plans"], queryFn: () => listMyPlans(), enabled: !!user });

  const [title, setTitle] = useState("End-sem revision");
  const [examDate, setExamDate] = useState("");
  const [hours, setHours] = useState(3);
  const [days, setDays] = useState(14);
  const [subjects, setSubjects] = useState("Data Structures, Operating Systems, DBMS");
  const [weak, setWeak] = useState("Dynamic programming, Deadlock, Normalization");
  const [busy, setBusy] = useState(false);

  async function handleGenerate() {
    setBusy(true);
    try {
      const res = await gen({
        data: {
          title,
          exam_date: examDate || null,
          hours_per_day: Number(hours),
          days: Number(days),
          subjects: subjects.split(",").map((s) => s.trim()).filter(Boolean),
          weak_topics: weak.split(",").map((s) => s.trim()).filter(Boolean),
        },
      });
      toast.success("Plan ready!");
      navigate({ to: "/plan/$planId", params: { planId: res.planId } });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Failed to build plan");
    } finally {
      setBusy(false);
    }
  }

  if (loading || !user) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
        <div className="mx-auto max-w-4xl px-4 py-10 text-sm text-muted-foreground">Loading…</div>
      </>
    );
  }

  return (
    <>
      <Header />
      <div className="mx-auto max-w-4xl px-4 py-10">
        <BackButton />
        <h1 className="text-2xl font-bold tracking-tight">AI Study Planner</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Tell the coach what's on your plate. Get a day-by-day plan.
        </p>

        <Card className="mt-6 grid gap-4 p-6">
          <div className="grid gap-1.5">
            <Label htmlFor="title">Plan title</Label>
            <Input id="title" value={title} onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="date">Exam date (optional)</Label>
              <Input id="date" type="date" value={examDate} onChange={(e) => setExamDate(e.target.value)} />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="hours">Hours / day</Label>
              <Input
                id="hours"
                type="number"
                min={1}
                max={16}
                value={hours}
                onChange={(e) => setHours(Number(e.target.value))}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="days">Total days</Label>
              <Input
                id="days"
                type="number"
                min={3}
                max={90}
                value={days}
                onChange={(e) => setDays(Number(e.target.value))}
              />
            </div>
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="subj">Subjects (comma separated)</Label>
            <Textarea id="subj" rows={2} value={subjects} onChange={(e) => setSubjects(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="weak">Weak topics (comma separated)</Label>
            <Textarea id="weak" rows={2} value={weak} onChange={(e) => setWeak(e.target.value)} />
          </div>
          <Button onClick={handleGenerate} disabled={busy}>
            {busy ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Coaching your plan…
              </>
            ) : (
              <>
                <Plus className="mr-2 h-4 w-4" /> Generate plan
              </>
            )}
          </Button>
        </Card>

        <h2 className="mt-10 mb-3 text-lg font-semibold">Your plans</h2>
        <div className="grid gap-3">
          {!plans.data?.length ? (
            <Card className="p-6 text-sm text-muted-foreground">No plans yet.</Card>
          ) : (
            plans.data.map((p) => (
              <Link key={p.id} to="/plan/$planId" params={{ planId: p.id }}>
                <Card className="p-4 hover:border-primary/60">
                  <p className="font-medium">{p.title}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {p.exam_date ? `Exam: ${p.exam_date} · ` : ""}
                    {p.hours_per_day}h/day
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
