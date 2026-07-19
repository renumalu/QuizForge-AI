CREATE EXTENSION IF NOT EXISTS vector;

ALTER TABLE public.kit_chunks
  ADD COLUMN IF NOT EXISTS embedding vector(1536);

CREATE INDEX IF NOT EXISTS kit_chunks_embedding_idx
  ON public.kit_chunks USING hnsw (embedding vector_cosine_ops);

CREATE OR REPLACE FUNCTION public.match_kit_chunks(
  p_kit_id uuid,
  query_embedding vector(1536),
  match_count int DEFAULT 6
)
RETURNS TABLE (
  chunk_position int,
  start_sec int,
  end_sec int,
  chunk_text text,
  similarity float
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT c.position AS chunk_position,
         c.start_sec,
         c.end_sec,
         c.text AS chunk_text,
         1 - (c.embedding <=> query_embedding) AS similarity
  FROM public.kit_chunks c
  WHERE c.kit_id = p_kit_id
    AND c.embedding IS NOT NULL
  ORDER BY c.embedding <=> query_embedding
  LIMIT match_count;
$$;

GRANT EXECUTE ON FUNCTION public.match_kit_chunks(uuid, vector, int) TO anon, authenticated, service_role;