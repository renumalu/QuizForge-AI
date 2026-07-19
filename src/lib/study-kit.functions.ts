import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createClient } from "@supabase/supabase-js";
import { generateText, Output, NoObjectGeneratedError } from "ai";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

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

const KitSchema = z.object({
  title: z.string(),
  summary_md: z.string(),
  flashcards: z.array(z.object({ front: z.string(), back: z.string() })),
  quiz: z.array(
    z.object({
      type: z.enum(["mcq", "multi", "nat"]),
      prompt: z.string(),
      options: z.array(z.string()).nullable(),
      correct_index: z.number().int().nullable(),
      correct_indices: z.array(z.number().int()).nullable(),
      correct_value: z.number().nullable(),
      explanation: z.string(),
    }),
  ),
});

export const checkYoutubeCaptions = createServerFn({ method: "POST" })
  .inputValidator((d: { url: string }) => z.object({ url: z.string().min(3).max(300) }).parse(d))
  .handler(async ({ data }) => {
    const { resolveTranscriptForInput, TranscriptError } = await import("./youtube.server");
    try {
      const resolved = await resolveTranscriptForInput(data.url, 1);
      const length = resolved.parts.reduce((sum, p) => sum + p.text.length, 0);
      return {
        ok: true as const,
        videoId: resolved.videoId,
        length,
        note: resolved.note ?? null,
      };
    } catch (e) {
      const err = e instanceof TranscriptError ? e : null;
      return {
        ok: false as const,
        videoId: null,
        code: err?.code ?? "unknown",
        message: err?.message ?? "Couldn't load captions.",
      };
    }
  });

