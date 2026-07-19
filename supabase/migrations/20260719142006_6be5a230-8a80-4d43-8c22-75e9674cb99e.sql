
CREATE TABLE public.viva_sessions (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kit_id UUID NOT NULL REFERENCES public.study_kits(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active',
  turns JSONB NOT NULL DEFAULT '[]'::jsonb,
  final_score NUMERIC,
  weak_topics JSONB,
  strong_topics JSONB,
  avg_wpm NUMERIC,
  filler_count INTEGER,
  overall_feedback TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.viva_sessions TO authenticated;
GRANT ALL ON public.viva_sessions TO service_role;
ALTER TABLE public.viva_sessions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users manage own viva sessions" ON public.viva_sessions
  FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE INDEX viva_sessions_user_idx ON public.viva_sessions(user_id, created_at DESC);
