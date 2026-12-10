-- 028_lock_profile_columns.sql
--
-- Closes finding S1 in docs/reviews/development-plan/02-security-and-data-integrity.md.
--
-- The profiles_update policy (001) lets a user update their own row. RLS
-- restricts rows, not columns, so a child could set their own xp_total,
-- gold, level, role or household_id. Column-level privileges fix this: the
-- authenticated role may update only the columns a player edits themselves.
--
-- Still writable from the client:
--   display_name   (GM renames a player on the players page)
--   avatar_config  (character creator and avatar editor)
--   avatar_class   (character creator)
--
-- Everything else is written only by SECURITY DEFINER functions and triggers
-- (handle_chore_verified, handle_edu_completed, purchase_reward, deduct_gold)
-- or by the service-role admin client (create-child, gm/household). Those do
-- not go through these grants, so they are unaffected.
--
-- Verify after applying, as a player session:
--   update profiles set gold = 9999 where id = auth.uid();      -- permission denied
--   update profiles set display_name = 'Sam' where id = auth.uid(); -- allowed

REVOKE UPDATE ON profiles FROM authenticated;
REVOKE UPDATE ON profiles FROM anon;
GRANT UPDATE (display_name, avatar_config, avatar_class) ON profiles TO authenticated;