export const generateKitFromYouTube = createServerFn({ method: "POST" })
  .inputValidator((d: { url: string }) => z.object({ url: z.string().min(3).max(300) }).parse(d))
  .handler(async ({ data }) => {
    const { extractVideoId, resolveTranscriptForInput, chunkTranscript, TranscriptError } = await import("./youtube.server");
    const { assertRateLimit, rateKeyFor } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let videoId = extractVideoId(data.url);

    // Identify user (if signed in) for rate-limit + kit-cache reuse.
    const req = getRequest();
    let userId: string | null = null;
    try {
      const auth = req?.headers.get("authorization");
      if (auth?.startsWith("Bearer ")) {
        const token = auth.slice(7);
        if (token.split(".").length === 3) {
          const { data: claim } = await supabaseAdmin.auth.getClaims(token);
          userId = claim?.claims?.sub ?? null;
        }
      }
    } catch { /* guest */ }

    // Rate limit — YouTube generation is expensive (transcript + LLM).
    assertRateLimit({ key: rateKeyFor("generateKit", userId, req), capacity: 5, refillPerMin: 4 });

    // Cache: if this user already generated a kit for this video, reuse it
    // instead of re-fetching transcript and re-running the LLM.
    if (userId && videoId) {
      const { data: existing } = await supabaseAdmin
        .from("study_kits")
        .select("id, title")
        .eq("user_id", userId)
        .eq("video_id", videoId)
        .maybeSingle();
      if (existing) {
        const { data: existingQuiz } = await supabaseAdmin
          .from("quizzes")
          .select("id")
          .eq("source_kit_id", existing.id)
          .maybeSingle();
        return { kitId: existing.id, quizId: existingQuiz?.id ?? null, videoId, title: existing.title, cached: true };
      }
    }

    let parts: Awaited<ReturnType<typeof resolveTranscriptForInput>>["parts"];
    try {
      const resolved = await resolveTranscriptForInput(data.url, 2);
      videoId = resolved.videoId;
      parts = resolved.parts;
    } catch (e) {
      if (e instanceof TranscriptError) throw new Error(e.message);
      throw new Error("Couldn't load captions for this video. Please try another one.");
    }

    if (userId) {
      const { data: existing } = await supabaseAdmin
        .from("study_kits")
        .select("id, title")
        .eq("user_id", userId)
        .eq("video_id", videoId)
        .maybeSingle();
      if (existing) {
        const { data: existingQuiz } = await supabaseAdmin
          .from("quizzes")
          .select("id")
          .eq("source_kit_id", existing.id)
          .maybeSingle();
        return { kitId: existing.id, quizId: existingQuiz?.id ?? null, videoId, title: existing.title, cached: true };
      }
    }
    const chunks = chunkTranscript(parts, 700);
    const transcript = chunks.map((c) => c.text).join(" ");
    const trimmed = transcript.length > 18000 ? transcript.slice(0, 18000) : transcript;

    const { createLovableAiGateway } = await import("./ai-gateway.server");
    const gateway = createLovableAiGateway();
    const model = gateway("openai/gpt-5.5");

    let parsed: z.infer<typeof KitSchema>;
    try {
      const result = await generateText({
        model,
        output: Output.object({ schema: KitSchema }),
        system:
          "You are a study assistant for college students. Produce concise, high-signal study material based ONLY on the transcript given. Do not invent facts. Markdown with headings and bullets. Use plain-text math (no LaTeX).",
        prompt: `From the transcript below, create:\n1) A clear title.\n2) A structured markdown summary (key concepts, definitions, formulas, examples, common pitfalls).\n3) 12 flashcards (short Q on front, short A on back).\n4) 8 quiz questions mixing 'mcq' (4 options, one correct index), 'multi' (4 options, 2+ correct indices), and 'nat' (numeric answer). Provide 'explanation' for each. For unused fields set them to null.\n\nTRANSCRIPT:\n${trimmed}`,
      });
      parsed = result.output;
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) {
        throw new Error("The AI couldn't structure a response for this video. Try another one.");
      }
      throw e;
    }

    // userId already resolved above (used for rate-limit + cache).

    const { data: kit, error: kErr } = await supabaseAdmin
      .from("study_kits")
      .insert({
        user_id: userId,
        source_type: "youtube",
        source_url: `https://youtu.be/${videoId}`,
        video_id: videoId,
        title: parsed.title,
        summary_md: parsed.summary_md,
        is_public: userId === null,
      })
      .select("id")
      .single();
    if (kErr || !kit) throw new Error(kErr?.message ?? "Failed to save study kit");

    // Persist timestamped transcript chunks for grounded Q&A + citations.
    const savedChunks = chunks.slice(0, 300);
    if (savedChunks.length) {
      await supabaseAdmin.from("kit_chunks").insert(
        savedChunks.map((c) => ({
          kit_id: kit.id,
          position: c.position,
          start_sec: c.start_sec,
          end_sec: c.end_sec,
          text: c.text,
        })),
      );
      // Embed chunks for semantic (vector) search. Fail soft — Q&A falls back
      // to keyword scoring if the embedding backend is unavailable.
      try {
        const { embedTexts } = await import("./embeddings.server");
        const vectors = await embedTexts(savedChunks.map((c) => c.text));
        await Promise.all(
          savedChunks.map((c, i) =>
            supabaseAdmin
              .from("kit_chunks")
              .update({ embedding: vectors[i] as unknown as string })
              .eq("kit_id", kit.id)
              .eq("position", c.position),
          ),
        );
      } catch (e) {
        console.error("embedding backfill skipped", e);
      }
    }

    if (parsed.flashcards.length) {
      await supabaseAdmin.from("flashcards").insert(
        parsed.flashcards.slice(0, 30).map((c, i) => ({
          kit_id: kit.id,
          front: c.front,
          back: c.back,
          position: i + 1,
        })),
      );
    }

    // Build quiz
    const { data: quizRow, error: qErr } = await supabaseAdmin
      .from("quizzes")
      .insert({
        title: `Quiz: ${parsed.title}`,
        description: "Auto-generated from a YouTube video.",
        subject: "Video Notes",
        difficulty: "medium",
        is_public: userId === null,
        source_kit_id: kit.id,
        created_by: userId,
      })
      .select("id")
      .single();
    let quizId: string | null = null;
    if (!qErr && quizRow) {
      quizId = quizRow.id;
      const rows = parsed.quiz.map((q, i) => {
        let correct: Record<string, unknown> = {};
        if (q.type === "mcq") correct = { index: q.correct_index ?? 0 };
        else if (q.type === "multi") correct = { indices: q.correct_indices ?? [] };
        else correct = { value: q.correct_value ?? 0 };
        return {
          quiz_id: quizRow.id,
          position: i + 1,
          type: q.type,
          prompt: q.prompt,
          options: q.options ?? null,
          correct: correct as never,
          tolerance: q.type === "nat" ? 0.01 : null,
          marks: 1,
          explanation: q.explanation,
        };
      });
      if (rows.length) await supabaseAdmin.from("questions").insert(rows);
    }

    return { kitId: kit.id, quizId, videoId, title: parsed.title };
  });

// ---------- Stepped/streaming pipeline ----------
// Split generation into 4 stages so the UI can show progress and reveal
// partial results (summary → flashcards → quiz) as each finishes.

