-- Improvements: a facilitator's to-do list per retro. One line of text, a done
-- tick, and, when an unfinished item is brought into a later retro, where it went.
-- Ticking stays possible after a retro ends: the next meeting reviews the last one.
CREATE TABLE public.retro_improvements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.retro_sessions(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  text text NOT NULL CHECK (text = public.retro_trim(text) AND char_length(text) BETWEEN 1 AND 500),
  done boolean NOT NULL DEFAULT false,
  moved_to_session_id uuid REFERENCES public.retro_sessions(id) ON DELETE SET NULL ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (moved_to_session_id IS DISTINCT FROM session_id)
);
CREATE INDEX retro_improvements_session_id_idx ON public.retro_improvements(session_id);
CREATE INDEX retro_improvements_moved_to_session_id_idx ON public.retro_improvements(moved_to_session_id);

CREATE FUNCTION public.retro_guard_improvement() RETURNS trigger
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
CREATE TRIGGER retro_guard_improvement BEFORE INSERT OR UPDATE ON public.retro_improvements
FOR EACH ROW EXECUTE FUNCTION public.retro_guard_improvement();
