# DB State — Wave 0 record

Recorded 2026-12-08 by reading the live Supabase project `zlbuaavdncqjujcgolzp`
through the Management API (migration list + SQL query endpoint). This is the
written record `05-roadmap.md` Wave 0 asks for. It reflects the state *after*
the Wave 1 fixes in `028_close_profiles_self_update.sql` were applied the same
day; the "verified live" findings were the pre-fix state.

## Migrations: repo vs live

| Migration | In repo | Recorded as applied | Actually applied |
|---|---|---|---|
| 001–023 | yes | yes | yes |
| 019b_add_new_subjects | yes | **no** | effectively yes — the live `subject_type` enum already contains `general_knowledge` and `life_skills` |
| 024_narrative_milestones | yes | no | **effectively yes** — `lore_milestones` exists live (app code uses it in `NarrativeEditor.tsx`), applied outside the CLI |
| 025_fix_story_chapters_content_seq | yes | no | **no** until 2026-12-08 — `sequence_order` had no DEFAULT live while `StoryDashboard` depends on it; 025 has now been applied (default verified 0) |
| 026_enforce_chore_completion_rewards | yes | no | **yes** — `trg_enforce_chore_completion_rewards` + `enforce_chore_completion_rewards()` are live, applied outside the CLI |
| 027_enforce_edu_completion_rewards | yes | no | **yes** — `trg_enforce_edu_completion_rewards` + `enforce_edu_completion_rewards()` are live, applied outside the CLI |

The recorded migration list understates the database: at least 026/027 were
applied by hand. `supabase migration list` cannot be trusted as the source of
truth here; verify by querying `pg_trigger`/`pg_proc` instead. Nobody applied
a migration named 019b, yet its enum values are live, so some earlier ad-hoc
SQL is not recorded at all.

## Security findings, verified live (before 028)

- **S1 — confirmed live (incident, fixed 2026-12-08).** `pg_policies`
  showed `profiles_update` = `(id = auth.uid()) OR is_gm(household_id)` with
  `with_check` NULL. Any player could set their own `xp_total`, `xp_available`,
  `gold`, `level`, `role` or `household_id` through the REST API.
- **S2 — backstop live, policy gap remains.** The 026 trigger is live, so
  forged `xp_awarded` values are overwritten on insert. The
  `chore_completions_insert` policy still allows clients to insert rows;
  closing that path (server-route-only writes) is still on the roadmap.
- **S3 — backstop live, direct-insert gap remains.** The 027 trigger is live.
  The `/api/edu/submit` route derives XP server-side. A player can still
  insert a row with `score = 1` for a challenge they never saw and earn the
  challenge's full XP; closing the INSERT policy remains on the roadmap.
- **S10 — confirmed live (fixed 2026-12-08).** `deal_boss_damage` EXECUTE was
  granted to PUBLIC, anon and authenticated. It now grants only to the
  function owner and `service_role`.
- **S11 — confirmed live (fixed 2026-12-08).** `purchase_reward(uuid, uuid)`
  contained no `auth.uid()` check; any authenticated user could spend another
  player's XP and gold by passing their `p_player_id`. The function now
  returns `{'error': 'Not your profile'}` when `p_player_id` differs from
  `auth.uid()`. `purchase_loot_item` does not exist live (dropped by 023).

## Applied 2026-12-09

`029_per_household_ai_quota.sql` — per-household daily AI counter
(`household_api_usage` table + two SECURITY DEFINER RPCs that verify the
caller's own household). The global 015 counter stays as the circuit
breaker; the per-household limit lives in `HOUSEHOLD_AI_DAILY_LIMIT`
(default 100) in `src/lib/ai/rate-limiter.ts`. Wired into the five
user-triggered AI routes (edu/generate, quests/flavor, story/generate,
story/advance-week, story/generate-opening).

## Applied 2026-12-08

`028_close_profiles_self_update.sql` — three non-destructive statements:

1. `REVOKE UPDATE ON public.profiles FROM authenticated;`
   `GRANT UPDATE (display_name, avatar_config, avatar_class) ON public.profiles TO authenticated;`
   Client writers covered: character creator (`avatar_config`, `avatar_class`),
   GM rename on `/dashboard/players` (`display_name`). All other profile
   writes go through service role or SECURITY DEFINER triggers, which are
   unaffected.
2. `REVOKE EXECUTE ON FUNCTION deal_boss_damage(uuid, integer) FROM PUBLIC, anon, authenticated;`
3. `CREATE OR REPLACE FUNCTION purchase_reward` — live definition reproduced
   from `pg_get_functiondef` with an identity guard added.

## Follow-ups this record creates

- Audit which other ad-hoc SQL exists on the project but in no migration file
  (the 019b-style gap). Compare `pg_proc`/`pg_trigger`/`pg_policies` against
  the repo before trusting a fresh-clone migration replay (T6).
- Decide whether 024/025 should be applied or retired.
- The recorded migration list can never be reconciled for 026/027 without
  inserting fake records; `docs/DB_STATE.md` is the source of truth instead.