async function resolveUserId(): Promise<string | null> {
  const { getRequest } = await import("@tanstack/react-start/server");
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  try {
    const req = getRequest();
    const auth = req?.headers.get("authorization");
    if (auth?.startsWith("Bearer ")) {
      const token = auth.slice(7);
      if (token.split(".").length === 3) {
        const { data: claim } = await supabaseAdmin.auth.getClaims(token);
        return claim?.claims?.sub ?? null;
      }
    }
  } catch { /* guest */ }
  return null;
}

async function assertKitOwner(kitId: string, userId: string | null) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: kit } = await supabaseAdmin
    .from("study_kits")
    .select("id, user_id, is_public, video_id, title, summary_md")
    .eq("id", kitId)
    .maybeSingle();
  if (!kit) throw new Error("Study kit not found");
  if (kit.user_id !== null && kit.user_id !== userId) throw new Error("Not authorized for this kit");
  return kit;
}

/** Step 1 — fetch captions, create kit shell, persist chunks + embeddings. */
export const prepareKitTranscript = createServerFn({ method: "POST" })
  .inputValidator((d: { url: string }) => z.object({ url: z.string().min(3).max(300) }).parse(d))
  .handler(async ({ data }) => {
    const { extractVideoId, resolveTranscriptForInput, chunkTranscript, TranscriptError } = await import("./youtube.server");
    const { assertRateLimit, rateKeyFor } = await import("./rate-limit.server");
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    let videoId = extractVideoId(data.url);

    const req = getRequest();
    const userId = await resolveUserId();
    assertRateLimit({ key: rateKeyFor("generateKit", userId, req), capacity: 5, refillPerMin: 4 });

    // Reuse if this user already has a kit for this video.
    if (userId && videoId) {
      const { data: existing } = await supabaseAdmin
        .from("study_kits")
        .select("id, title, summary_md")
        .eq("user_id", userId)
        .eq("video_id", videoId)
        .maybeSingle();
      if (existing && existing.summary_md) {
        const { data: quiz } = await supabaseAdmin
          .from("quizzes").select("id").eq("source_kit_id", existing.id).maybeSingle();
        const { data: cards } = await supabaseAdmin
          .from("flashcards").select("id").eq("kit_id", existing.id);
        return {
          kitId: existing.id, videoId, cached: true,
          title: existing.title, summaryReady: true,
          cardsReady: (cards?.length ?? 0) > 0,
          quizId: quiz?.id ?? null,
        };
      }
    }

    let parts: Awaited<ReturnType<typeof resolveTranscriptForInput>>["parts"];
    try {
      const resolved = await resolveTranscriptForInput(data.url, 2);
      videoId = resolved.videoId;
      parts = resolved.parts;
    } catch (e) {
      if (e instanceof TranscriptError) throw new Error(e.message);
      throw new Error("Couldn't load captions for this video. Please try another one.");
    }

    if (userId) {
      const { data: existing } = await supabaseAdmin
        .from("study_kits")
        .select("id, title, summary_md")
        .eq("user_id", userId)
        .eq("video_id", videoId)
        .maybeSingle();
      if (existing && existing.summary_md) {
        const { data: quiz } = await supabaseAdmin
          .from("quizzes").select("id").eq("source_kit_id", existing.id).maybeSingle();
        const { data: cards } = await supabaseAdmin
          .from("flashcards").select("id").eq("kit_id", existing.id);
        return {
          kitId: existing.id, videoId, cached: true,
          title: existing.title, summaryReady: true,
          cardsReady: (cards?.length ?? 0) > 0,
          quizId: quiz?.id ?? null,
        };
      }
    }
    const chunks = chunkTranscript(parts, 700);

    const { data: kit, error: kErr } = await supabaseAdmin
      .from("study_kits")
      .insert({
        user_id: userId,
        source_type: "youtube",
        source_url: `https://youtu.be/${videoId}`,
        video_id: videoId,
        title: "Generating…",
        summary_md: "",
        is_public: userId === null,
      })
      .select("id").single();
    if (kErr || !kit) throw new Error(kErr?.message ?? "Failed to save study kit");

    const savedChunks = chunks.slice(0, 300);
    if (savedChunks.length) {
      await supabaseAdmin.from("kit_chunks").insert(
        savedChunks.map((c) => ({
          kit_id: kit.id, position: c.position,
          start_sec: c.start_sec, end_sec: c.end_sec, text: c.text,
        })),
      );
      try {
        const { embedTexts } = await import("./embeddings.server");
        const vectors = await embedTexts(savedChunks.map((c) => c.text));
        await Promise.all(savedChunks.map((c, i) =>
          supabaseAdmin.from("kit_chunks")
            .update({ embedding: vectors[i] as unknown as string })
            .eq("kit_id", kit.id).eq("position", c.position),
        ));
      } catch (e) { console.error("embedding backfill skipped", e); }
    }

    return {
      kitId: kit.id, videoId, cached: false,
      title: null as string | null, summaryReady: false,
      cardsReady: false, quizId: null as string | null,
    };
  });

