DROP INDEX IF EXISTS public.messages_topic_client_message_id_uidx;
CREATE UNIQUE INDEX messages_topic_client_message_id_uidx
  ON public.messages (topic_id, client_message_id);