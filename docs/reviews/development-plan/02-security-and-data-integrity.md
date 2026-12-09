# 02 — Security and Data Integrity

Verified against tree `92b3c4e` by reading migrations and route code. Nothing was run. **Every finding below is a claim about the repository's SQL and TypeScript. Whether the live Supabase database matches is the first thing to verify (see the verification column).**

Severity:

- **Critical**: a player can read or change another family's data, or change their own XP, role or rewards.
- **High**: a player can gain rewards or affect a boss without earning them, or a child's data is exposed.
- **Medium**: a defence exists but is incomplete, or a failure mode is silent.
- **Low**: hygiene.

Each finding has a verification step. Do these before changing any code, because the fix depends on what the live database actually does.

## Critical

### S1. A player can probably update their own profile, including XP, gold and role

- **Where**: `supabase/migrations/001_initial_schema.sql`, policy `profiles_update`.
- **Code**:

```sql
CREATE POLICY "profiles_update"
  ON profiles FOR UPDATE
  USING (
    id = auth.uid()          -- Players can update their own profile
    OR public.is_gm(household_id)
  );
```

- **Mechanism**: a `USING` clause restricts *which rows* can be updated, not *which columns*. This policy has no `WITH CHECK` and no column restriction, so a player who can update their own row can set any column on it. The columns that matter are `xp_total`, `xp_available`, `gold`, `level`, `role` and `household_id`.
- **Why it is critical**: `is_gm()` checks `profiles.role`. A child who sets `role = 'gm'` on their own row becomes a GM for their household, and can then approve their own chores, create rewards for themselves and delete siblings. Setting `household_id` to another family's id moves them into that family.
- **Not covered by any later migration I read.** I read 002, 004, 007, 008, 014, 015, 016, 019, 022, 023, 026 and 027. None changes `profiles_update`. I did not read 003, 005, 006, 009 to 013, 017, 018, 020, 021, 024 or 025, so a change in one of those is not ruled out. The later triggers are `SECURITY DEFINER` and do not change this policy.
- **Verify**: in the Supabase SQL editor, as a player's JWT (or with `SET ROLE authenticated` and `request.jwt.claims` set to a player), run `UPDATE profiles SET gold = 99999 WHERE id = auth.uid();` in a transaction, then roll back. If it updates a row, the finding is confirmed. Also check `select polname, polcmd, qual, with_check from pg_policies where tablename = 'profiles';`. If `with_check` is null for `UPDATE` and the policy is as above, it is confirmed by the schema alone.
- **Fix**: keep the self-update policy for the columns a child should edit (`display_name`, `avatar_config`, `avatar_class`), and remove it for the rest. Postgres column-level privileges are the clean tool: `REVOKE UPDATE ON profiles FROM authenticated; GRANT UPDATE (display_name, avatar_config, avatar_class) ON profiles TO authenticated;`, then a `WITH CHECK` that `role` and `household_id` are unchanged for non-GM updates. GMs need a separate, narrower path for changing another profile (for example, a server route that uses the service role and checks the caller).
- **Test**: as a player, attempt to update `xp_total`, `gold`, `role`, `household_id` and `level`. Each must fail. As a GM, updating a child's `display_name` must succeed.

### S2. Players can insert chore completions that award themselves XP, unless migration 026 is applied

- **Where**: `001` policy `chore_completions_insert` allows any player to insert a row for themselves with any `xp_awarded` and `gold_awarded` (those columns are not constrained). The AFTER UPDATE trigger `handle_chore_verified` awards whatever `xp_awarded` the row carries, when the GM verifies it.
- **Mitigation present**: `/api/chores/approve` re-reads `xp_reward` and `gold_reward` from the parent chore and writes them on UPDATE, so a forged INSERT value is overwritten at approval time. This holds only for the approve route. Any other path that sets `verified = true` (a direct client update by a GM, a future route) trusts the stored value.
- **Also**: the insert itself is allowed, so a forged row sits in the GM's pending queue with inflated figures that the GM sees. Whether the approval route is the only way a row is verified is worth confirming.
- **Unapplied fix**: `026_enforce_chore_completion_rewards.sql` is a `BEFORE INSERT` trigger that overwrites `xp_awarded` and `gold_awarded` from the parent chore. Its own header says: **"NOT YET APPLIED to any live database."**
- **Verify**: `select tgname from pg_trigger where tgname = 'trg_enforce_chore_completion_rewards';` returns no rows if it is not applied.
- **Fix**: apply 026. Then, better, remove the reward columns from client writes entirely: the INSERT policy should not allow setting them, and the trigger derives them. The trigger is a backstop; the durable fix is "the client cannot choose the number".
- **Test**: as a player, insert a completion with `xp_awarded = 9999` for a real chore; the stored row must carry the chore's `xp_reward`. Insert against a chore from another household; it must be rejected.

### S3. Players can insert Academy scores that award XP, unless migration 027 is applied and the insert path is closed

