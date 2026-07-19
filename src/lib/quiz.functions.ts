import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const AnswersSchema = z.record(z.string(), z.unknown());

function publicClient() {
  const key = process.env.SUPABASE_PUBLISHABLE_KEY!;
  const url = process.env.SUPABASE_URL!;
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const h = new Headers(init?.headers);
        if (key.startsWith("sb_") && h.get("Authorization") === `Bearer ${key}`) h.delete("Authorization");
        h.set("apikey", key);
        return fetch(input, { ...init, headers: h });
      },
    },
  });
}

export const listPublicQuizzes = createServerFn({ method: "GET" }).handler(async () => {
  const sb = publicClient();
  const { data, error } = await sb
    .from("quizzes")
    .select("id, title, description, subject, difficulty, created_at, source_kit_id")
    .eq("is_public", true)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(error.message);
  return data ?? [];
});

export const getQuizForTaking = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { quizId: string }) => z.object({ quizId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    // Authenticated client — RLS returns public quizzes AND the caller's own private quizzes.
    const { data: quiz, error: qErr } = await context.supabase
      .from("quizzes")
      .select("id, title, description, subject, difficulty")
      .eq("id", data.quizId)
      .maybeSingle();
    if (qErr) throw new Error(qErr.message);
    if (!quiz) throw new Error("Quiz not found");

    const { data: questions, error: qsErr } = await context.supabase
      .from("questions")
      .select("id, position, type, prompt, options, marks")
      .eq("quiz_id", data.quizId)
      .order("position");
    if (qsErr) throw new Error(qsErr.message);
    return { quiz, questions: questions ?? [] };
  });

export const submitAttempt = createServerFn({ method: "POST" })
  .inputValidator((d: { quizId: string; answers: Record<string, unknown> }) =>
    z.object({ quizId: z.string().uuid(), answers: AnswersSchema }).parse(d),
  )
  .handler(async ({ data }) => {
    const { gradeAnswer } = await import("./grading.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { assertRateLimit, rateKeyFor } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const req = getRequest();
    // Identify caller for rate-limit key (auth token if present, else IP)
    let uid: string | null = null;
    const auth = req?.headers.get("authorization");
    if (auth?.startsWith("Bearer ")) {
      const token = auth.slice(7);
      if (token.split(".").length === 3) {
        const { data: claim } = await supabaseAdmin.auth.getClaims(token);
        uid = claim?.claims?.sub ?? null;
      }
    }
    assertRateLimit({ key: rateKeyFor("submitAttempt", uid, req), capacity: 20, refillPerMin: 20 });

    const { data: qs, error } = await supabaseAdmin
      .from("questions")
      .select("id, type, correct, tolerance, marks, explanation")
      .eq("quiz_id", data.quizId);
    if (error) throw new Error(error.message);
    if (!qs?.length) throw new Error("No questions");

    let score = 0;
    let total = 0;
    const breakdown = qs.map((q) => {
      total += q.marks;
      const user = data.answers[q.id];
      const isCorrect = gradeAnswer(
        q.type as "mcq" | "multi" | "nat",
        q.correct as never,
        q.tolerance as number | null,
        user,
      );
      if (isCorrect) score += q.marks;
      return {
        question_id: q.id,
        correct: isCorrect,
        awarded: isCorrect ? q.marks : 0,
        marks: q.marks,
        user_answer: user ?? null,
        correct_answer: q.correct,
        explanation: q.explanation,
      };
    });

    // Try to persist if a bearer token is present
    let attemptId: string | null = null;
    try {
      const { getRequest } = await import("@tanstack/react-start/server");
      const req = getRequest();
      const auth = req?.headers.get("authorization");
      if (auth?.startsWith("Bearer ")) {
        const token = auth.slice(7);
        if (token.split(".").length === 3) {
          const { data: claim } = await supabaseAdmin.auth.getClaims(token);
          const uid = claim?.claims?.sub;
          if (uid) {
            const { data: ins, error: iErr } = await supabaseAdmin
              .from("attempts")
              .insert({
                quiz_id: data.quizId,
                user_id: uid,
                score,
                total,
                answers: data.answers as never,
                breakdown: breakdown as never,
              })
              .select("id")
              .single();
            if (!iErr && ins) attemptId = ins.id;
          }
        }
      }
    } catch (e) {
      console.error("attempt persist skipped", e);
    }

    return { attemptId, score, total, breakdown };
  });

export const listMyAttempts = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("attempts")
      .select("id, quiz_id, score, total, created_at, quizzes(title)")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false })
      .limit(50);
    if (error) throw new Error(error.message);
    return data ?? [];
  });

export const getAttempt = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { attemptId: string }) => z.object({ attemptId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: att, error } = await context.supabase
      .from("attempts")
      .select("id, quiz_id, score, total, breakdown, created_at, answers, quizzes(title)")
      .eq("id", data.attemptId)
      .eq("user_id", context.userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!att) throw new Error("Attempt not found");
    return att;
  });

const QuestionInput = z.object({
  type: z.enum(["mcq", "multi", "nat"]),
  prompt: z.string().min(1),
  options: z.array(z.string()).optional(),
  correct: z.union([
    z.object({ index: z.number().int() }),
    z.object({ indices: z.array(z.number().int()) }),
    z.object({ value: z.number() }),
  ]),
  tolerance: z.number().optional(),
  marks: z.number().int().min(1).max(10).default(1),
  explanation: z.string().optional(),
});

export const createQuiz = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: {
    title: string;
    description?: string;
    subject?: string;
    difficulty?: string;
    is_public?: boolean;
    questions: unknown[];
  }) =>
    z.object({
      title: z.string().min(1).max(200),
      description: z.string().max(1000).optional(),
      subject: z.string().max(80).optional(),
      difficulty: z.string().max(20).optional(),
      is_public: z.boolean().optional(),
      questions: z.array(QuestionInput).min(1).max(50),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { data: quiz, error } = await context.supabase
      .from("quizzes")
      .insert({
        title: data.title,
        description: data.description ?? null,
        subject: data.subject ?? null,
        difficulty: data.difficulty ?? null,
        is_public: data.is_public ?? true,
        created_by: context.userId,
      })
      .select("id")
      .single();
    if (error || !quiz) throw new Error(error?.message ?? "Failed to create quiz");
    const rows = data.questions.map((q, i) => ({
      quiz_id: quiz.id,
      position: i + 1,
      type: q.type,
      prompt: q.prompt,
      options: q.options ?? null,
      correct: q.correct,
      tolerance: q.tolerance ?? null,
      marks: q.marks,
      explanation: q.explanation ?? null,
    }));
    const { error: qErr } = await context.supabase.from("questions").insert(rows);
    if (qErr) throw new Error(qErr.message);
    return { quizId: quiz.id };
  });