async function loadKitTranscript(kitId: string): Promise<string> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data: chunks } = await supabaseAdmin
    .from("kit_chunks").select("text").eq("kit_id", kitId).order("position");
  const t = (chunks ?? []).map((c) => c.text).join(" ").replace(/\s+/g, " ").trim();
  if (!t) throw new Error("No transcript stored for this kit. Restart from the YouTube link.");
  return t.length > 18000 ? t.slice(0, 18000) : t;
}

const SummarySchema = z.object({ title: z.string(), summary_md: z.string() });

/** Step 2 — generate title + summary markdown. */
export const generateKitSummary = createServerFn({ method: "POST" })
  .inputValidator((d: { kitId: string }) => z.object({ kitId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const userId = await resolveUserId();
    const kit = await assertKitOwner(data.kitId, userId);
    if (kit.summary_md && kit.title && kit.title !== "Generating…") {
      return { title: kit.title, summary_md: kit.summary_md, cached: true };
    }
    const transcript = await loadKitTranscript(data.kitId);
    const { createLovableAiGateway } = await import("./ai-gateway.server");
    const model = createLovableAiGateway()("openai/gpt-5.5");
    try {
      const result = await generateText({
        model, output: Output.object({ schema: SummarySchema }),
        system: "You are a study assistant for college students. Produce concise, high-signal notes based ONLY on the transcript. Markdown with headings and bullets. Plain-text math (no LaTeX).",
        prompt: `From the transcript below, produce:\n1) A clear title.\n2) A structured markdown summary (key concepts, definitions, formulas, examples, common pitfalls).\n\nTRANSCRIPT:\n${transcript}`,
      });
      const parsed = result.output;
      await supabaseAdmin.from("study_kits")
        .update({ title: parsed.title, summary_md: parsed.summary_md })
        .eq("id", data.kitId);
      return { title: parsed.title, summary_md: parsed.summary_md, cached: false };
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) throw new Error("The AI couldn't summarize this video. Try again.");
      throw e;
    }
  });

const FlashcardsSchema = z.object({
  flashcards: z.array(z.object({ front: z.string(), back: z.string() })).min(1),
});

/** Step 3 — generate flashcards. */
export const generateKitFlashcards = createServerFn({ method: "POST" })
  .inputValidator((d: { kitId: string }) => z.object({ kitId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const userId = await resolveUserId();
    await assertKitOwner(data.kitId, userId);
    const { data: existing } = await supabaseAdmin
      .from("flashcards").select("id, front, back, position").eq("kit_id", data.kitId).order("position");
    if (existing && existing.length) return { cards: existing, cached: true };

    const transcript = await loadKitTranscript(data.kitId);
    const { createLovableAiGateway } = await import("./ai-gateway.server");
    const model = createLovableAiGateway()("openai/gpt-5.5");
    try {
      const result = await generateText({
        model, output: Output.object({ schema: FlashcardsSchema }),
        system: "Create high-quality flashcards using ONLY the transcript. Short question on front, short precise answer on back. Do not invent facts.",
        prompt: `Produce 12 flashcards from this transcript.\n\nTRANSCRIPT:\n${transcript}`,
      });
      const cards = result.output.flashcards.slice(0, 30);
      const rows = cards.map((c, i) => ({ kit_id: data.kitId, front: c.front, back: c.back, position: i + 1 }));
      const { data: inserted } = await supabaseAdmin.from("flashcards").insert(rows).select("id, front, back, position");
      return { cards: inserted ?? [], cached: false };
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) throw new Error("The AI couldn't build flashcards. Try again.");
      throw e;
    }
  });

const QuizSchema = z.object({
  quiz: z.array(z.object({
    type: z.enum(["mcq", "multi", "nat"]),
    prompt: z.string(),
    options: z.array(z.string()).nullable(),
    correct_index: z.number().int().nullable(),
    correct_indices: z.array(z.number().int()).nullable(),
    correct_value: z.number().nullable(),
    explanation: z.string(),
  })).min(1),
});

