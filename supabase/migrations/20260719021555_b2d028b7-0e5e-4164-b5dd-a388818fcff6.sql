
CREATE TABLE public.kit_chunks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  kit_id UUID NOT NULL REFERENCES public.study_kits(id) ON DELETE CASCADE,
  position INT NOT NULL,
  start_sec INT NOT NULL DEFAULT 0,
  end_sec INT NOT NULL DEFAULT 0,
  text TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX kit_chunks_kit_id_idx ON public.kit_chunks(kit_id, position);

GRANT SELECT ON public.kit_chunks TO anon;
GRANT SELECT ON public.kit_chunks TO authenticated;
GRANT ALL ON public.kit_chunks TO service_role;

ALTER TABLE public.kit_chunks ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Anyone can read chunks of public kits"
  ON public.kit_chunks FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.study_kits k WHERE k.id = kit_chunks.kit_id AND (k.is_public = true OR k.user_id = auth.uid())));
