-- Improvements become a shared wall (Rui, 2026-12-09): every participant adds
-- their own while the retro is active, and the board groups them by author.
-- Items written before this have no author and show as the facilitator's.
ALTER TABLE public.retro_improvements
  ADD COLUMN author_id uuid REFERENCES auth.users(id) ON DELETE SET NULL ON UPDATE RESTRICT;
CREATE INDEX retro_improvements_author_id_idx ON public.retro_improvements(author_id);

CREATE OR REPLACE FUNCTION public.retro_guard_improvement() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (NEW.id IS DISTINCT FROM OLD.id
    OR NEW.session_id IS DISTINCT FROM OLD.session_id
    OR NEW.author_id IS DISTINCT FROM OLD.author_id
    OR NEW.created_at IS DISTINCT FROM OLD.created_at) THEN
    RAISE EXCEPTION 'Improvement identity, retro, author and creation time are immutable';
  END IF;
  NEW.text := public.retro_trim(NEW.text);
  RETURN NEW;
END;
$$;

-- Names for the wall without exposing Auth fields or the account picker.
CREATE VIEW public.retro_improvement_authors AS
SELECT u.id, u.display_name, u.email FROM auth.users u
WHERE EXISTS (SELECT 1 FROM public.retro_improvements i WHERE i.author_id = u.id);
