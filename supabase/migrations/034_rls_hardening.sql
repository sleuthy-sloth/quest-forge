-- 034_rls_hardening.sql
--
-- Wave 2 RLS hardening. Every finding below was verified LIVE against the
-- prod project (zlbuaavdncqjujcgolzp) on 2026-12-10 before writing this file.
--
--   C1  profiles_insert had a `OR id = auth.uid()` self branch: any
--       authenticated user could insert their own profile into ANY
--       household with role='gm' — instant GM of another family.
--   H1  Direct client INSERTs into chore_completions / edu_completions
--       (policies checked household + player id only) let a child insert
--       score=1 completions without answering, each paying full XP and
--       boss damage. authenticated/anon also hold full arwd grants.
--   H2  edu_challenges carries the answer key in content.correct_answer
--       and is readable by any authenticated user — the browser had every
--       answer. Column-grant model like 028 did for profiles.
--   H3  redemptions_insert checked player_id = auth.uid() only: a free,
--       pending redemption with NULL costs for a reward from any
--       household whose id you know.
--   M1  inventory_update had USING but no WITH CHECK (a player could
--       repoint a row to another household); inventory_insert checked the
--       household but not the player.
--   M2  UNIQUE (player_id, reward_id) on redemptions breaks the second
--       purchase of the same reward: purchase_reward inserts one
--       redemption per purchase, so the second one 23505s and rolls back.
--   M3  The GM reset paths zero balances but leave xp_ledger rows, so the
--       Adventure Log contradicts the balances.
--
-- Server routes become the only writers of the revoked tables: chore
-- completions go through POST /api/chores/complete, Academy answers
-- through POST /api/edu/submit, purchases through purchase_reward.
--
-- ⚠️  NOT YET APPLIED to any live database. Apply with `supabase db push`
-- (or the Supabase SQL editor) TOGETHER WITH the code changes on the
-- fix/rls-hardening branch: after this runs, client-direct inserts are
-- refused, so the old client paths break until the routes ship.

-- ---------------------------------------------------------------------------
-- 1. C1: profiles_insert — remove the self branch.
-- All legitimate profile creation (signup-gm, invite-gm, create-child)
-- already uses the service-role admin client, which bypasses RLS.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "profiles_insert" ON public.profiles;
CREATE POLICY "profiles_insert"
  ON public.profiles FOR INSERT
  WITH CHECK (public.is_gm(household_id));

-- ---------------------------------------------------------------------------
-- 2. H1/H3: close direct client inserts. Policy AND grant, so nothing
-- resurrects the path. The service role keeps its grants (the routes use
-- the admin client), and the SECURITY DEFINER award triggers are
-- unaffected. SELECT / UPDATE / DELETE policies are unchanged.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "chore_completions_insert" ON public.chore_completions;
DROP POLICY IF EXISTS "edu_completions_insert" ON public.edu_completions;
DROP POLICY IF EXISTS "redemptions_insert" ON public.redemptions;

REVOKE INSERT ON public.edu_completions  FROM authenticated, anon;
REVOKE INSERT ON public.chore_completions FROM authenticated, anon;
REVOKE INSERT ON public.redemptions      FROM authenticated, anon;

-- ---------------------------------------------------------------------------
-- 3. H2: answer keys move out of the public jsonb into a revoked column.
-- Column-grant model like 028 did for profiles. `explanation` stays in
-- content — it is shown client-side after grading.
-- ---------------------------------------------------------------------------
ALTER TABLE public.edu_challenges ADD COLUMN IF NOT EXISTS correct_answer text;

COMMENT ON COLUMN public.edu_challenges.correct_answer IS
  'Answer key. Server-only: no SELECT grant for any client role, and stripped from content by this migration. Grading happens in /api/edu/submit via the service-role client.';

-- Copy the key out of content, then strip it from the public jsonb.
UPDATE public.edu_challenges
  SET correct_answer = content->>'correct_answer'
  WHERE content ? 'correct_answer'
    AND correct_answer IS NULL;

UPDATE public.edu_challenges
  SET content = content - 'correct_answer'
  WHERE content ? 'correct_answer';

