-- 033_xp_ledger.sql
--
-- Audit-style XP / gold ledger (improvement plan, Item 1).
--
-- Problem: XP and gold live only as running totals on profiles
-- (xp_total, xp_available, gold). The events that move them are scattered
-- across three tables with no single history:
--   - chore_completions (verified=true rows; xp_awarded / gold_awarded)
--   - edu_completions (xp_awarded, gold always 0)
--   - redemptions (gold_cost_paid / xp_cost_paid, the spends)
-- A parent view needs per-item history (what, how much, who, when) and a
-- child Adventure Log needs a plain-words "why" per entry. Deriving that
-- from a UNION over the three source tables was considered and rejected:
--   1. No stored reason anywhere — the "why" would be rebuilt in UI code
--      from joined titles, and there is nowhere to keep a GM-written reason.
--   2. No reversal exists anywhere — there is no un-verify / clawback
--      route and no row that could record one. A reversal must be a row,
--      not an inference.
--   3. Source rows can be deleted (chore_completions_delete policy, 001)
--      while profiles.xp keeps the award — a derived history would
--      silently lose entries the balance still reflects.
--   4. Every future XP source would need a new UNION branch; one
--      append-only table is the stable contract for both views.
--
-- Fix: a new append-only xp_ledger table, backfilled from the three
-- sources, plus ledger writes inside the three existing award paths so
-- the ledger and the balances can never drift apart:
--   - handle_chore_verified() (023) — inserts on the verified false->true
--     transition, in the same transaction as the profiles UPDATE.
--   - handle_edu_completed() (023) — inserts on INSERT when xp > 0.
--   - purchase_reward() (023, S11 version from 028) — inserts the spend
--     as negative amounts, in the same transaction as the deduction.
-- The function bodies below are the 023 / 028 bodies verbatim, with only
-- the ledger INSERT blocks added (marked "Ledger (033)").
--
-- Reversals: schema-ready, no code writes them yet. A reversal is a row
-- with source_type 'reversal', negative xp/gold mirroring the original,
-- reversal_of pointing at the original entry; the original row gets
-- reversed_by set (never deleted, never hidden). The GM clawback route
-- that creates reversals does not exist yet — it must write through a
-- SECURITY DEFINER function or the service role (see RLS note below).
--
-- RLS: SELECT is household-scoped like every other table. There are
-- deliberately NO INSERT / UPDATE / DELETE policies for authenticated
-- users: the ledger is append-only and writable only by the SECURITY
-- DEFINER triggers / RPC above (which bypass RLS) and the service role.
-- App code must NEVER insert into xp_ledger directly from the browser
-- client. A future GM adjustment / reversal writer needs its own
-- SECURITY DEFINER function.
--
-- Backfill gaps (known, not fixable from data):
--   - chore_completions has no verified_by column, so backfilled chore
--     rows have created_by NULL (the approving GM is not recorded).
--   - redemptions migrated from legacy purchases by 023 have
--     gold_cost_paid / xp_cost_paid NULL (023 did not copy prices), so
--     those old spends cannot be reconstructed. The ledger's gold sum
--     will therefore read HIGHER than profiles.gold by exactly those
--     unknown pre-023 spends. See the reconciliation queries at the end.
--   - profiles.xp/gold were directly editable by players until 028
--     closed that hole (2026-12-08). Any pre-028 hand edit makes the
--     ledger sums disagree with the totals; that is history, not a bug
--     in this migration — check the reconciliation queries after applying.
--
-- ⚠️  NOT YET APPLIED to any live database. This file was written
-- Dec 10, 2026 and has NOT been run against the Supabase project (there
-- is no live DB access from this environment). Apply it with
-- `supabase db push` (or paste it into the Supabase SQL editor), then
-- verify with the reconciliation queries at the end of this file, and
-- only THEN push code that reads xp_ledger. Until it is applied, no
-- ledger code may be pushed — the table does not exist live.

-- 1. TABLE ------------------------------------------------------

