-- 026_enforce_chore_completion_rewards.sql
--
-- Server-side authority for chore completion rewards (improvement plan §1.1).
--
-- Problem: chore_completions.xp_awarded / gold_awarded were client-supplied.
-- The player-facing submit paths (QuestsClient.handleComplete and
-- useChores.submitChore) copied xp_reward / gold_reward from the chore row
-- they fetched in the browser and inserted them directly. A player with
-- devtools could insert a completion with any xp_awarded / gold_awarded
-- they liked — the GM approve step re-derives rewards from the parent
-- chore, but only on UPDATE, so a forged INSERT row sat in the pending
-- queue with inflated values.
--
-- Fix: a BEFORE INSERT trigger overwrites NEW.xp_awarded / NEW.gold_awarded
-- from the parent chores row, so the database — not the browser — decides
-- the reward. It also rejects the insert when the referenced chore does not
-- exist or belongs to a different household. Honest clients send the same
-- values the trigger derives, so this is a no-op for them; forged values
-- are silently corrected to the parent chore's real rewards.
--
-- The GM approve path (/api/chores/approve) already re-derives rewards
-- server-side on UPDATE and is unaffected — this trigger fires on INSERT
-- only. The AFTER UPDATE handle_chore_verified trigger that awards the XP
-- reads the (now trustworthy) xp_awarded from the row.
--
-- ⚠️  NOT YET APPLIED to any live database. This file was written
-- Dec 6, 2026 and has NOT been run against the Supabase project (there is
-- no live DB access from this environment). Apply it with
-- `supabase db push` (or paste it into the Supabase SQL editor) and
-- verify the quest-board submit → approve flow still awards the correct
-- XP/gold. Until it is applied, chore XP integrity still relies on the
-- approve step re-deriving rewards — the INSERT-time forgery hole stays
-- open. The /api/edu/submit route (§1.1, edu side) IS live in code and
-- does not depend on this migration.

CREATE OR REPLACE FUNCTION enforce_chore_completion_rewards()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_xp integer;
  v_gold integer;
  v_household uuid;
BEGIN
  SELECT xp_reward, gold_reward, household_id
    INTO v_xp, v_gold, v_household
    FROM chores
   WHERE id = NEW.chore_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'chore % not found', NEW.chore_id;
  END IF;

  IF v_household IS DISTINCT FROM NEW.household_id THEN
    RAISE EXCEPTION 'chore % does not belong to household %', NEW.chore_id, NEW.household_id;
  END IF;

  NEW.xp_awarded := COALESCE(v_xp, 0);
  NEW.gold_awarded := COALESCE(v_gold, 0);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_chore_completion_rewards ON chore_completions;
CREATE TRIGGER trg_enforce_chore_completion_rewards
  BEFORE INSERT ON chore_completions
  FOR EACH ROW EXECUTE FUNCTION enforce_chore_completion_rewards();
