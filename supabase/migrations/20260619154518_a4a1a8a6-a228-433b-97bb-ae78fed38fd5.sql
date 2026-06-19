CREATE TABLE public.quiz_attempts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  topic_id uuid REFERENCES public.topics(id) ON DELETE SET NULL,
  topic_title text NOT NULL DEFAULT 'Mixed review',
  score integer NOT NULL DEFAULT 0,
  total integer NOT NULL DEFAULT 0,
  questions jsonb NOT NULL,
  answers jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.quiz_attempts TO authenticated;
GRANT ALL ON public.quiz_attempts TO service_role;

ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Learners can view own quiz attempts" ON public.quiz_attempts
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Learners can create own quiz attempts" ON public.quiz_attempts
  FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Learners can delete own quiz attempts" ON public.quiz_attempts
  FOR DELETE TO authenticated USING (auth.uid() = user_id);

CREATE INDEX quiz_attempts_user_created_idx ON public.quiz_attempts(user_id, created_at DESC);