-- Facilitators can delete a whole retro, ended ones included: its questions,
-- cards, votes, themes, follow-ups, participants and improvements go with it.
-- The per-row guards keep refusing changes to ended retros everywhere else;
-- they step aside only for the rows of the one retro being deleted, which the
-- session's own delete trigger marks for this transaction.
CREATE FUNCTION public.retro_deleting_session(session uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('retro.deleting_session', true), '') = session::text
$$;


CREATE OR REPLACE FUNCTION public.retro_guard_session() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.ended THEN RAISE EXCEPTION 'New sessions must be active'; END IF;
    NEW.name := public.retro_trim(NEW.name);
    RETURN NEW;
  END IF;
  IF TG_OP = 'DELETE' THEN
    -- Remove the content in an order the foreign keys accept; participants and
    -- improvements follow by cascade, and items moved here become open again.
    PERFORM set_config('retro.deleting_session', OLD.id::text, true);
    DELETE FROM public.retro_follow_ups f USING public.retro_questions q
      WHERE f.question_id = q.id AND q.session_id = OLD.id;
    DELETE FROM public.retro_answers a USING public.retro_questions q
      WHERE a.question_id = q.id AND q.session_id = OLD.id;
    DELETE FROM public.retro_questions WHERE session_id = OLD.id;
    PERFORM set_config('retro.deleting_session', '', true);
    RETURN OLD;
  END IF;
  -- UPDATE already holds the session row lock. FOR SHARE in content
  -- triggers conflicts even with a non-key UPDATE of ended.
  IF OLD.ended THEN RAISE EXCEPTION 'Ended sessions are immutable'; END IF;
  IF NEW.id IS DISTINCT FROM OLD.id OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION 'Session identity is immutable';
  END IF;
  NEW.name := public.retro_trim(NEW.name);
  IF NEW.ended AND NEW.name IS DISTINCT FROM OLD.name THEN
    RAISE EXCEPTION 'End and rename must be separate operations';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.retro_guard_question() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_id uuid;
  is_ended boolean;
BEGIN
  IF TG_OP = 'DELETE' AND public.retro_deleting_session(OLD.session_id) THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.session_id IS DISTINCT FROM OLD.session_id
      OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
      RAISE EXCEPTION 'Question identity and parent are immutable';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN parent_id := NEW.session_id; ELSE parent_id := OLD.session_id; END IF;
  -- Do not read ended before locking: a waiting READ COMMITTED writer must
  -- inspect the committed row version after a concurrent close wins the lock.
  SELECT ended INTO is_ended FROM public.retro_sessions WHERE id = parent_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Session not found'; END IF;
  IF is_ended THEN RAISE EXCEPTION 'Ended sessions are immutable'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  NEW.text := public.retro_trim(NEW.text);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.retro_guard_answer() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_id uuid;
  is_ended boolean;
BEGIN
  IF TG_OP = 'DELETE' AND public.retro_deleting_session(
    (SELECT q.session_id FROM public.retro_questions q WHERE q.id = OLD.question_id)
  ) THEN RETURN OLD; END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id OR NEW.question_id IS DISTINCT FROM OLD.question_id
      OR NEW.author_id IS DISTINCT FROM OLD.author_id OR NEW.created_at IS DISTINCT FROM OLD.created_at
      OR NEW.updated_at IS DISTINCT FROM OLD.updated_at THEN
      RAISE EXCEPTION 'Answer identity, author, parent and timestamps are immutable';
    END IF;
  END IF;
  IF TG_OP = 'INSERT' THEN parent_id := NEW.question_id; ELSE parent_id := OLD.question_id; END IF;
  -- Lock and read the session in ONE statement. A blocked READ COMMITTED writer
  -- must observe a concurrent committed close, not a pre-lock permission snapshot.
  SELECT s.ended INTO is_ended FROM public.retro_sessions s
    JOIN public.retro_questions q ON q.session_id = s.id
    WHERE q.id = parent_id FOR SHARE OF s;
  IF NOT FOUND THEN RAISE EXCEPTION 'Question not found'; END IF;
  IF is_ended THEN RAISE EXCEPTION 'Ended sessions are immutable'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  NEW.text := public.retro_trim(NEW.text);
  IF TG_OP = 'UPDATE' THEN NEW.updated_at := clock_timestamp(); END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.retro_guard_answer_participant() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  parent_id uuid;
  writer_id uuid;
BEGIN
  IF TG_OP = 'DELETE' AND public.retro_deleting_session(
    (SELECT q.session_id FROM public.retro_questions q WHERE q.id = OLD.question_id)
  ) THEN RETURN OLD; END IF;
  IF TG_OP = 'INSERT' THEN
    parent_id := NEW.question_id;
    writer_id := NEW.author_id;
  ELSE
    parent_id := OLD.question_id;
    writer_id := OLD.author_id;
  END IF;
  PERFORM p.user_id FROM public.retro_session_participants p
    JOIN public.retro_questions q ON q.session_id = p.session_id
    WHERE q.id = parent_id AND p.user_id = writer_id FOR SHARE OF p;
  IF NOT FOUND THEN RAISE EXCEPTION 'Only session participants can change answers'; END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.retro_guard_answer_vote() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  row public.retro_answer_votes := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
  is_ended boolean;
  author uuid;
BEGIN
  IF TG_OP = 'DELETE' AND public.retro_deleting_session(
    (SELECT q.session_id FROM public.retro_answers a
      JOIN public.retro_questions q ON q.id = a.question_id WHERE a.id = OLD.answer_id)
  ) THEN RETURN OLD; END IF;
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