CREATE TABLE IF NOT EXISTS xp_ledger (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid       NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  player_id   uuid        NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  -- 'chore' = GM-approved chore, 'academy' = correct Academy answer,
  -- 'purchase' = shop spend (negative amounts), 'adjustment' = GM
  -- manual correction, 'reversal' = clawback of an earlier entry.
  source_type text        NOT NULL
    CHECK (source_type IN ('chore', 'academy', 'purchase', 'adjustment', 'reversal')),
  -- id of the source row (chore_completions / edu_completions /
  -- redemptions). NULL for adjustments and reversals, which point at
  -- ledger rows instead (see reversal_of). No FK: sources are 3 tables.
  source_id   uuid,
  -- Signed: awards are positive, spends and reversals negative.
  xp          int         NOT NULL DEFAULT 0,
  gold        int         NOT NULL DEFAULT 0,
  -- Plain-words "why", stored ready to show in the Adventure Log, e.g.
  -- 'Finished "Take out the trash" - approved by a parent'.
  reason      text        NOT NULL DEFAULT '',
  -- Who caused the entry: the approving GM, the answering player, or
  -- NULL for backfilled rows (approver was never recorded). Set from
  -- auth.uid() inside the SECURITY DEFINER writers.
  created_by  uuid        REFERENCES profiles(id) ON DELETE SET NULL,
  -- Reversal bookkeeping: a reversal row points at the entry it undoes;
  -- the undone entry points back at its reversal. Neither row is ever
  -- deleted — reversals are shown, not hidden.
  reversal_of uuid        REFERENCES xp_ledger(id) ON DELETE SET NULL,
  reversed_by uuid        REFERENCES xp_ledger(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE xp_ledger IS 'Append-only audit history of every XP/gold movement. One row per award, spend, adjustment, or reversal. Balances on profiles are derived from the same writes; see reconciliation queries at the end of 033.';
COMMENT ON COLUMN xp_ledger.source_type IS 'chore | academy | purchase | adjustment | reversal';
COMMENT ON COLUMN xp_ledger.source_id IS 'Source row id (chore_completions / edu_completions / redemptions). NULL for adjustments and reversals.';
COMMENT ON COLUMN xp_ledger.reason IS 'Plain-words why, stored ready to show in the child Adventure Log.';
COMMENT ON COLUMN xp_ledger.reversal_of IS 'On a reversal row: the ledger entry being undone.';
COMMENT ON COLUMN xp_ledger.reversed_by IS 'On an undone entry: the reversal row that undid it.';

CREATE INDEX IF NOT EXISTS idx_xp_ledger_household
  ON xp_ledger(household_id);
CREATE INDEX IF NOT EXISTS idx_xp_ledger_player_created
  ON xp_ledger(player_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_xp_ledger_reversal_of
  ON xp_ledger(reversal_of) WHERE reversal_of IS NOT NULL;

-- One ledger row per source row, even if a trigger ever double-fires.
-- Partial index: adjustments/reversals have source_id NULL and are
-- exempt by design (they are written once by their own function).
CREATE UNIQUE INDEX IF NOT EXISTS uq_xp_ledger_source
  ON xp_ledger(source_type, source_id)
  WHERE source_id IS NOT NULL;

-- 2. ROW-LEVEL SECURITY -----------------------------------------
-- SELECT is household-scoped, like every other table. No INSERT /
-- UPDATE / DELETE policies: only SECURITY DEFINER triggers / RPCs and
-- the service role may write. App code reads via the normal client.

ALTER TABLE xp_ledger ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "xp_ledger_select" ON xp_ledger;
CREATE POLICY "xp_ledger_select"
  ON xp_ledger FOR SELECT
  USING (household_id = public.get_my_household_id());

-- 3. BACKFILL ---------------------------------------------------
-- Rebuild history from the three source tables. Idempotent: the
-- uq_xp_ledger_source index + ON CONFLICT DO NOTHING make a re-run
-- a no-op. Zero-value rows are skipped (a wrong Academy answer moves
-- nothing, so it is not an XP event).

-- 3a. Approved chores (time = when the GM approved, not when the
--     child submitted). created_by is NULL: no verified_by was stored.
INSERT INTO xp_ledger (household_id, player_id, source_type, source_id, xp, gold, reason, created_at)
SELECT
  cc.household_id,
  cc.player_id,
  'chore',
  cc.id,
  cc.xp_awarded,
  cc.gold_awarded,
  'Finished "' || c.title || '" - approved by a parent',
  COALESCE(cc.verified_at, cc.completed_at)
FROM chore_completions cc
JOIN chores c ON c.id = cc.chore_id
WHERE cc.verified = true
  AND (cc.xp_awarded > 0 OR cc.gold_awarded > 0)
ON CONFLICT DO NOTHING;

-- 3b. Academy answers that earned XP (score = 1 by construction once
--     027 caps xp_awarded; wrong answers award 0 and are skipped).
INSERT INTO xp_ledger (household_id, player_id, source_type, source_id, xp, gold, reason, created_at)
SELECT
  ec.household_id,
  ec.player_id,
  'academy',
  ec.id,
  ec.xp_awarded,
  0,
  'Answered "' || ch.title || '" correctly in the Academy',
  ec.completed_at
FROM edu_completions ec
JOIN edu_challenges ch ON ch.id = ec.challenge_id
WHERE ec.xp_awarded > 0
ON CONFLICT DO NOTHING;

-- 3c. Shop spends as negative amounts. Rows with NULL costs are
--     pre-023 legacy purchases whose price was never recorded — they
--     cannot be reconstructed (see header).
INSERT INTO xp_ledger (household_id, player_id, source_type, source_id, xp, gold, reason, created_at)
SELECT
  r.household_id,
  r.player_id,
  'purchase',
  r.id,
  -COALESCE(r.xp_cost_paid, 0),
  -COALESCE(r.gold_cost_paid, 0),
  'Bought "' || rw.title || '" from the shop',
  r.created_at
FROM redemptions r
JOIN rewards rw ON rw.id = r.reward_id
WHERE COALESCE(r.xp_cost_paid, 0) > 0 OR COALESCE(r.gold_cost_paid, 0) > 0
ON CONFLICT DO NOTHING;

-- 4. WIRE THE AWARD PATHS --------------------------------------
-- The three function bodies below are the 023 / 028 bodies verbatim,
-- with only the "Ledger (033)" INSERT blocks added. The triggers
-- themselves (on_chore_verified, on_edu_completed) are unchanged and
-- are NOT re-created here.

-- 4a. handle_chore_verified — ledger row in the same transaction as
--     the profiles UPDATE, on the verified false -> true transition.
CREATE OR REPLACE FUNCTION handle_chore_verified()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $inner$
DECLARE
  v_active_id uuid;
  v_is_quest boolean := false;
  v_chores_active boolean;
  v_effective_damage int;
  v_chore_title text;
BEGIN
  IF OLD.verified = false AND NEW.verified = true THEN
    -- Award XP/Gold
    UPDATE profiles
    SET
      xp_total      = xp_total + NEW.xp_awarded,
      xp_available  = xp_available + NEW.xp_awarded,
      gold          = gold + NEW.gold_awarded
    WHERE id = NEW.player_id;

    -- Ledger (033): one append-only row per award. Same transaction as
    -- the award above, so the ledger can never disagree with the
    -- balances. ON CONFLICT DO NOTHING guards against a double-fire.
    SELECT title INTO v_chore_title FROM chores WHERE id = NEW.chore_id;
    INSERT INTO xp_ledger (household_id, player_id, source_type, source_id, xp, gold, reason, created_by)
    VALUES (NEW.household_id, NEW.player_id, 'chore', NEW.id, NEW.xp_awarded, NEW.gold_awarded,
            'Finished "' || COALESCE(v_chore_title, 'a chore') || '" - approved by a parent',
            auth.uid())
    ON CONFLICT DO NOTHING;

    -- Check if other chores remain unverified
    SELECT EXISTS (
      SELECT 1 FROM chores c
      LEFT JOIN chore_completions cc ON c.id = cc.chore_id
        AND cc.completed_at >= CURRENT_DATE
        AND cc.verified_at IS NOT NULL
      WHERE c.household_id = NEW.household_id
        AND c.is_active = true
        AND cc.id IS NULL
        AND c.id <> NEW.chore_id
    ) INTO v_chores_active;

    -- Find active boss: 1. story_chapters, 2. quests
    SELECT id, false INTO v_active_id, v_is_quest
    FROM story_chapters
    WHERE household_id = NEW.household_id AND is_unlocked = false AND boss_current_hp > 0
    ORDER BY week_number ASC, chapter_number ASC LIMIT 1;

    IF v_active_id IS NULL THEN
      SELECT id, true INTO v_active_id, v_is_quest
      FROM quests
      WHERE household_id = NEW.household_id AND is_active = true AND is_boss = true AND boss_current_hp > 0
      ORDER BY created_at ASC LIMIT 1;
    END IF;

    IF v_active_id IS NULL THEN RETURN NEW; END IF;

    -- Deeds Before Victory logic
    IF v_chores_active THEN
      -- Cap damage at current_hp - 1
      IF v_is_quest THEN
        SELECT LEAST(NEW.xp_awarded, boss_current_hp - 1) INTO v_effective_damage FROM quests WHERE id = v_active_id;
      ELSE
        SELECT LEAST(NEW.xp_awarded, boss_current_hp - 1) INTO v_effective_damage FROM story_chapters WHERE id = v_active_id;
      END IF;
    ELSE
      v_effective_damage := NEW.xp_awarded;
    END IF;

    -- Apply damage
    IF v_is_quest THEN
      UPDATE quests
      SET
        boss_current_hp = GREATEST(0, boss_current_hp - v_effective_damage),
        is_active = (GREATEST(0, boss_current_hp - v_effective_damage) > 0)
      WHERE id = v_active_id;
    ELSE
      UPDATE story_chapters
      SET
        boss_current_hp = GREATEST(0, boss_current_hp - v_effective_damage),
        is_unlocked = (GREATEST(0, boss_current_hp - v_effective_damage) = 0)
      WHERE id = v_active_id;
    END IF;

    -- Story Progress
    INSERT INTO story_progress (household_id, player_id, chapter_id, contribution_xp)
    VALUES (NEW.household_id, NEW.player_id, v_active_id, v_effective_damage)
    ON CONFLICT (player_id, chapter_id) DO UPDATE SET contribution_xp = story_progress.contribution_xp + EXCLUDED.contribution_xp;
  END IF;
  RETURN NEW;
END;
$inner$;

-- 4b. handle_edu_completed — ledger row on INSERT when XP moved.
--     Wrong answers award 0 and write no row.
CREATE OR REPLACE FUNCTION handle_edu_completed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
AS $inner$
DECLARE
  v_active_id uuid;
  v_is_quest boolean := false;
  v_chores_active boolean;
  v_effective_damage int;
  v_challenge_title text;
BEGIN
  -- 1. Award XP
  UPDATE profiles
  SET
    xp_total     = xp_total + NEW.xp_awarded,
    xp_available = xp_available + NEW.xp_awarded
  WHERE id = NEW.player_id;

  -- Ledger (033): same transaction as the award. Skipped when nothing
  -- was earned (wrong answer, xp_awarded = 0).
  IF NEW.xp_awarded > 0 THEN
    SELECT title INTO v_challenge_title FROM edu_challenges WHERE id = NEW.challenge_id;
    INSERT INTO xp_ledger (household_id, player_id, source_type, source_id, xp, gold, reason, created_by)
    VALUES (NEW.household_id, NEW.player_id, 'academy', NEW.id, NEW.xp_awarded, 0,
            'Answered "' || COALESCE(v_challenge_title, 'an Academy question') || '" correctly in the Academy',
            auth.uid())
    ON CONFLICT DO NOTHING;
  END IF;

  -- 2. Find active boss
  SELECT id, false INTO v_active_id, v_is_quest
  FROM story_chapters
  WHERE household_id = NEW.household_id AND is_unlocked = false AND boss_current_hp > 0
  ORDER BY week_number ASC, chapter_number ASC LIMIT 1;

  IF v_active_id IS NULL THEN
    SELECT id, true INTO v_active_id, v_is_quest
    FROM quests
    WHERE household_id = NEW.household_id AND is_active = true AND is_boss = true AND boss_current_hp > 0
    ORDER BY created_at ASC LIMIT 1;
  END IF;

  IF v_active_id IS NULL THEN RETURN NEW; END IF;

  -- 3. Deeds Before Victory check
  SELECT EXISTS (
    SELECT 1 FROM chores c
    LEFT JOIN chore_completions cc ON c.id = cc.chore_id
      AND cc.completed_at >= CURRENT_DATE
      AND cc.verified_at IS NOT NULL
    WHERE c.household_id = NEW.household_id
      AND c.is_active = true
      AND cc.id IS NULL
  ) INTO v_chores_active;

  -- 4. Deal Damage
  IF v_chores_active THEN
    IF v_is_quest THEN
      SELECT LEAST(NEW.xp_awarded, boss_current_hp - 1) INTO v_effective_damage FROM quests WHERE id = v_active_id;
    ELSE
      SELECT LEAST(NEW.xp_awarded, boss_current_hp - 1) INTO v_effective_damage FROM story_chapters WHERE id = v_active_id;
    END IF;
  ELSE
    v_effective_damage := NEW.xp_awarded;
  END IF;

  IF v_is_quest THEN
    UPDATE quests
    SET
      boss_current_hp = GREATEST(0, boss_current_hp - v_effective_damage),
      is_active = (GREATEST(0, boss_current_hp - v_effective_damage) > 0)
    WHERE id = v_active_id;
  ELSE
    UPDATE story_chapters
    SET
      boss_current_hp = GREATEST(0, boss_current_hp - v_effective_damage),
      is_unlocked = (GREATEST(0, boss_current_hp - v_effective_damage) = 0)
    WHERE id = v_active_id;
  END IF;

  -- 5. Progress
  INSERT INTO story_progress (household_id, player_id, chapter_id, contribution_xp)
  VALUES (NEW.household_id, NEW.player_id, v_active_id, v_effective_damage)
  ON CONFLICT (player_id, chapter_id) DO UPDATE SET contribution_xp = story_progress.contribution_xp + EXCLUDED.contribution_xp;

  RETURN NEW;
END;
$inner$;

-- 4c. purchase_reward — ledger row for the spend, as negative amounts,
--     in the same transaction as the deduction. Body is the 028 (S11)
--     version verbatim, with only the "Ledger (033)" block added.
CREATE OR REPLACE FUNCTION public.purchase_reward(
  p_player_id uuid,
  p_reward_id uuid
)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
AS $inner$
DECLARE
  v_player   record;
  v_reward   record;
  v_red_id   uuid;
  v_new_xp   integer;
  v_new_gold integer;
BEGIN
  -- S11 (docs/reviews/development-plan/02): a caller may only purchase
  -- for their own profile. The route passes the authenticated user's id.
  IF p_player_id IS DISTINCT FROM auth.uid() THEN
    RETURN json_build_object('error', 'Not your profile');
  END IF;

  SELECT id, household_id, xp_available, gold INTO v_player
  FROM profiles WHERE id = p_player_id FOR UPDATE;

  IF NOT FOUND THEN RETURN json_build_object('error', 'Profile not found'); END IF;

  SELECT id, cost_xp, cost_gold, category, title, description
  INTO v_reward
  FROM rewards
  WHERE id = p_reward_id AND household_id = v_player.household_id AND is_available = true;

  IF NOT FOUND THEN RETURN json_build_object('error', 'Reward not found'); END IF;

  IF v_player.xp_available < v_reward.cost_xp OR v_player.gold < v_reward.cost_gold THEN
    RETURN json_build_object('error', 'Insufficient funds');
  END IF;

  v_new_xp   := v_player.xp_available - v_reward.cost_xp;
  v_new_gold := v_player.gold         - v_reward.cost_gold;

  UPDATE profiles SET xp_available = v_new_xp, gold = v_new_gold WHERE id = p_player_id;

  -- Insert into redemptions (transaction log)
  INSERT INTO redemptions (household_id, player_id, reward_id, gold_cost_paid, xp_cost_paid, status)
  VALUES (v_player.household_id, p_player_id, v_reward.id, v_reward.cost_gold, v_reward.cost_xp,
    CASE WHEN v_reward.category = 'cosmetic' THEN 'redeemed'::redemption_status ELSE 'pending'::redemption_status END)
  RETURNING id INTO v_red_id;

  -- Ledger (033): the spend, as negative amounts. Same transaction as
  -- the deduction above. Free rewards (0 cost) move nothing, no row.
  IF v_reward.cost_xp > 0 OR v_reward.cost_gold > 0 THEN
    INSERT INTO xp_ledger (household_id, player_id, source_type, source_id, xp, gold, reason, created_by)
    VALUES (v_player.household_id, p_player_id, 'purchase', v_red_id,
            -v_reward.cost_xp, -v_reward.cost_gold,
            'Bought "' || v_reward.title || '" from the shop',
            auth.uid())
    ON CONFLICT DO NOTHING;
  END IF;

  -- If it's a cosmetic or item, also add to inventory
  IF v_reward.category IN ('cosmetic', 'power_up') THEN
    INSERT INTO inventory (household_id, player_id, item_name, item_type, description)
    VALUES (v_player.household_id, p_player_id, v_reward.title,
      CASE WHEN v_reward.category = 'cosmetic' THEN 'cosmetic'::item_type ELSE 'consumable'::item_type END,
      v_reward.description);
  END IF;

  RETURN json_build_object(
    'redemptionId',    v_red_id,
    'newXpAvailable',  v_new_xp,
    'newGold',         v_new_gold
  );
END;
$inner$;

-- 5. VERIFY AFTER APPLYING (run these by hand, do not ship as code) --
-- The ledger and the balances must agree. Expect zero rows from each
-- query EXCEPT the known gaps in the header (pre-023 purchases with
-- NULL costs make the gold check read high; any pre-028 hand edit to
-- profiles.xp/gold breaks the XP checks for that player).
--
-- -- Lifetime XP earned must equal xp_total:
-- SELECT p.id, p.display_name, p.xp_total, COALESCE(l.earned, 0) AS ledger_earned
-- FROM profiles p
-- LEFT JOIN (SELECT player_id, SUM(xp) AS earned FROM xp_ledger WHERE xp > 0 GROUP BY player_id) l
--   ON l.player_id = p.id
-- WHERE p.xp_total <> COALESCE(l.earned, 0);
--
-- -- Net XP (earned minus spent) must equal xp_available:
-- SELECT p.id, p.display_name, p.xp_available, COALESCE(l.net, 0) AS ledger_net
-- FROM profiles p
-- LEFT JOIN (SELECT player_id, SUM(xp) AS net FROM xp_ledger GROUP BY player_id) l
--   ON l.player_id = p.id
-- WHERE p.xp_available <> COALESCE(l.net, 0);
--
-- -- Net gold must equal gold (modulo the pre-023 NULL-cost gap):
-- SELECT p.id, p.display_name, p.gold, COALESCE(l.net, 0) AS ledger_net
-- FROM profiles p
-- LEFT JOIN (SELECT player_id, SUM(gold) AS net FROM xp_ledger GROUP BY player_id) l
--   ON l.player_id = p.id
-- WHERE p.gold <> COALESCE(l.net, 0);
--
-- -- Every verified chore / XP-earning answer / priced redemption must
-- -- have exactly one ledger row:
-- SELECT 'chore' AS src, COUNT(*) FROM chore_completions cc
--  WHERE cc.verified = true AND (cc.xp_awarded > 0 OR cc.gold_awarded > 0)
--    AND NOT EXISTS (SELECT 1 FROM xp_ledger l WHERE l.source_type = 'chore' AND l.source_id = cc.id)
-- UNION ALL
-- SELECT 'academy', COUNT(*) FROM edu_completions ec
--  WHERE ec.xp_awarded > 0
--    AND NOT EXISTS (SELECT 1 FROM xp_ledger l WHERE l.source_type = 'academy' AND l.source_id = ec.id)
-- UNION ALL
-- SELECT 'purchase', COUNT(*) FROM redemptions r
--  WHERE (COALESCE(r.xp_cost_paid, 0) > 0 OR COALESCE(r.gold_cost_paid, 0) > 0)
--    AND NOT EXISTS (SELECT 1 FROM xp_ledger l WHERE l.source_type = 'purchase' AND l.source_id = r.id);