- **Where**: `001` policy `edu_completions_insert` lets a player insert `score` and `xp_awarded` for themselves. `handle_edu_completed` (AFTER INSERT) awards `NEW.xp_awarded` and deals boss damage equal to it, immediately, with no verification step.
- **Mitigation present**: `/api/edu/submit` (live in code) checks the answer against the stored answer key and derives score and XP server-side.
- **Gap**: the direct INSERT policy still exists. A player who calls the Supabase REST API with their own token can bypass the route entirely and write any score and XP. `027` caps XP at the challenge's `xp_reward` and forces 0 when `score ≠ 1`, but it does **not** check correctness: a player can still claim a correct answer to a question they never saw.
- **Unapplied**: `027` header says **"NOT YET APPLIED to any live database."**
- **Verify**: `select tgname from pg_trigger where tgname = 'trg_enforce_edu_completion_rewards';`. Then test the bypass: with a player's session, `insert into edu_completions (household_id, challenge_id, player_id, score, xp_awarded) values (...)` for any active challenge.
- **Fix**: remove `INSERT` from `authenticated` on `edu_completions` (and `chore_completions`), and make `/api/edu/submit` the only writer, using the service role after it has checked the answer. Apply 027 in the meantime. Note that 027 itself says the complete fix is a "follow-up RLS change".
- **Test**: a direct REST insert into `edu_completions` as a player must be refused. A submit through `/api/edu/submit` with the wrong answer must award zero XP.

### S4. The two-household boundary is enforced only by RLS and has no test

- **Where**: every household-scoped table's policies use `household_id = public.get_my_household_id()`, and several triggers and functions are `SECURITY DEFINER`, which bypasses RLS.
- **Mechanism to check**: `SECURITY DEFINER` functions run with the owner's privileges. `handle_chore_verified` and `handle_edu_completed` take `NEW.household_id` from the row and use it; they are only safe if that row was itself inserted by someone allowed to insert it. S2 and S3 are exactly this issue.
- **Also**: `deal_boss_damage` (001) checks `household_id = get_my_household_id()`, which is correct. Its later version in 023 does the same. Good.
- **Also**: `/api/auth/create-child` uses the service-role client and takes `householdId` from the GM's profile (`profile!.household_id`), which is correct because `verifyGm()` reads it from the authenticated user. No cross-household path is visible in that route.
- **Gap**: there is no automated test that a session in household A cannot read, insert, update or delete a row in household B on any table. The PROJECT_PLAN lists it as the last manual checklist item. This is the most important test the project does not have.
- **Fix**: write the test in `06-testing-and-ci.md` (T1). It runs against a local Supabase, creates two households with a GM and a child in each, and asserts every table in both directions.

## High

### S5. Child login uses a predictable internal email, and child accounts are auto-confirmed

- **Where**: `src/app/api/auth/create-child/route.ts`: `const email = `${username}@${householdId}.questforge.local``; `email_confirm: true`.
- **Assessment**: this is a reasonable design for an app with no child email addresses, and the route is careful: it checks uniqueness, rolls back the auth user on profile failure, and returns generic messages. The residual risks are: the household id is a UUID so the email is not guessable from the username alone, but the username is globally `UNIQUE`, so a child's login identifier is still discoverable through `/api/auth/lookup-username`. Check that route's response for enumeration.
- **Verify**: call `lookup-username` with a known and an unknown username and compare the responses and timing. If they differ, it is an enumeration oracle for child usernames.
- **Fix**: return the same response for known and unknown usernames, and apply the existing rate limiter to it.

### S6. Child passwords have a six-character minimum

- **Where**: `CreateChildSchema.password` `min(6)`.
- **Assessment**: for an account that a child types on a shared tablet, six characters is weak, and the password is set by the parent. A parent should not be the only party who knows a child's login if the child wants privacy from a sibling; this is a product decision, not a bug.
- **Fix**: raise to eight, and show the strength to the GM. Also provide a reset path that is not "the parent sets a new one silently" — the PATCH route already does that, which is fine for this family model.

### S7. The AI endpoints are reachable without a household check at the route level (downgraded after verification: the flavor route checks its own session)

- **Where**: `src/middleware.ts`, `HOUSEHOLD_API_PREFIXES = ['/api/chores', '/api/story', '/api/loot', '/api/gm', '/api/edu']`. `/api/quests/` is **not** in the list.
- **Verified**: `src/app/api/quests/flavor/route.ts:28` calls `supabase.auth.getUser()` and returns 401 when there is no user, so the route is **not** an unauthenticated open proxy to the AI quota. The original concern is refuted; the severity drops from Medium to Low.
- **Residual gap**: middleware and handler checks disagree. The prefix list is the defense-in-depth layer, and right now a new AI route under `/api/quests/` would not inherit the household gate a developer expects from the middleware. Middleware is not a substitute for a check in the handler, and a handler check is not a substitute for the list either — they should agree.
- **Fix**: add `/api/quests` to `HOUSEHOLD_API_PREFIXES` so the two layers agree, and keep the in-handler `getUser()` in the flavor route.

### S8. The rate limiter for AI calls is global, not per household

- **Where**: `increment_api_usage(p_date)` (015) keys only on the date. `api_usage` has one row per day.
- **Assessment**: one family that generates many challenges uses the quota for every family. That is a fairness and cost problem, and with the free Gemini tier (1,500 requests/day, per the PROJECT_PLAN) it is the first thing that will fail for everyone at once.
- **Fix**: key the counter on `(date, household_id)` for user-triggered generation, keep a global cap as a circuit breaker.

