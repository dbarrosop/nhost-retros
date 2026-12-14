-- Do not remove existing agent rows: they may have been adopted by the up
-- migration, and deleting them would cascade through sessions and messages.
-- Roll back app behavior with a new migration that keeps the same UUIDs.
SELECT 1;
