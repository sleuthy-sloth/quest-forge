-- 027_enforce_edu_completion_rewards.sql
--
-- Defense-in-depth cap for edu_completions XP (improvement plan §1.1).
--
-- The authoritative fix for Academy answers is the /api/edu/submit route,
-- which re-checks the selected answer against the stored answer key and
-- derives score + xp_awarded server-side. That route is live in code.
--
-- This trigger is the backstop for the one path the route cannot cover: a
-- client inserting directly into edu_completions via the Supabase client
-- (bypassing the route). It caps NEW.xp_awarded at the referenced
-- challenge's xp_reward when score = 1, and forces it to 0 when score = 0,
-- so a forged row can never award more than one question's worth of XP.
--
-- It does NOT re-check correctness — a trigger never sees the selected
-- answer, only the score the client claims. A direct insert can still claim
-- score = 1 for a question the player never answered (and earn that one
-- question's XP); fully closing that hole requires removing the player's
-- INSERT privilege on edu_completions and routing all submissions through
-- /api/edu/submit, which is a follow-up RLS change, not this migration.
--
-- The AFTER INSERT handle_edu_completed trigger (which awards the XP and
-- deals boss damage) runs after this BEFORE INSERT trigger, so it reads the
-- capped xp_awarded. The route's own inserts already set the same values,
-- so the trigger is a no-op for them.
--
-- ⚠️  NOT YET APPLIED to any live database. This file was written
-- Dec 6, 2026 and has NOT been run against the Supabase project (there is
-- no live DB access from this environment). Apply it with
-- `supabase db push` (or paste it into the Supabase SQL editor) and verify
-- an Academy answer still awards the correct XP. Until it is applied, a
-- direct-insert forgery can still set an arbitrary xp_awarded — the
-- /api/edu/submit route (live in code) closes the app's own flow.

CREATE OR REPLACE FUNCTION enforce_edu_completion_rewards()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_xp integer;
BEGIN
  SELECT xp_reward
    INTO v_xp
    FROM edu_challenges
   WHERE id = NEW.challenge_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'edu_challenge % not found', NEW.challenge_id;
  END IF;

  -- score is 0/1 by design; anything other than exactly 1 earns nothing.
  NEW.xp_awarded := CASE WHEN NEW.score = 1 THEN COALESCE(v_xp, 0) ELSE 0 END;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_enforce_edu_completion_rewards ON edu_completions;
CREATE TRIGGER trg_enforce_edu_completion_rewards
  BEFORE INSERT ON edu_completions
  FOR EACH ROW EXECUTE FUNCTION enforce_edu_completion_rewards();
