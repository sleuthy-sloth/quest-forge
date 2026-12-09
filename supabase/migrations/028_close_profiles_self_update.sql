-- 028_close_profiles_self_update.sql
--
-- Wave 1 item 1 (S1) plus S10 and S11, from
-- docs/reviews/development-plan/02-security-and-data-integrity.md.
--
-- Verified against the live project (zlbuaavdncqjujcgolzp) on 2026-12-08:
--   - profiles_update: USING ((id = auth.uid()) OR is_gm(household_id)),
--     with_check NULL -- a player could set their own xp_total, gold,
--     level, role or household_id.
--   - deal_boss_damage: EXECUTE granted to PUBLIC, anon and authenticated.
--   - purchase_reward(p_player_id uuid, p_reward_id uuid): no auth.uid()
--     check inside -- any authenticated user could spend another player's
--     XP and gold.
--
-- Non-destructive: RLS policies are unchanged; this narrows the privilege
-- surface beneath them. See docs/DB_STATE.md for the full Wave 0 record.

-- ---------------------------------------------------------------------------
-- S1: clients may only edit display_name and avatar columns on profiles.
-- The profiles_update policy (001) stays; column privileges decide which
-- columns a client UPDATE may touch. The character creator writes
-- avatar_config / avatar_class; the GM rename writes display_name. XP, gold,
-- level, role and household_id are written only by SECURITY DEFINER
-- triggers, the service role, or the create-child admin client.
-- ---------------------------------------------------------------------------
REVOKE UPDATE ON public.profiles FROM authenticated;
GRANT UPDATE (display_name, avatar_config, avatar_class) ON public.profiles TO authenticated;

-- ---------------------------------------------------------------------------
-- S10: deal_boss_damage is internal plumbing, not a public RPC. Boss damage
-- is dealt by the handle_chore_verified / handle_edu_completed triggers
-- (SECURITY DEFINER); a direct call accepts any damage value.
-- ---------------------------------------------------------------------------
REVOKE EXECUTE ON FUNCTION public.deal_boss_damage(uuid, integer)
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- S11: purchase_reward may only act on the caller's own profile.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purchase_reward(p_player_id uuid, p_reward_id uuid)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
AS $function$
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
$function$
