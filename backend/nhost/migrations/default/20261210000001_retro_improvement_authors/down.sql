DROP VIEW public.retro_improvement_authors;
CREATE OR REPLACE FUNCTION public.retro_guard_improvement() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id
    OR NEW.session_id IS DISTINCT FROM OLD.session_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'Improvement identity, retro and creation time are immutable';
  END IF;
  NEW.text := public.retro_trim(NEW.text);
  RETURN NEW;
END;
$$;
ALTER TABLE public.retro_improvements DROP COLUMN author_id;