/** Step 4 — generate quiz. */
export const generateKitQuiz = createServerFn({ method: "POST" })
  .inputValidator((d: { kitId: string }) => z.object({ kitId: z.string().uuid() }).parse(d))
  .handler(async ({ data }) => {
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const userId = await resolveUserId();
    const kit = await assertKitOwner(data.kitId, userId);
    const { data: existingQuiz } = await supabaseAdmin
      .from("quizzes").select("id").eq("source_kit_id", data.kitId).maybeSingle();
    if (existingQuiz) return { quizId: existingQuiz.id, count: 0, cached: true };

    const transcript = await loadKitTranscript(data.kitId);
    const { createLovableAiGateway } = await import("./ai-gateway.server");
    const model = createLovableAiGateway()("openai/gpt-5.5");
    let parsed: z.infer<typeof QuizSchema>;
    try {
      const result = await generateText({
        model, output: Output.object({ schema: QuizSchema }),
        system: "Build a practice quiz using ONLY the transcript. Mix MCQ (4 options, one correct index), multi (4 options, 2+ correct indices), and NAT (numeric). Provide explanation for each. Set unused fields to null.",
        prompt: `Produce 8 quiz questions from this transcript.\n\nTRANSCRIPT:\n${transcript}`,
      });
      parsed = result.output;
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) throw new Error("The AI couldn't build quiz questions. Try again.");
      throw e;
    }

    const { data: quizRow, error: qErr } = await supabaseAdmin
      .from("quizzes").insert({
        title: `Quiz: ${kit.title}`, description: "Auto-generated from a YouTube video.",
        subject: "Video Notes", difficulty: "medium",
        is_public: userId === null, source_kit_id: data.kitId, created_by: userId,
      }).select("id").single();
    if (qErr || !quizRow) throw new Error(qErr?.message ?? "Failed to save quiz");

    const rows = parsed.quiz.map((q, i) => {
      let correct: Record<string, unknown> = {};
      if (q.type === "mcq") correct = { index: q.correct_index ?? 0 };
      else if (q.type === "multi") correct = { indices: q.correct_indices ?? [] };
      else correct = { value: q.correct_value ?? 0 };
      return {
        quiz_id: quizRow.id, position: i + 1, type: q.type, prompt: q.prompt,
        options: q.options ?? null, correct: correct as never,
        tolerance: q.type === "nat" ? 0.01 : null, marks: 1, explanation: q.explanation,
      };
    });
    if (rows.length) await supabaseAdmin.from("questions").insert(rows);
    return { quizId: quizRow.id, count: rows.length, cached: false };
  });

export const getStudyKit = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { kitId: string }) => z.object({ kitId: z.string().uuid() }).parse(d))
  .handler(async ({ data, context }) => {
    const { data: kit, error } = await context.supabase
      .from("study_kits")
      .select("id, user_id, title, summary_md, source_url, video_id, is_public, created_at")
      .eq("id", data.kitId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!kit) return null;

    const { data: cards, error: cardsError } = await context.supabase
      .from("flashcards")
      .select("id, front, back, position")
      .eq("kit_id", data.kitId)
      .order("position");
    if (cardsError) throw new Error(cardsError.message);

    const { data: quiz, error: quizError } = await context.supabase
      .from("quizzes")
      .select("id, title")
      .eq("source_kit_id", data.kitId)
      .maybeSingle();
    if (quizError) throw new Error(quizError.message);

    return { kit, cards: cards ?? [], quizId: quiz?.id ?? null };
  });

export const listMyKits = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { data, error } = await context.supabase
      .from("study_kits")
      .select("id, title, source_url, video_id, is_public, created_at")
      .eq("user_id", context.userId)
      .order("created_at", { ascending: false });
    if (error) throw new Error(error.message);
    return data ?? [];
  });

const AnswerSchema = z.object({
  answer: z.string(),
  citations: z.array(z.number().int()).nullable(),
  confident: z.boolean(),
});