## Medium

### S9. Several triggers swallow failures silently

- **Where**: `handle_chore_verified` and `handle_edu_completed` have no exception handling. That is correct: a failure should roll back the approval rather than leave XP awarded and boss damage missing. `/api/chores/approve` maps an `updateError` to a generic 500 and logs it, which is adequate.
- **Where it is not adequate**: `/api/loot/purchase` and `purchase_reward` return a generic message for an RPC error, and `errorMonitoring` logs it. Good. But `/api/auth/create-child`'s rollback path (`await admin.auth.admin.deleteUser(newUserId)`) does not check the result. If the delete fails, an orphan auth user remains, and the username can never be re-used.
- **Fix**: check and log the rollback result; surface an orphan to the GM.

### S10. `deal_boss_damage` is still callable by any authenticated user

- **Where**: `001` created it `SECURITY DEFINER` with `GRANT EXECUTE` at the default (to `PUBLIC`). It checks `household_id = get_my_household_id()`, so a player can call it for their own household's chapter with any damage value.
- **Assessment**: the function is not called from the app's shown routes (the damage path is the triggers), but a player can call it directly through the REST `rpc` endpoint and damage the family's boss by any amount.
- **Verify**: `select grantee, privilege_type from information_schema.routine_privileges where routine_name = 'deal_boss_damage';`
- **Fix**: `REVOKE EXECUTE ON FUNCTION deal_boss_damage(uuid, int) FROM PUBLIC, authenticated;` If the app needs it, route it through a server action.

### S11. `purchase_loot_item` and `purchase_reward` are both `SECURITY DEFINER` and take `p_player_id` as a parameter

- **Where**: 016 and 023. Both accept `p_player_id`.
- **Assessment**: the functions do not check `p_player_id = auth.uid()`. The route passes `user.id`, so the app is correct, but any authenticated user can call the RPC directly with another player's id and spend that player's XP and gold.
- **Verify**: call `rpc('purchase_reward', {p_player_id: '<another player id>', p_reward_id: '<a reward>'})` with a different session.
- **Fix**: add `IF p_player_id IS DISTINCT FROM auth.uid() THEN RAISE ...` at the top of both, or drop the parameter and use `auth.uid()` inside. This is a clear, small fix with a large effect.

### S12. The `invite-gm` and `signup-gm` routes are unreviewed in this set

- **Where**: `src/app/api/auth/invite-gm/route.ts` (4.2 KB), `signup-gm/route.ts` (4.8 KB).
- **Assessment**: these create GM accounts. A GM is the highest privilege in the app (S1 makes it a path to everything). They were not read in full for this plan.
- **Fix**: read both before any other change in this area. Confirm that an invite cannot be redeemed into a household the inviter does not control, and that an invite cannot be used to promote an existing child.

## Low

### S13. Secrets and identity in the repository

- `.swarm/evidence/` contains a `secretscan` result that says "0 findings, 4 files scanned". It does not show that the repository was scanned for secrets.
- Several `.swarm/` lock files have names that base64-decode to `/Users/spkoehl/Documents/OpenCode/quest-forge/...`. This is a local path containing the maintainer's username. It is not a credential, but it is an unneeded disclosure. See `04-repository-hygiene.md`.
- The Codeberg mirror workflow writes `CB_TOKEN` into `/tmp/git-creds` and runs `git credential approve`. That is a reasonable pattern on a GitHub-hosted runner, which is destroyed after the job. The mirror is scoped to the owner. Low risk, but the `git push --force --all` in the mirror will overwrite the Codeberg copy on every push; confirm that is intended.

### S14. `NEXT_PUBLIC_SUPABASE_ANON_KEY` is the only key the browser needs, and that is correct

No change needed, but the security model depends on RLS being correct (S1 to S4). Anyone with the anon key can call the REST API directly, so **every policy is a public API**. That is the frame for reviewing them.

## What is correct and should be kept

- Every household-scoped table has RLS enabled. (`001` enables it on all twelve.)
- `get_my_household_id()` and `is_gm()` are `STABLE SECURITY DEFINER` helpers, used consistently.
- The middleware refuses household APIs to users without a profile.
- The approve route's second `.eq('verified', false)` closes a double-approval race.
- `purchase_reward` locks the player row `FOR UPDATE`.
- The `create-child` route is the only place the service-role key is used, and the caller is verified as GM first.
- Input is validated with Zod at every route read in this set.

## The order to fix these

1. **Verify S1 against the live database.** If the self-update policy is live, it is the most urgent item in the repository. It is a one-line verification.
2. **Apply or retire 026 and 027** (S2, S3), and close the direct INSERT path for completions.
3. **Revoke `deal_boss_damage` and fix the RPC identity check** (S10, S11). Both are one-line database changes.
4. **Write the isolation test** (S4) before any further policy change, so the next change is checked.
5. Read `invite-gm` and `signup-gm` (S12), then fix S5 to S9 in that order.
