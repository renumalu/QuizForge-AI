import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

/**
 * Dashboard analytics: current + longest study streak, last-7-day activity,
 * "practice next" suggestion (lowest-scoring subject/quiz), plus spaced
 * repetition due count.
 */
export const getDashboardStats = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { supabase, userId } = context;
    const since = new Date();
    since.setUTCDate(since.getUTCDate() - 29); // 30-day window

    // Pull all recent activity in parallel
    const [attemptsRes, reviewsRes, kitsRes, dueRes, flashcardsAllRes, kitsAllRes, attemptsAllRes, reviewsAllRes] = await Promise.all([
      supabase
        .from("attempts")
        .select("id, quiz_id, score, total, created_at, quizzes(title, subject)")
        .eq("user_id", userId)
        .gte("created_at", since.toISOString())
        .order("created_at", { ascending: false }),
      supabase
        .from("flashcard_reviews")
        .select("id, last_reviewed_at")
        .eq("user_id", userId)
        .gte("last_reviewed_at", since.toISOString()),
      supabase
        .from("study_kits")
        .select("id, created_at")
        .eq("user_id", userId)
        .gte("created_at", since.toISOString()),
      supabase
        .from("flashcard_reviews")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .lte("due_at", new Date().toISOString()),
      // Lifetime totals for impact metrics (resume-ready quantified outcomes)
      supabase
        .from("flashcards")
        .select("id, study_kits!inner(user_id)", { count: "exact", head: true })
        .eq("study_kits.user_id", userId),
      supabase
        .from("study_kits")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
      supabase
        .from("attempts")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
      supabase
        .from("flashcard_reviews")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId),
    ]);

    const attempts = attemptsRes.data ?? [];
    const reviews = reviewsRes.data ?? [];
    const kits = kitsRes.data ?? [];

    // Distinct active days (any of the three activities counts)
    const dayKey = (d: string) => new Date(d).toISOString().slice(0, 10);
    const activeDays = new Set<string>();
    for (const a of attempts) activeDays.add(dayKey(a.created_at));
    for (const r of reviews) if (r.last_reviewed_at) activeDays.add(dayKey(r.last_reviewed_at));
    for (const k of kits) activeDays.add(dayKey(k.created_at));

    // Streak: consecutive days ending today (or yesterday) present in activeDays
    const today = new Date();
    let current = 0;
    for (let i = 0; i < 365; i++) {
      const d = new Date(today);
      d.setUTCDate(d.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      if (activeDays.has(key)) current++;
      else if (i === 0) continue; // allow "haven't studied yet today" if yesterday was active
      else break;
    }

    // Longest streak in the 30-day window
    const sorted = [...activeDays].sort();
    let longest = 0;
    let run = 0;
    let prev: string | null = null;
    for (const key of sorted) {
      if (!prev) run = 1;
      else {
        const p = new Date(prev + "T00:00:00Z");
        const c = new Date(key + "T00:00:00Z");
        const diff = Math.round((c.getTime() - p.getTime()) / 86400000);
        run = diff === 1 ? run + 1 : 1;
      }
      longest = Math.max(longest, run);
      prev = key;
    }

    // Last 7 days weekly progress bars
    const weekly: { day: string; label: string; attempts: number; reviews: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today);
      d.setUTCDate(d.getUTCDate() - i);
      const key = d.toISOString().slice(0, 10);
      weekly.push({
        day: key,
        label: d.toLocaleDateString(undefined, { weekday: "short" }),
        attempts: attempts.filter((a) => dayKey(a.created_at) === key).length,
        reviews: reviews.filter((r) => r.last_reviewed_at && dayKey(r.last_reviewed_at) === key).length,
      });
    }

    // Practice-next: lowest average % by subject (fall back to weakest quiz)
    type A = { quiz_id: string; score: number; total: number; quizzes: { title?: string; subject?: string } | null };
    const bySubject = new Map<string, { title: string; sum: number; count: number; quizId: string }>();
    for (const a of attempts as unknown as A[]) {
      const subj = a.quizzes?.subject ?? "General";
      const pct = (Number(a.score) / Math.max(1, Number(a.total))) * 100;
      const existing = bySubject.get(subj);
      if (existing) {
        existing.sum += pct;
        existing.count += 1;
      } else {
        bySubject.set(subj, { title: subj, sum: pct, count: 1, quizId: a.quiz_id });
      }
    }
    const bySubjectArr = [...bySubject.values()].map((s) => ({
      subject: s.title,
      avg: s.sum / s.count,
      quizId: s.quizId,
    }));
    const weakest = [...bySubjectArr].sort((a, b) => a.avg - b.avg).slice(0, 3);
    const strongest = [...bySubjectArr].sort((a, b) => b.avg - a.avg).slice(0, 3);

    // Totals
    const totalAttempts = attempts.length;
    const totalReviews = reviews.length;
    const totalKits = kits.length;
    const avgScore =
      attempts.length === 0
        ? null
        : Math.round(
            (attempts.reduce((s, a) => s + Number(a.score) / Math.max(1, Number(a.total)), 0) /
              attempts.length) *
              100,
          );

    // Lifetime impact metrics for resume-ready quantified outcomes.
    const flashcardsPerVideo =
      (kitsAllRes.count ?? 0) > 0
        ? Math.round(((flashcardsAllRes.count ?? 0) / (kitsAllRes.count ?? 1)) * 10) / 10
        : 0;

    return {
      streak: { current, longest: Math.max(longest, current) },
      weekly,
      weakest,
      strongest,
      dueReviews: dueRes.count ?? 0,
      totals: { attempts: totalAttempts, reviews: totalReviews, kits: totalKits, avgScore },
      impact: {
        videosProcessed: kitsAllRes.count ?? 0,
        flashcardsGenerated: flashcardsAllRes.count ?? 0,
        flashcardsPerVideo,
        quizzesCompleted: attemptsAllRes.count ?? 0,
        cardsReviewed: reviewsAllRes.count ?? 0,
        reviewStreakDays: Math.max(longest, current),
      },
    };
  });