REVOKE SELECT ON public.edu_challenges FROM authenticated, anon;
-- The table has no created_at column (001); grant exactly what the app
-- reads: /api/edu/challenges selects id, title, content, xp_reward.
GRANT SELECT (id, title, subject, age_tier, xp_reward, content, is_active)
  ON public.edu_challenges TO authenticated;

-- ---------------------------------------------------------------------------
-- 4. M1: inventory — GM or owner, and nobody repoints a row to another
-- household (WITH CHECK added).
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "inventory_update" ON public.inventory;
CREATE POLICY "inventory_update"
  ON public.inventory FOR UPDATE
  USING (
    player_id = auth.uid()
    OR public.is_gm(household_id)
  )
  WITH CHECK (
    household_id = public.get_my_household_id()
    AND (
      player_id = auth.uid()
      OR public.is_gm(household_id)
    )
  );

DROP POLICY IF EXISTS "inventory_insert" ON public.inventory;
CREATE POLICY "inventory_insert"
  ON public.inventory FOR INSERT
  WITH CHECK (
    household_id = public.get_my_household_id()
    AND (
      player_id = auth.uid()
      OR public.is_gm(household_id)
    )
  );

-- ---------------------------------------------------------------------------
-- 5. M2: a second purchase of the same reward must succeed —
-- purchase_reward inserts one redemption per purchase, so this unique
-- constraint turned every repeat purchase into a 23505 rollback.
-- (player_inventory keeps its own constraint.)
-- ---------------------------------------------------------------------------
ALTER TABLE public.redemptions
  DROP CONSTRAINT IF EXISTS redemptions_player_id_reward_id_key;

-- ---------------------------------------------------------------------------
-- 6. M3: GM reset ledger gap. The reset routes in
-- src/app/api/gm/household/route.ts zero profiles balances and delete the
-- completions / redemptions rows, but xp_ledger (033) kept its rows — the
-- Adventure Log then disagreed with the balances. This SECURITY DEFINER
-- function deletes one player's ledger rows; the route calls it after its
-- deletes, through the GM's own session (auth.uid() inside is_gm).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.reset_player_ledger(p_player_id uuid)
RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $function$
DECLARE
  v_household uuid;
BEGIN
  SELECT household_id INTO v_household FROM profiles WHERE id = p_player_id;
  IF NOT FOUND THEN
    RETURN json_build_object('error', 'Player not found');
  END IF;

  -- Only the GM of the player's household may reset their ledger. The
  -- service role bypasses RLS but not this check, and the GM route calls
  -- this through the GM's own session.
  IF NOT public.is_gm(v_household) THEN
    RETURN json_build_object('error', 'Only the household GM can reset a player ledger');
  END IF;

  DELETE FROM xp_ledger WHERE player_id = p_player_id;

  RETURN json_build_object('reset', true);
END;
$function$;

-- Internal plumbing, not a public RPC: owner (GM session) + service role
-- only, same shape 028 used when it closed deal_boss_damage.
REVOKE ALL ON FUNCTION public.reset_player_ledger(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reset_player_ledger(uuid)
  TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 7. VERIFY AFTER APPLYING (run by hand, do not ship as code)
--
-- -- C1 gone: the policy must have a single is_gm branch
-- SELECT with_check FROM pg_policies WHERE policyname = 'profiles_insert';
--
-- -- grants: these must return zero rows
-- SELECT table_name, grantee, privilege_type FROM information_schema.role_table_grants
--  WHERE table_schema = 'public'
--    AND table_name IN ('edu_completions','chore_completions','redemptions')
--    AND grantee IN ('authenticated','anon')
--    AND privilege_type = 'INSERT';
--
-- -- answer key: no row may still carry it in content
-- SELECT count(*) FROM edu_challenges WHERE content ? 'correct_answer';
-- -- and the column must be unreadable:
-- SELECT correct_answer FROM edu_challenges LIMIT 1;  -- as authenticated: permission denied
--
-- -- constraint gone
-- SELECT conname FROM pg_constraint WHERE conrelid = 'redemptions'::regclass
--  AND conname = 'redemptions_player_id_reward_id_key';
