-- 032_rejection_reasons.sql
--
-- Keep rejected chore completions instead of deleting them, so the child
-- can see why a chore was sent back.
--
-- Before this change, POST /api/chores/reject deleted the completion row
-- and the optional reason typed by the GM was UI-only — it was never sent
-- to the server, so the player saw nothing and the chore silently returned
-- to "available". That also left no audit trail: a child's work could be
-- undone with no record.
--
-- After this change a completion is rejected when rejected_at is set.
-- Pending means verified = false AND rejected_at IS NULL. The row stays,
-- the reason is stored, and the player sees both on the quest card and can
-- resubmit. The approve path must never approve a rejected row: the route
-- adds .is('rejected_at', null) to its SELECT and UPDATE guards, and the
-- approval-queue query filters rejected rows out the same way.
--
-- The reject UPDATE sets only these three columns with verified staying
-- false, so the handle_chore_verified award trigger (which fires on the
-- verified false -> true transition) does not award anything for a
-- rejection.
--
-- NOT YET APPLIED to any live database. Apply with `supabase db push`
-- (or paste into the Supabase SQL editor) and verify the reject flow:
-- reject with a reason, confirm the child sees it on the quest card,
-- confirm the queue no longer lists it, and confirm approve of the same
-- row is refused.

ALTER TABLE chore_completions
  ADD COLUMN IF NOT EXISTS rejected_at timestamptz,
  ADD COLUMN IF NOT EXISTS reject_reason text,
  ADD COLUMN IF NOT EXISTS rejected_by uuid REFERENCES profiles(id) ON DELETE SET NULL;

COMMENT ON COLUMN chore_completions.rejected_at IS 'When the GM sent this completion back. Set means rejected; NULL means pending or approved.';
COMMENT ON COLUMN chore_completions.reject_reason IS 'Plain-words reason the GM gave for sending the chore back. Shown to the player on the quest card.';
COMMENT ON COLUMN chore_completions.rejected_by IS 'GM profile that rejected this completion.';
