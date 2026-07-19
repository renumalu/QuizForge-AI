import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { Header } from "@/components/Header";
import { BackButton } from "@/components/BackButton";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { getPlan, toggleTask } from "@/lib/planner.functions";
import { Progress } from "@/components/ui/progress";
import { Pomodoro } from "@/components/Pomodoro";

export const Route = createFileRoute("/_authenticated/plan/$planId")({
  component: PlanDetail,
});

function PlanDetail() {
  const { planId } = Route.useParams();
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const tt = useServerFn(toggleTask);

  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const { data, isLoading } = useQuery({
    queryKey: ["plan", planId],
    queryFn: () => getPlan({ data: { planId } }),
    enabled: !!user,
  });

  if (loading || isLoading) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-6xl px-4 pt-4"><BackButton /></div>
        <div className="mx-auto max-w-4xl px-4 py-10 text-sm text-muted-foreground">Loading plan…</div>
      </>
    );
  }
  if (!data) return null;

  const plan = data.plan as {
    id: string;
    title: string;
    exam_date: string | null;
    hours_per_day: number;
    plan_json: { phases?: Array<{ name: string; summary: string }> };
  };
  const tasks = data.tasks as Array<{
    id: string;
    day_index: number;
    title: string;
    description: string | null;
    completed: boolean;
  }>;

  const byDay = new Map<number, typeof tasks>();
  for (const t of tasks) {
    const arr = byDay.get(t.day_index) ?? [];
    arr.push(t);
    byDay.set(t.day_index, arr);
  }
  const days = Array.from(byDay.keys()).sort((a, b) => a - b);
  const done = tasks.filter((t) => t.completed).length;
  const pct = Math.round((done / Math.max(1, tasks.length)) * 100);

  async function onToggle(id: string, completed: boolean) {
    await tt({ data: { taskId: id, completed } });
    qc.invalidateQueries({ queryKey: ["plan", planId] });
  }

  return (
    <>
      <Header />
      <div className="mx-auto max-w-4xl px-4 pt-4"><BackButton fallback="/planner" /></div>
      <div className="mx-auto max-w-4xl px-4 py-8">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{plan.title}</h1>
            <p className="text-sm text-muted-foreground">
              {plan.exam_date ? `Exam: ${plan.exam_date} · ` : ""}
              {plan.hours_per_day}h/day · {days.length} days
            </p>
          </div>
          <Button asChild variant="outline">
            <Link to="/planner">All plans</Link>
          </Button>
        </div>

        <Card className="p-4">
          <div className="flex items-center justify-between text-sm">
            <span>Progress</span>
            <span className="text-muted-foreground">
              {done}/{tasks.length} tasks · {pct}%
            </span>
          </div>
          <Progress value={pct} className="mt-2" />
        </Card>

        {plan.plan_json?.phases?.length ? (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {plan.plan_json.phases.map((p, i) => (
              <Card key={i} className="p-4">
                <p className="text-xs uppercase tracking-wider text-muted-foreground">Phase {i + 1}</p>
                <p className="mt-1 font-semibold">{p.name}</p>
                <p className="mt-1 text-xs text-muted-foreground">{p.summary}</p>
              </Card>
            ))}
          </div>
        ) : null}

        <div className="mt-6">
          <Pomodoro planId={planId} tasks={tasks} />
        </div>

        <div className="mt-8 grid gap-4">
          {days.map((d) => {
            const items = byDay.get(d)!;
            return (
              <Card key={d} className="p-4">
                <div className="mb-2 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Day {d}</h3>
                  {items[0]?.description && (
                    <span className="text-xs text-muted-foreground">{items[0].description}</span>
                  )}
                </div>
                <ul className="grid gap-2">
                  {items.map((t) => (
                    <li key={t.id} className="flex items-start gap-2">
                      <Checkbox
                        checked={t.completed}
                        onCheckedChange={(v) => onToggle(t.id, !!v)}
                        className="mt-0.5"
                      />
                      <span className={`text-sm ${t.completed ? "text-muted-foreground line-through" : ""}`}>
                        {t.title}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>
            );
          })}
        </div>
      </div>
    </>
  );
}
