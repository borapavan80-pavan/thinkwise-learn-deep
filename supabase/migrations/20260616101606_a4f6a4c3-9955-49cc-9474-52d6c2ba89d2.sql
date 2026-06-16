
ALTER TABLE public.topics ADD COLUMN IF NOT EXISTS slug text;

CREATE OR REPLACE FUNCTION public._slugify(input text)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT COALESCE(
    NULLIF(
      trim(both '-' from regexp_replace(lower(coalesce(input, '')), '[^a-z0-9]+', '-', 'g')),
      ''
    ),
    'topic'
  );
$$;

WITH numbered AS (
  SELECT id, user_id,
    left(public._slugify(title), 60) AS base,
    row_number() OVER (
      PARTITION BY user_id, left(public._slugify(title), 60)
      ORDER BY created_at, id
    ) AS rn
  FROM public.topics
  WHERE slug IS NULL
)
UPDATE public.topics t
SET slug = CASE WHEN n.rn = 1 THEN n.base ELSE n.base || '-' || n.rn END
FROM numbered n
WHERE t.id = n.id;

ALTER TABLE public.topics ALTER COLUMN slug SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS topics_user_slug_unique ON public.topics(user_id, slug);
