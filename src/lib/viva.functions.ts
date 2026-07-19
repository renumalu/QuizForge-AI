import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { generateText, Output, NoObjectGeneratedError } from "ai";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

const TOTAL_QUESTIONS = 6;

// Expanded, boundary-safe filler patterns. Order matters: multi-word first so
// they consume before single-word matches double-count them.
const FILLER_PATTERNS: RegExp[] = [
  /\byou\s+know\b/gi,
  /\bi\s+mean\b/gi,
  /\bsort\s+of\b/gi,
  /\bkind\s+of\b/gi,
  /\bkinda\b/gi,
  /\bsorta\b/gi,
  /\bum+\b/gi,
  /\buh+\b/gi,
  /\berm+\b/gi,
  /\bhmm+\b/gi,
  /\bah+\b/gi,
  /\ber+\b/gi,
  /\blike\b/gi,
  /\bbasically\b/gi,
  /\bactually\b/gi,
  /\bliterally\b/gi,
  /\bright\?/gi,
  /\bso\s+yeah\b/gi,
];

type Difficulty = "easy" | "medium" | "hard";

interface Rubric {
  correctness: number; // 0-10
  completeness: number;
  clarity: number;
}

interface Turn {
  index: number;
  difficulty: Difficulty;
  topic: string;
  question: string;
  answer?: string;
  score?: number;
  feedback?: string;
  correct_points?: string[];
  missed_points?: string[];
  evidence?: string[];
  rubric?: Rubric;
  wpm?: number;
  filler_count?: number;
  duration_ms?: number;
  voiced_ms?: number;
}

async function loadKitChunks(kitId: string, userId: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: kit } = await supabaseAdmin
    .from("study_kits")
    .select("id, user_id, is_public, title")
    .eq("id", kitId)
    .maybeSingle();
  if (!kit) throw new Error("Study kit not found");
  if (!kit.is_public && kit.user_id !== userId) throw new Error("This kit is private");
  const { data: chunks } = await supabaseAdmin
    .from("kit_chunks")
    .select("position, text")
    .eq("kit_id", kitId)
    .order("position");
  const text = (chunks ?? []).map((c) => c.text).join(" ").replace(/\s+/g, " ").trim();
  if (!text) throw new Error("This kit has no transcript. Regenerate the kit first.");
  return { kit, text: text.length > 14000 ? text.slice(0, 14000) : text };
}

function pickDifficulty(prev?: Turn): Difficulty {
  if (!prev || prev.score == null) return "easy";
  if (prev.score >= 8) return prev.difficulty === "easy" ? "medium" : "hard";
  if (prev.score <= 4) return prev.difficulty === "hard" ? "medium" : "easy";
  return prev.difficulty;
}

const QuestionSchema = z.object({
  topic: z.string(),
  question: z.string(),
});

async function generateNextQuestion(
  kitText: string,
  kitTitle: string,
  history: Turn[],
  difficulty: Difficulty,
) {
  const { createLovableAiGateway } = await import("./ai-gateway.server");
  const model = createLovableAiGateway()("openai/gpt-5.5");
  const asked = history.map((t, i) => `Q${i + 1}: ${t.question}`).join("\n") || "(none yet)";
  const perf = history
    .filter((t) => t.score != null)
    .map((t) => `Q${t.index + 1} scored ${t.score}/10 (${t.difficulty})`)
    .join("; ") || "n/a";

  try {
    const result = await generateText({
      model,
      output: Output.object({ schema: QuestionSchema }),
      system:
        "You are a strict but fair viva (oral exam) examiner for a college student. Ask ONE question at a time based strictly on the study material. Never repeat a previously asked question. Keep it conversational, 1-2 sentences max, no preamble.",
      prompt: `STUDY KIT TITLE: ${kitTitle}\n\nSTUDY MATERIAL:\n${kitText}\n\nQUESTIONS ALREADY ASKED:\n${asked}\n\nPAST PERFORMANCE: ${perf}\n\nAsk the next question at ${difficulty.toUpperCase()} difficulty. Return the specific sub-topic it targets and the question itself.`,
    });
    return result.output;
  } catch (e) {
    if (NoObjectGeneratedError.isInstance(e)) {
      return { topic: "General", question: "Explain the core idea covered in this material in your own words." };
    }
    throw e;
  }
}

const GradeSchema = z.object({
  score: z.number().min(0).max(10),
  feedback: z.string(),
  correct_points: z.array(z.string()),
  missed_points: z.array(z.string()),
  evidence: z.array(z.string()).describe("Up to 3 short verbatim excerpts (<=280 chars each) from the SOURCE MATERIAL used to judge this answer."),
  rubric: z.object({
    correctness: z.number().min(0).max(10),
    completeness: z.number().min(0).max(10),
    clarity: z.number().min(0).max(10),
  }),
});

