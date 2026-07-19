
-- Enums
CREATE TYPE public.question_type AS ENUM ('mcq', 'multi', 'nat');
CREATE TYPE public.kit_source AS ENUM ('youtube', 'text');

-- Profiles
CREATE TABLE public.profiles (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE ON public.profiles TO authenticated;
GRANT ALL ON public.profiles TO service_role;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own profile read" ON public.profiles FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "own profile write" ON public.profiles FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own profile update" ON public.profiles FOR UPDATE USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (user_id, display_name)
  VALUES (NEW.id, COALESCE(NEW.raw_user_meta_data->>'name', split_part(NEW.email,'@',1)))
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;
CREATE TRIGGER on_auth_user_created
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;

CREATE TABLE public.study_kits (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  source_type public.kit_source NOT NULL,
  source_url TEXT,
  video_id TEXT,
  title TEXT NOT NULL,
  summary_md TEXT NOT NULL DEFAULT '',
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.study_kits TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.study_kits TO authenticated;
GRANT ALL ON public.study_kits TO service_role;
ALTER TABLE public.study_kits ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public kits read" ON public.study_kits FOR SELECT USING (is_public = true OR auth.uid() = user_id);
CREATE POLICY "own kit insert" ON public.study_kits FOR INSERT WITH CHECK (auth.uid() = user_id OR user_id IS NULL);
CREATE POLICY "own kit update" ON public.study_kits FOR UPDATE USING (auth.uid() = user_id);
CREATE POLICY "own kit delete" ON public.study_kits FOR DELETE USING (auth.uid() = user_id);

CREATE TABLE public.quizzes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title TEXT NOT NULL,
  description TEXT,
  subject TEXT,
  difficulty TEXT,
  is_public BOOLEAN NOT NULL DEFAULT true,
  source_kit_id UUID REFERENCES public.study_kits(id) ON DELETE SET NULL,
  created_by UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT ON public.quizzes TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quizzes TO authenticated;
GRANT ALL ON public.quizzes TO service_role;
ALTER TABLE public.quizzes ENABLE ROW LEVEL SECURITY;
CREATE POLICY "public quiz read" ON public.quizzes FOR SELECT USING (is_public = true OR auth.uid() = created_by);
CREATE POLICY "own quiz insert" ON public.quizzes FOR INSERT WITH CHECK (auth.uid() = created_by);
CREATE POLICY "own quiz update" ON public.quizzes FOR UPDATE USING (auth.uid() = created_by);
CREATE POLICY "own quiz delete" ON public.quizzes FOR DELETE USING (auth.uid() = created_by);

CREATE TABLE public.questions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  position INT NOT NULL DEFAULT 0,
  type public.question_type NOT NULL,
  prompt TEXT NOT NULL,
  options JSONB,
  correct JSONB NOT NULL,
  tolerance NUMERIC,
  marks INT NOT NULL DEFAULT 1,
  explanation TEXT
);
GRANT SELECT ON public.questions TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.questions TO authenticated;
GRANT ALL ON public.questions TO service_role;
ALTER TABLE public.questions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "question read via quiz" ON public.questions FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.quizzes q WHERE q.id = quiz_id AND (q.is_public = true OR q.created_by = auth.uid()))
);
CREATE POLICY "question write via quiz" ON public.questions FOR ALL USING (
  EXISTS (SELECT 1 FROM public.quizzes q WHERE q.id = quiz_id AND q.created_by = auth.uid())
) WITH CHECK (
  EXISTS (SELECT 1 FROM public.quizzes q WHERE q.id = quiz_id AND q.created_by = auth.uid())
);

CREATE TABLE public.attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  quiz_id UUID NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  score NUMERIC NOT NULL DEFAULT 0,
  total NUMERIC NOT NULL DEFAULT 0,
  answers JSONB NOT NULL DEFAULT '{}'::jsonb,
  breakdown JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.attempts TO authenticated;
GRANT ALL ON public.attempts TO service_role;
ALTER TABLE public.attempts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own attempt read" ON public.attempts FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY "own attempt insert" ON public.attempts FOR INSERT WITH CHECK (auth.uid() = user_id);
CREATE POLICY "own attempt delete" ON public.attempts FOR DELETE USING (auth.uid() = user_id);

CREATE TABLE public.flashcards (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  kit_id UUID NOT NULL REFERENCES public.study_kits(id) ON DELETE CASCADE,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  position INT NOT NULL DEFAULT 0
);
GRANT SELECT ON public.flashcards TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.flashcards TO authenticated;
GRANT ALL ON public.flashcards TO service_role;
ALTER TABLE public.flashcards ENABLE ROW LEVEL SECURITY;
CREATE POLICY "card read via kit" ON public.flashcards FOR SELECT USING (
  EXISTS (SELECT 1 FROM public.study_kits k WHERE k.id = kit_id AND (k.is_public = true OR k.user_id = auth.uid()))
);
CREATE POLICY "card write via kit" ON public.flashcards FOR ALL USING (
  EXISTS (SELECT 1 FROM public.study_kits k WHERE k.id = kit_id AND k.user_id = auth.uid())
) WITH CHECK (
  EXISTS (SELECT 1 FROM public.study_kits k WHERE k.id = kit_id AND k.user_id = auth.uid())
);