export const askKitQuestion = createServerFn({ method: "POST" })
  .inputValidator((d: { kitId: string; question: string }) =>
    z.object({ kitId: z.string().uuid(), question: z.string().min(2).max(500) }).parse(d),
  )
  .handler(async ({ data }) => {
    const { getRequest } = await import("@tanstack/react-start/server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // Authorize kit access (public or owner)
    let userId: string | null = null;
    try {
      const req = getRequest();
      const auth = req?.headers.get("authorization");
      if (auth?.startsWith("Bearer ")) {
        const token = auth.slice(7);
        if (token.split(".").length === 3) {
          const { data: claim } = await supabaseAdmin.auth.getClaims(token);
          userId = claim?.claims?.sub ?? null;
        }
      }
    } catch {
      // guest
    }

    const { data: kit } = await supabaseAdmin
      .from("study_kits")
      .select("id, user_id, is_public, video_id, title")
      .eq("id", data.kitId)
      .maybeSingle();
    if (!kit) throw new Error("Study kit not found");
    if (!kit.is_public && kit.user_id !== userId) throw new Error("This kit is private");

    // Rate limit Q&A per caller — RAG + LLM each cost credits.
    const { assertRateLimit, rateKeyFor } = await import("./rate-limit.server");
    const req2 = getRequest();
    assertRateLimit({ key: rateKeyFor("askKit", userId, req2), capacity: 20, refillPerMin: 15 });

    // Retrieval: prefer semantic vector search over the transcript chunks;
    // fall back to keyword scoring if embeddings aren't available.
    let top: { position: number; start_sec: number; end_sec: number; text: string }[] = [];
    try {
      const { embedQuery } = await import("./embeddings.server");
      const vec = await embedQuery(data.question);
      const { data: matches } = await supabaseAdmin.rpc("match_kit_chunks", {
        p_kit_id: data.kitId,
        query_embedding: vec as unknown as string,
        match_count: 6,
      });
      if (matches?.length) {
        top = matches.map((m) => ({
          position: m.chunk_position, start_sec: m.start_sec, end_sec: m.end_sec, text: m.chunk_text,
        }));
      }
    } catch (e) {
      console.error("vector search failed, falling back to keyword", e);
    }

    if (!top.length) {
      const { data: chunks } = await supabaseAdmin
        .from("kit_chunks")
        .select("position, start_sec, end_sec, text")
        .eq("kit_id", data.kitId)
        .order("position");
      const all = chunks ?? [];
      if (!all.length) {
        return {
          answer: "This kit has no stored transcript yet. Regenerate it from the YouTube URL to enable Q&A.",
          citations: [] as { position: number; start_sec: number; end_sec: number; text: string }[],
          videoId: kit.video_id as string | null,
        };
      }
      const q = data.question.toLowerCase();
      const terms = Array.from(new Set(q.split(/[^a-z0-9]+/i).filter((t) => t.length > 2)));
      const scored = all.map((c) => {
        const t = c.text.toLowerCase();
        let score = 0;
        for (const term of terms) {
          const m = t.split(term).length - 1;
          score += m * (term.length > 5 ? 2 : 1);
        }
        return { ...c, score };
      });
      scored.sort((a, b) => b.score - a.score);
      top = (scored.filter((s) => s.score > 0).length ? scored : all.slice()).slice(0, 6);
    }
    // Keep them in transcript order for readability
    top.sort((a, b) => a.position - b.position);

    const context = top
      .map((c) => `[${c.position} @${fmtTime(c.start_sec)}] ${c.text}`)
      .join("\n\n");

    const { createLovableAiGateway } = await import("./ai-gateway.server");
    const gateway = createLovableAiGateway();
    const model = gateway("openai/gpt-5.5");

    let parsed: z.infer<typeof AnswerSchema>;
    try {
      const result = await generateText({
        model,
        output: Output.object({ schema: AnswerSchema }),
        system:
          "You answer college students' questions using ONLY the numbered transcript excerpts provided. If the transcript does not contain the answer, say so and set confident=false. Cite the transcript segment numbers you used in 'citations' (array of the [N] numbers). Keep answers concise and clear.",
        prompt: `QUESTION: ${data.question}\n\nTRANSCRIPT EXCERPTS (each starts with [N @time]):\n${context}`,
      });
      parsed = result.output;
    } catch (e) {
      if (NoObjectGeneratedError.isInstance(e)) {
        throw new Error("The AI couldn't answer that. Try rephrasing your question.");
      }
      throw e;
    }

    const citeSet = new Set((parsed.citations ?? []).filter((n) => Number.isFinite(n)));
    const citations = top
      .filter((c) => citeSet.has(c.position))
      .map((c) => ({ position: c.position, start_sec: c.start_sec, end_sec: c.end_sec, text: c.text }));

    return {
      answer: parsed.answer,
      confident: parsed.confident,
      citations,
      videoId: kit.video_id as string | null,
    };
  });

function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r.toString().padStart(2, "0")}`;
}