async function gradeAnswer(kitText: string, question: string, answer: string) {
  const { createLovableAiGateway } = await import("./ai-gateway.server");
  const model = createLovableAiGateway()("openai/gpt-5.5");
  try {
    const result = await generateText({
      model,
      output: Output.object({ schema: GradeSchema }),
      system:
        "You are a strict university viva examiner. Grade the student's SPOKEN answer against the source material. Score 0-10 overall (0=off-topic/blank, 5=partial, 8=solid, 10=complete & precise). Also provide a per-criterion rubric (correctness, completeness, clarity) each 0-10. Cite up to 3 SHORT verbatim excerpts (each <=280 chars) from the SOURCE MATERIAL that justify your grade — these are the exact evidence snippets the student should have referenced. Ignore filler words and speech disfluencies. If the answer is empty or meaningless, score 0.",
      prompt: `SOURCE MATERIAL:\n${kitText}\n\nQUESTION: ${question}\n\nSTUDENT'S ANSWER (transcribed from speech): "${answer}"\n\nGrade it. Return JSON with score, feedback, correct_points, missed_points, evidence (verbatim excerpts from SOURCE), and rubric.`,
    });
    // Clamp evidence length defensively.
    const out = result.output;
    out.evidence = (out.evidence ?? []).slice(0, 3).map((e) => e.length > 320 ? e.slice(0, 317) + "..." : e);
    return out;
  } catch (e) {
    if (NoObjectGeneratedError.isInstance(e)) {
      return {
        score: 0,
        feedback: "We couldn't grade this answer automatically. Try re-recording.",
        correct_points: [],
        missed_points: [],
        evidence: [],
        rubric: { correctness: 0, completeness: 0, clarity: 0 },
      };
    }
    throw e;
  }
}

function normaliseTranscript(raw: string): string {
  return raw
    .toLowerCase()
    // Strip punctuation except apostrophes inside words
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function countFillers(normalised: string): number {
  let n = 0;
  for (const re of FILLER_PATTERNS) {
    re.lastIndex = 0;
    const m = normalised.match(re);
    if (m) n += m.length;
  }
  return n;
}

/**
 * Speech metrics. Prefer voicedMs (voice-activity time) over raw recording
 * duration for WPM — pauses and thinking silence shouldn't drag the pace down.
 * Fallback to durationMs if VAD wasn't reported.
 */
function measureSpeech(rawAnswer: string, durationMs: number, voicedMs?: number) {
  const normalised = normaliseTranscript(rawAnswer);
  // Strip fillers before counting content words for WPM (measures useful pace).
  let contentText = normalised;
  for (const re of FILLER_PATTERNS) { re.lastIndex = 0; contentText = contentText.replace(re, " "); }
  const contentWords = (contentText.match(/\S+/g) ?? []).length;

  const effectiveMs = voicedMs && voicedMs > 500 ? voicedMs : durationMs;
  const minutes = Math.max(effectiveMs / 60000, 0.05);
  const wpm = Math.round(contentWords / minutes);
  const filler_count = countFillers(normalised);
  return { wpm, filler_count, words: contentWords };
}

/** Start a new viva session and return the first question. */
export const startVivaSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { kitId: string }) => z.object({ kitId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;
    const { kit, text } = await loadKitChunks(data.kitId, userId);

    const first = await generateNextQuestion(text, kit.title ?? "Study Kit", [], "easy");
    const firstTurn: Turn = {
      index: 0,
      difficulty: "easy",
      topic: first.topic,
      question: first.question,
    };

    const { data: session, error } = await supabaseAdmin
      .from("viva_sessions")
      .insert({
        user_id: userId,
        kit_id: data.kitId,
        status: "active",
        turns: [firstTurn] as unknown as never,
      })
      .select("id")
      .single();
    if (error) throw new Error(error.message);

    return {
      sessionId: session.id,
      kitTitle: kit.title ?? "Study Kit",
      question: firstTurn.question,
      topic: firstTurn.topic,
      difficulty: firstTurn.difficulty,
      index: 0,
      total: TOTAL_QUESTIONS,
    };
  });

