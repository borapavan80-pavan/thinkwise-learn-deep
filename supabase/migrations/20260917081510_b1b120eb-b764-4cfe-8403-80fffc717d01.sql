-- CRITICAL 3: idempotent user message inserts
ALTER TABLE public.messages ADD COLUMN IF NOT EXISTS client_message_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS messages_topic_client_message_id_uidx
  ON public.messages (topic_id, client_message_id)
  WHERE client_message_id IS NOT NULL;

-- CRITICAL 1: server-side AI usage accounting
CREATE TABLE IF NOT EXISTS public.ai_usage (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  usage_date DATE NOT NULL DEFAULT ((now() AT TIME ZONE 'utc')::date),
  kind TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  last_request_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, usage_date, kind)
);

GRANT SELECT ON public.ai_usage TO authenticated;
GRANT ALL ON public.ai_usage TO service_role;

ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view their own AI usage" ON public.ai_usage;
CREATE POLICY "Users can view their own AI usage"
  ON public.ai_usage FOR SELECT TO authenticated
  USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.consume_ai_quota(
  _kind TEXT,
  _daily_limit INTEGER,
  _min_interval_ms INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  _uid UUID := auth.uid();
  _today DATE := (now() AT TIME ZONE 'utc')::date;
  _row public.ai_usage%ROWTYPE;
  _gap INTERVAL := make_interval(secs => GREATEST(_min_interval_ms, 0) / 1000.0);
BEGIN
  IF _uid IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'unauthenticated');
  END IF;

  INSERT INTO public.ai_usage (user_id, usage_date, kind, count, last_request_at)
  VALUES (_uid, _today, _kind, 0, now() - INTERVAL '1 day')
  ON CONFLICT (user_id, usage_date, kind) DO NOTHING;

  SELECT * INTO _row FROM public.ai_usage
   WHERE user_id = _uid AND usage_date = _today AND kind = _kind
   FOR UPDATE;

  IF _row.count >= _daily_limit THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'daily_limit',
      'limit', _daily_limit, 'used', _row.count);
  END IF;

  IF now() - _row.last_request_at < _gap THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'throttled',
      'retry_after', GREATEST(1, CEIL(EXTRACT(EPOCH FROM (_row.last_request_at + _gap - now())))));
  END IF;

  UPDATE public.ai_usage
     SET count = count + 1, last_request_at = now()
   WHERE user_id = _uid AND usage_date = _today AND kind = _kind;

  RETURN jsonb_build_object('allowed', true, 'used', _row.count + 1,
    'limit', _daily_limit, 'remaining', _daily_limit - _row.count - 1);
END;
$$;

GRANT EXECUTE ON FUNCTION public.consume_ai_quota(TEXT, INTEGER, INTEGER) TO authenticated;