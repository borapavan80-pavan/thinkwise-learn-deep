DROP FUNCTION IF EXISTS public.consume_ai_quota(TEXT, INTEGER, INTEGER);

CREATE OR REPLACE FUNCTION public.consume_ai_quota(
  _user_id UUID,
  _kind TEXT,
  _daily_limit INTEGER,
  _min_interval_ms INTEGER
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  _today DATE := (now() AT TIME ZONE 'utc')::date;
  _row public.ai_usage%ROWTYPE;
  _gap INTERVAL := make_interval(secs => GREATEST(_min_interval_ms, 0) / 1000.0);
BEGIN
  IF _user_id IS NULL THEN
    RETURN jsonb_build_object('allowed', false, 'reason', 'unauthenticated');
  END IF;

  INSERT INTO public.ai_usage (user_id, usage_date, kind, count, last_request_at)
  VALUES (_user_id, _today, _kind, 0, now() - INTERVAL '1 day')
  ON CONFLICT (user_id, usage_date, kind) DO NOTHING;

  SELECT * INTO _row FROM public.ai_usage
   WHERE user_id = _user_id AND usage_date = _today AND kind = _kind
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
   WHERE user_id = _user_id AND usage_date = _today AND kind = _kind;

  RETURN jsonb_build_object('allowed', true, 'used', _row.count + 1,
    'limit', _daily_limit, 'remaining', _daily_limit - _row.count - 1);
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_quota(UUID, TEXT, INTEGER, INTEGER) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.consume_ai_quota(UUID, TEXT, INTEGER, INTEGER) FROM anon;
REVOKE ALL ON FUNCTION public.consume_ai_quota(UUID, TEXT, INTEGER, INTEGER) FROM authenticated;
GRANT EXECUTE ON FUNCTION public.consume_ai_quota(UUID, TEXT, INTEGER, INTEGER) TO service_role;