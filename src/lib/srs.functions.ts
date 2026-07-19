import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { scheduleReview } from "./srs.core";

// SM-2-lite scheduler lives in ./srs.core so it can be unit-tested without I/O.
const schedule = (
  prev: { repetitions: number; interval_days: number; ease_factor: number } | null,
  quality: 0 | 3 | 4 | 5,
) => scheduleReview(prev, quality);

/**
 * Return up to `limit` flashcards that are due to review across the user's kits.
 * New (never-reviewed) cards are treated as due.
 */
export const listDueFlashcards = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { limit?: number; kitId?: string | null } | undefined) =>
    z
      .object({ limit: z.number().int().min(1).max(50).optional(), kitId: z.string().uuid().nullable().optional() })
      .parse(d ?? {}),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;
    const limit = data.limit ?? 20;

    // Pull user's kit ids (or a single kit)
    const kitsQ = supabase.from("study_kits").select("id, title").eq("user_id", userId);
    if (data.kitId) kitsQ.eq("id", data.kitId);
    const { data: kits } = await kitsQ;
    const kitIds = (kits ?? []).map((k) => k.id);
    if (!kitIds.length) return { cards: [], total: 0 };

    const { data: cards } = await supabase
      .from("flashcards")
      .select("id, kit_id, front, back, position")
      .in("kit_id", kitIds)
      .order("position");
    if (!cards?.length) return { cards: [], total: 0 };

    const { data: reviews } = await supabase
      .from("flashcard_reviews")
      .select("card_id, due_at, repetitions, interval_days, ease_factor")
      .eq("user_id", userId)
      .in("card_id", cards.map((c) => c.id));
    const byCard = new Map((reviews ?? []).map((r) => [r.card_id, r]));

    const now = Date.now();
    const enriched = cards.map((c) => {
      const r = byCard.get(c.id);
      const due = r?.due_at ? new Date(r.due_at).getTime() : 0;
      const isNew = !r;
      return {
        ...c,
        kit_title: kits?.find((k) => k.id === c.kit_id)?.title ?? "",
        due_at: r?.due_at ?? null,
        isNew,
        isDue: isNew || due <= now,
      };
    });

    const due = enriched.filter((c) => c.isDue).sort((a, b) => (a.due_at ?? "").localeCompare(b.due_at ?? ""));
    return { cards: due.slice(0, limit), total: due.length };
  });

export const submitFlashcardReview = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { cardId: string; quality: 0 | 3 | 4 | 5 }) =>
    z
      .object({ cardId: z.string().uuid(), quality: z.union([z.literal(0), z.literal(3), z.literal(4), z.literal(5)]) })
      .parse(d),
  )
  .handler(async ({ data, context }) => {
    const { supabase, userId } = context;

    // Verify the card belongs to a kit this user owns
    const { data: card } = await supabase
      .from("flashcards")
      .select("id, kit_id")
      .eq("id", data.cardId)
      .maybeSingle();
    if (!card) throw new Error("Card not found");
    const { data: kit } = await supabase
      .from("study_kits")
      .select("id")
      .eq("id", card.kit_id)
      .eq("user_id", userId)
      .maybeSingle();
    if (!kit) throw new Error("Card not found");

    const { data: prev } = await supabase
      .from("flashcard_reviews")
      .select("repetitions, interval_days, ease_factor")
      .eq("user_id", userId)
      .eq("card_id", data.cardId)
      .maybeSingle();

    const next = schedule(prev ?? null, data.quality);
    const nowIso = new Date().toISOString();

    const { error } = await supabase
      .from("flashcard_reviews")
      .upsert(
        {
          user_id: userId,
          card_id: data.cardId,
          repetitions: next.repetitions,
          interval_days: next.interval_days,
          ease_factor: next.ease_factor,
          ease: Math.round(next.ease_factor * 100),
          due_at: next.due_at,
          last_reviewed_at: nowIso,
          updated_at: nowIso,
        },
        { onConflict: "user_id,card_id" },
      );
    if (error) throw new Error(error.message);
    return { nextDue: next.due_at, interval: next.interval_days };
  });
