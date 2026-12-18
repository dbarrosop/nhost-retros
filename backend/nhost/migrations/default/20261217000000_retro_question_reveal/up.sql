-- Answers stay private while people write them (David's design): each
-- participant reads only their own cards. The facilitator reveals one question
-- at a time when everyone is done (Rui, 2026-12-17), and ending the retro
-- still reveals everything. Improvements have no reveal.
ALTER TABLE public.retro_questions
  ADD COLUMN revealed boolean NOT NULL DEFAULT false;