CREATE TABLE public.flashcard_reviews (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  card_id UUID NOT NULL REFERENCES public.flashcards(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ease INT NOT NULL DEFAULT 0,
  due_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_reviewed_at TIMESTAMPTZ,
  interval_days integer NOT NULL DEFAULT 0,
  repetitions integer NOT NULL DEFAULT 0,
  ease_factor numeric NOT NULL DEFAULT 2.5,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (card_id, user_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.flashcard_reviews TO authenticated;
GRANT ALL ON public.flashcard_reviews TO service_role;
ALTER TABLE public.flashcard_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own review" ON public.flashcard_reviews FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE UNIQUE INDEX IF NOT EXISTS flashcard_reviews_user_card_uidx ON public.flashcard_reviews(user_id, card_id);
CREATE INDEX IF NOT EXISTS flashcard_reviews_user_due_idx ON public.flashcard_reviews(user_id, due_at);

CREATE TABLE public.study_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  exam_date DATE,
  hours_per_day INT NOT NULL DEFAULT 2,
  subjects JSONB NOT NULL DEFAULT '[]'::jsonb,
  weak_topics JSONB NOT NULL DEFAULT '[]'::jsonb,
  plan_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.study_plans TO authenticated;
GRANT ALL ON public.study_plans TO service_role;
ALTER TABLE public.study_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own plan" ON public.study_plans FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

CREATE TABLE public.plan_tasks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id UUID NOT NULL REFERENCES public.study_plans(id) ON DELETE CASCADE,
  day_index INT NOT NULL,
  title TEXT NOT NULL,
  description TEXT,
  completed BOOLEAN NOT NULL DEFAULT false
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.plan_tasks TO authenticated;
GRANT ALL ON public.plan_tasks TO service_role;
ALTER TABLE public.plan_tasks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own plan tasks" ON public.plan_tasks FOR ALL USING (
  EXISTS (SELECT 1 FROM public.study_plans p WHERE p.id = plan_id AND p.user_id = auth.uid())
) WITH CHECK (
  EXISTS (SELECT 1 FROM public.study_plans p WHERE p.id = plan_id AND p.user_id = auth.uid())
);

CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE public.kit_chunks (
  id UUID NOT NULL DEFAULT gen_random_uuid() PRIMARY KEY,
  kit_id UUID NOT NULL REFERENCES public.study_kits(id) ON DELETE CASCADE,
  position INT NOT NULL,
  start_sec INT NOT NULL DEFAULT 0,
  end_sec INT NOT NULL DEFAULT 0,
  text TEXT NOT NULL,
  embedding vector(1536),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX kit_chunks_kit_id_idx ON public.kit_chunks(kit_id, position);
CREATE INDEX IF NOT EXISTS kit_chunks_embedding_idx ON public.kit_chunks USING hnsw (embedding vector_cosine_ops);
GRANT SELECT ON public.kit_chunks TO anon;
GRANT SELECT ON public.kit_chunks TO authenticated;
GRANT ALL ON public.kit_chunks TO service_role;
ALTER TABLE public.kit_chunks ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read chunks of public kits"
  ON public.kit_chunks FOR SELECT
  USING (EXISTS (SELECT 1 FROM public.study_kits k WHERE k.id = kit_chunks.kit_id AND (k.is_public = true OR k.user_id = auth.uid())));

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
GRANT EXECUTE ON FUNCTION public.match_kit_chunks(uuid, vector, int) TO service_role;
REVOKE EXECUTE ON FUNCTION public.match_kit_chunks(uuid, vector, int) FROM PUBLIC, anon, authenticated;

-- Seed demo quiz
DO $$
DECLARE
  q UUID;
BEGIN
  INSERT INTO public.quizzes (title, description, subject, difficulty, is_public)
  VALUES ('Data Structures Sampler', 'Warm-up mixed-format quiz on core DS concepts.', 'Computer Science', 'medium', true)
  RETURNING id INTO q;

  INSERT INTO public.questions (quiz_id, position, type, prompt, options, correct, marks, explanation) VALUES
  (q, 1, 'mcq', 'Which data structure uses LIFO order?', '["Queue","Stack","Heap","Graph"]'::jsonb, '{"index":1}'::jsonb, 1, 'A stack pushes and pops from the top — Last In, First Out.'),
  (q, 2, 'mcq', 'Average-case time complexity of hash table lookup?', '["O(1)","O(log n)","O(n)","O(n log n)"]'::jsonb, '{"index":0}'::jsonb, 1, 'Well-designed hash tables give O(1) average lookup; O(n) worst case with collisions.'),
  (q, 3, 'multi', 'Which of the following are self-balancing binary search trees? (select all)', '["AVL tree","Red-black tree","B-tree","Binary heap"]'::jsonb, '{"indices":[0,1]}'::jsonb, 2, 'AVL and red-black are self-balancing BSTs. B-tree is a multi-way tree; heap is not a BST.'),
  (q, 4, 'nat', 'How many edges does a tree with 10 nodes have?', NULL, '{"value":9}'::jsonb, 1, 'A tree with n nodes has exactly n-1 edges.'),
  (q, 5, 'mcq', 'The best-case time complexity of insertion sort is:', '["O(1)","O(n)","O(n log n)","O(n^2)"]'::jsonb, '{"index":1}'::jsonb, 1, 'For an already sorted array, insertion sort makes only n-1 comparisons.'),
  (q, 6, 'multi', 'Which traversals visit the root last?', '["Preorder","Inorder","Postorder","Level order"]'::jsonb, '{"indices":[2]}'::jsonb, 1, 'Only postorder visits the root at the end.');
END $$;
