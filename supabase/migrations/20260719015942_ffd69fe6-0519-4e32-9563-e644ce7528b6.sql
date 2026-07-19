
-- Enhance flashcard_reviews for SM-2 spaced repetition
ALTER TABLE public.flashcard_reviews
  ADD COLUMN IF NOT EXISTS interval_days integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS repetitions integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS ease_factor numeric NOT NULL DEFAULT 2.5,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

-- Ensure one review row per (user, card) for upsert
CREATE UNIQUE INDEX IF NOT EXISTS flashcard_reviews_user_card_uidx
  ON public.flashcard_reviews(user_id, card_id);

CREATE INDEX IF NOT EXISTS flashcard_reviews_user_due_idx
  ON public.flashcard_reviews(user_id, due_at);
