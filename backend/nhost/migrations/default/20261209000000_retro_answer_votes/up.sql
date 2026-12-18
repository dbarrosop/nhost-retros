-- Thumbs-up votes on reflection cards: one per person per card, visible to the
-- whole session. People vote on others' cards only, and only while it is active.
CREATE TABLE public.retro_answer_votes (
  answer_id uuid NOT NULL REFERENCES public.retro_answers(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE ON UPDATE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (answer_id, user_id)
);
CREATE INDEX retro_answer_votes_user_id_idx ON public.retro_answer_votes(user_id);

CREATE FUNCTION public.retro_guard_answer_vote() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row public.retro_answer_votes := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  is_ended boolean;
  author uuid;
BEGIN
  SELECT s.ended, a.author_id INTO is_ended, author
    FROM public.retro_answers a
    JOIN public.retro_questions q ON q.id = a.question_id
    JOIN public.retro_sessions s ON s.id = q.session_id
    WHERE a.id = row.answer_id
    FOR SHARE OF s;
  -- A card deleted with its votes cascades; nothing left to guard.
  IF NOT FOUND THEN RETURN row; END IF;
  IF is_ended THEN RAISE EXCEPTION 'Ended sessions are immutable'; END IF;
  IF TG_OP = 'INSERT' AND author = NEW.user_id THEN
    RAISE EXCEPTION 'You cannot vote on your own card';
  END IF;
  RETURN row;
END;
$$;
CREATE TRIGGER retro_guard_answer_vote BEFORE INSERT OR DELETE ON public.retro_answer_votes
FOR EACH ROW EXECUTE FUNCTION public.retro_guard_answer_vote();

-- Voter names without exposing Auth fields or the eligible-account directory.
CREATE VIEW public.retro_answer_voters AS
SELECT u.id, u.display_name, u.email FROM auth.users u
WHERE EXISTS (SELECT 1 FROM public.retro_answer_votes v WHERE v.user_id = u.id);