/** Submit a transcribed answer, grade it, and get the next question (or finish). */
export const submitVivaAnswer = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { sessionId: string; answer: string; durationMs: number; voicedMs?: number }) =>
    z.object({
      sessionId: z.string().uuid(),
      answer: z.string().max(4000),
      durationMs: z.number().int().min(0).max(10 * 60 * 1000),
      voicedMs: z.number().int().min(0).max(10 * 60 * 1000).optional(),
    }).parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { userId } = context;

    const { data: session } = await supabaseAdmin
      .from("viva_sessions")
      .select("id, user_id, kit_id, status, turns")
      .eq("id", data.sessionId)
      .maybeSingle();
    if (!session || session.user_id !== userId) throw new Error("Session not found");
    if (session.status !== "active") throw new Error("Session already finished");

    const turns = (session.turns as unknown as Turn[]) ?? [];
    const current = turns[turns.length - 1];
    if (!current) throw new Error("No active question");

    const { kit, text } = await loadKitChunks(session.kit_id, userId);
    const grade = await gradeAnswer(text, current.question, data.answer.trim());
    const speech = measureSpeech(data.answer, data.durationMs, data.voicedMs);

    current.answer = data.answer;
    current.score = grade.score;
    current.feedback = grade.feedback;
    current.correct_points = grade.correct_points;
    current.missed_points = grade.missed_points;
    current.evidence = grade.evidence;
    current.rubric = grade.rubric;
    current.wpm = speech.wpm;
    current.filler_count = speech.filler_count;
    current.duration_ms = data.durationMs;
    current.voiced_ms = data.voicedMs;

    const isDone = turns.length >= TOTAL_QUESTIONS;

    if (!isDone) {
      const nextDifficulty = pickDifficulty(current);
      const next = await generateNextQuestion(text, kit.title ?? "Study Kit", turns, nextDifficulty);
      const nextTurn: Turn = {
        index: turns.length,
        difficulty: nextDifficulty,
        topic: next.topic,
        question: next.question,
      };
      turns.push(nextTurn);
      await supabaseAdmin
        .from("viva_sessions")
        .update({ turns: turns as unknown as never })
        .eq("id", data.sessionId);
      return {
        done: false as const,
        grade: {
          score: grade.score, feedback: grade.feedback,
          correct_points: grade.correct_points, missed_points: grade.missed_points,
          evidence: grade.evidence, rubric: grade.rubric,
          wpm: speech.wpm, filler_count: speech.filler_count,
        },
        next: {
          question: nextTurn.question, topic: nextTurn.topic,
          difficulty: nextTurn.difficulty, index: nextTurn.index,
          total: TOTAL_QUESTIONS,
        },
      };
    }

    const scored = turns.filter((t) => t.score != null);
    const avgScore = scored.length
      ? Math.round((scored.reduce((s, t) => s + (t.score ?? 0), 0) / scored.length) * 10) / 10
      : 0;
    const wpmVals = scored.map((t) => t.wpm ?? 0).filter((v) => v > 0);
    const avgWpm = wpmVals.length ? Math.round(wpmVals.reduce((a, b) => a + b, 0) / wpmVals.length) : 0;
    const totalFiller = scored.reduce((s, t) => s + (t.filler_count ?? 0), 0);
    const weak = scored.filter((t) => (t.score ?? 0) < 6).map((t) => t.topic);
    const strong = scored.filter((t) => (t.score ?? 0) >= 8).map((t) => t.topic);

    const overall = avgScore >= 8
      ? `Strong performance overall (${avgScore}/10). You demonstrated solid understanding across topics.`
      : avgScore >= 6
      ? `Decent grasp (${avgScore}/10). Revisit the weaker areas below and re-attempt this viva.`
      : `Needs work (${avgScore}/10). Re-study the kit's notes and flashcards, then retry — focus especially on the weak topics.`;

    await supabaseAdmin
      .from("viva_sessions")
      .update({
        turns: turns as unknown as never,
        status: "completed",
        final_score: avgScore,
        weak_topics: weak as unknown as never,
        strong_topics: strong as unknown as never,
        avg_wpm: avgWpm,
        filler_count: totalFiller,
        overall_feedback: overall,
        finished_at: new Date().toISOString(),
      })
      .eq("id", data.sessionId);

    return {
      done: true as const,
      grade: {
        score: grade.score, feedback: grade.feedback,
        correct_points: grade.correct_points, missed_points: grade.missed_points,
        evidence: grade.evidence, rubric: grade.rubric,
        wpm: speech.wpm, filler_count: speech.filler_count,
      },
      report: {
        sessionId: data.sessionId,
        kitTitle: kit.title ?? "Study Kit",
        finalScore: avgScore,
        avgWpm,
        fillerCount: totalFiller,
        weakTopics: weak,
        strongTopics: strong,
        overallFeedback: overall,
        turns,
      },
    };
  });

export const getVivaSession = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { sessionId: string }) => z.object({ sessionId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: session } = await supabaseAdmin
      .from("viva_sessions")
      .select("*, study_kits(title)")
      .eq("id", data.sessionId)
      .maybeSingle();
    if (!session || session.user_id !== context.userId) throw new Error("Session not found");
    return session;
  });
