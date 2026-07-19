import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Header } from "@/components/Header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { listMyAttempts } from "@/lib/quiz.functions";
import { listMyKits } from "@/lib/study-kit.functions";
import { listMyPlans } from "@/lib/planner.functions";
import { getDashboardStats } from "@/lib/analytics.functions";
import { BookOpen, CalendarCheck, Youtube, Plus, Flame, Brain, Target, TrendingUp } from "lucide-react";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({
    meta: [
      { title: "Your Study Dashboard — QuizForge" },
      { name: "description", content: "Track your quiz streak, recent attempts, study kits and study plans in one place." },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    if (!loading && !user) navigate({ to: "/auth", replace: true });
  }, [loading, user, navigate]);

  const attempts = useQuery({ queryKey: ["my-attempts"], queryFn: () => listMyAttempts(), enabled: !!user });
  const kits = useQuery({ queryKey: ["my-kits"], queryFn: () => listMyKits(), enabled: !!user });
  const plans = useQuery({ queryKey: ["my-plans"], queryFn: () => listMyPlans(), enabled: !!user });
  const stats = useQuery({ queryKey: ["dashboard-stats"], queryFn: () => getDashboardStats(), enabled: !!user });

  if (loading || !user) {
    return (
      <>
        <Header />
        <div className="mx-auto max-w-4xl px-4 py-10 text-sm text-muted-foreground">Loading…</div>
      </>
    );
  }

  const s = stats.data;
  const maxBar = Math.max(1, ...(s?.weekly ?? []).map((d) => d.attempts + d.reviews));

  return (
    <>
      <Header />
      <div className="mx-auto w-full max-w-6xl px-4 py-10">
        <div className="relative overflow-hidden rounded-2xl border border-border/60 bg-gradient-to-br from-primary/10 via-background to-background p-6">
          <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/20 blur-3xl" />
          <h1 className="text-2xl font-bold tracking-tight">Your Study Dashboard</h1>
          <p className="mt-1 truncate text-sm text-muted-foreground">{user.email}</p>
        </div>


        {/* Streak + KPI row */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Card className="p-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Flame className="h-4 w-4 text-orange-500" /> Study streak
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-3xl font-bold">{s?.streak.current ?? 0}</span>
              <span className="text-xs text-muted-foreground">day{(s?.streak.current ?? 0) === 1 ? "" : "s"}</span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              Longest: {s?.streak.longest ?? 0} · {s?.streak.current ? "Keep it going!" : "Study today to start a streak."}
            </p>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Brain className="h-4 w-4 text-primary" /> Cards due now
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-3xl font-bold">{s?.dueReviews ?? 0}</span>
            </div>
            <Button asChild size="sm" className="mt-2 h-7 w-full" disabled={!s?.dueReviews}>
              <Link to="/review">Start review</Link>
            </Button>
          </Card>

          <Card className="p-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <TrendingUp className="h-4 w-4 text-emerald-500" /> Avg score (30d)
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-3xl font-bold">{s?.totals.avgScore ?? "—"}</span>
              {s?.totals.avgScore != null && <span className="text-xs text-muted-foreground">%</span>}
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {s?.totals.attempts ?? 0} attempt{(s?.totals.attempts ?? 0) === 1 ? "" : "s"}
            </p>
          </Card>

          <Card className="min-w-0 p-5">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Target className="h-4 w-4 text-fuchsia-500" /> Practice next
            </div>
            {s?.weakest?.length ? (
              <>
                <div className="mt-2 truncate text-base font-semibold" title={s.weakest[0].subject}>
                  {s.weakest[0].subject}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  Weakest area · avg {Math.round(s.weakest[0].avg)}%
                </p>
                <Button asChild size="sm" variant="outline" className="mt-2 h-7 w-full">
                  <Link to="/quiz/$quizId" params={{ quizId: s.weakest[0].quizId }}>
                    Retry quiz
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <div className="mt-2 text-base font-semibold text-muted-foreground">No data yet</div>
                <Button asChild size="sm" variant="outline" className="mt-2 h-7 w-full">
                  <Link to="/quizzes">Take a quiz</Link>
                </Button>
              </>
            )}
          </Card>
        </div>


        {/* Impact metrics — resume-ready quantified outcomes */}
        {s?.impact && (
          <Card className="mt-6 p-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">Impact metrics</h2>
              <span className="text-[11px] text-muted-foreground">Lifetime totals</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-6">
              <ImpactStat label="Videos processed" value={s.impact.videosProcessed} />
              <ImpactStat label="Flashcards generated" value={s.impact.flashcardsGenerated} />
              <ImpactStat label="Cards per video" value={s.impact.flashcardsPerVideo} />
              <ImpactStat label="Quizzes completed" value={s.impact.quizzesCompleted} />
              <ImpactStat label="Cards reviewed" value={s.impact.cardsReviewed} />
              <ImpactStat label="Best streak (days)" value={s.impact.reviewStreakDays} />
            </div>
          </Card>
        )}

        <div className="mt-6 grid gap-4 lg:grid-cols-3">
          <Card className="min-w-0 p-5 lg:col-span-2">

            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold">This week</h2>
              <span className="text-[11px] text-muted-foreground">Attempts + reviews per day</span>
            </div>
            <div className="mt-4 flex h-32 items-end gap-3">
              {(s?.weekly ?? []).map((d) => {
                const total = d.attempts + d.reviews;
                const hAtt = (d.attempts / maxBar) * 100;
                const hRev = (d.reviews / maxBar) * 100;
                return (
                  <div key={d.day} className="flex flex-1 flex-col items-center gap-1">
                    <div className="flex h-full w-full flex-col justify-end overflow-hidden rounded-md bg-muted/50">
                      <div className="w-full bg-primary/70 transition-all" style={{ height: `${hRev}%` }} title={`${d.reviews} reviews`} />
                      <div className="w-full bg-primary transition-all" style={{ height: `${hAtt}%` }} title={`${d.attempts} attempts`} />
                    </div>
                    <span className="text-[10px] text-muted-foreground">{d.label}</span>
                    <span className="text-[10px] font-medium">{total || ""}</span>
                  </div>
                );
              })}
            </div>
            <div className="mt-3 flex items-center gap-4 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-primary" /> Attempts</span>
              <span className="flex items-center gap-1"><span className="h-2 w-2 rounded-sm bg-primary/70" /> Flashcard reviews</span>
            </div>
          </Card>

          <Card className="min-w-0 p-5">
            <h2 className="text-sm font-semibold">Focus areas</h2>
            <div className="mt-3 grid gap-4">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Weakest topics</p>
                {s?.weakest?.length ? (
                  <ul className="mt-2 grid gap-1.5 text-sm">
                    {s.weakest.map((w) => (
                      <li key={"w-" + w.subject} className="flex items-center justify-between gap-2">
                        <Link to="/quiz/$quizId" params={{ quizId: w.quizId }} className="min-w-0 flex-1 truncate hover:underline" title={w.subject}>
                          {w.subject}
                        </Link>
                        <span className="shrink-0 rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] text-destructive">
                          {Math.round(w.avg)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">No data yet.</p>
                )}
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">Strongest topics</p>
                {s?.strongest?.length ? (
                  <ul className="mt-2 grid gap-1.5 text-sm">
                    {s.strongest.map((w) => (
                      <li key={"s-" + w.subject} className="flex items-center justify-between gap-2">
                        <Link to="/quiz/$quizId" params={{ quizId: w.quizId }} className="min-w-0 flex-1 truncate hover:underline" title={w.subject}>
                          {w.subject}
                        </Link>
                        <span className="shrink-0 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                          {Math.round(w.avg)}%
                        </span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-xs text-muted-foreground">Take a few quizzes to see your top subjects.</p>
                )}
              </div>
            </div>
          </Card>

        </div>

        {/* Existing lists */}
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          <Card className="min-w-0 p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="truncate text-sm font-semibold">Recent attempts</h2>
              <Button asChild size="sm" variant="ghost" className="shrink-0"><Link to="/history">View all</Link></Button>
            </div>
            {!attempts.data?.length ? (
              <p className="text-xs text-muted-foreground">
                No attempts yet. <Link to="/quizzes" className="underline">Take a quiz</Link>
              </p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {attempts.data.slice(0, 5).map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-2">
                    <Link
                      to="/attempt/$attemptId"
                      params={{ attemptId: a.id }}
                      className="min-w-0 flex-1 truncate hover:underline"
                      title={(a as { quizzes?: { title?: string } }).quizzes?.title ?? "Quiz"}
                    >
                      {(a as { quizzes?: { title?: string } }).quizzes?.title ?? "Quiz"}
                    </Link>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {Math.round((Number(a.score) / Math.max(1, Number(a.total))) * 100)}%
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="min-w-0 p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="truncate text-sm font-semibold">Study kits</h2>
              <Button asChild size="sm" variant="ghost" className="shrink-0"><Link to="/study" aria-label="Create a new study kit"><Plus className="h-3.5 w-3.5" /></Link></Button>
            </div>
            {!kits.data?.length ? (
              <p className="text-xs text-muted-foreground">
                <Link to="/study" className="underline">Turn a YouTube video</Link> into notes.
              </p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {kits.data.slice(0, 5).map((k) => (
                  <li key={k.id} className="min-w-0">
                    <Link
                      to="/kit/$kitId"
                      params={{ kitId: k.id }}
                      className="block truncate hover:underline"
                      title={k.title}
                    >
                      {k.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="min-w-0 p-5">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 className="truncate text-sm font-semibold">Study plans</h2>
              <Button asChild size="sm" variant="ghost" className="shrink-0"><Link to="/planner" aria-label="Create a new study plan"><Plus className="h-3.5 w-3.5" /></Link></Button>
            </div>
            {!plans.data?.length ? (
              <p className="text-xs text-muted-foreground">
                <Link to="/planner" className="underline">Build a revision plan</Link>.
              </p>
            ) : (
              <ul className="grid gap-2 text-sm">
                {plans.data.slice(0, 5).map((p) => (
                  <li key={p.id} className="min-w-0">
                    <Link
                      to="/plan/$planId"
                      params={{ planId: p.id }}
                      className="block truncate hover:underline"
                      title={p.title}
                    >
                      {p.title}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="mt-8 grid gap-3 md:grid-cols-2 lg:grid-cols-4">

          <Button asChild variant="outline" className="h-auto justify-start p-4">
            <Link to="/quizzes"><BookOpen className="mr-3 h-5 w-5" /> Browse quizzes</Link>
          </Button>
          <Button asChild variant="outline" className="h-auto justify-start p-4">
            <Link to="/study"><Youtube className="mr-3 h-5 w-5" /> YouTube → notes</Link>
          </Button>
          <Button asChild variant="outline" className="h-auto justify-start p-4">
            <Link to="/review"><Brain className="mr-3 h-5 w-5" /> Review flashcards</Link>
          </Button>
          <Button asChild variant="outline" className="h-auto justify-start p-4">
            <Link to="/planner"><CalendarCheck className="mr-3 h-5 w-5" /> Study planner</Link>
          </Button>
        </div>
      </div>
    </>
  );
}

function ImpactStat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <div className="text-2xl font-bold tabular-nums">{value}</div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}
