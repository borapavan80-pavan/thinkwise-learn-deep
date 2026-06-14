REVOKE ALL ON FUNCTION public.touch_topic_from_message() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.touch_topic_from_message() FROM anon;
REVOKE ALL ON FUNCTION public.touch_topic_from_message() FROM authenticated;
GRANT EXECUTE ON FUNCTION public.touch_topic_from_message() TO service_role;