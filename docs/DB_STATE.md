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

## Applied by 2026-12-10 (verified live via the Management API)

Migrations 028–033 are all applied and now tracked in
`supabase_migrations.schema_migrations` (028 close_profiles_self_update,
029 per_household_ai_quota, 030 per_week_boss_art, 031
one_xp_per_academy_question, 032 rejection_reasons, 033 xp_ledger). The
tracked history no longer understates the database for these.

- **033 xp_ledger** — applied live 2026-12-10 (via the Management API
  migration endpoint) and reconciled against the balances per the
  migration's own checks: 9 backfilled rows (8 academy + 1 chore), zero
  missing ledger rows for verified chores / XP-earning Academy answers /
  priced redemptions, and every profile's `xp_total`, `xp_available` and
  `gold` matches its ledger sums exactly. RLS carries only the
  household-scoped SELECT policy; no write policies by design. All three
  award functions (`handle_chore_verified`, `handle_edu_completed`,
  `purchase_reward`) write ledger rows live, triggers still attached.
  Known header caveats hold: pre-023 redemptions with NULL costs cannot
  be reconstructed (none exist yet — gold sums match), backfilled chore
  rows have `created_by` NULL. The GM clawback/reversal writer is still
  unimplemented and must go through a SECURITY DEFINER function, never a
  browser-client insert.

- **032 rejection_reasons** — verified live 2026-12-10: `chore_completions`
  has `rejected_at timestamptz` / `reject_reason text` / `rejected_by uuid`,
  all nullable, with FK `chore_completions_rejected_by_fkey` →
  `profiles(id) ON DELETE SET NULL`, and the three column comments match the
  migration file verbatim. Still to verify in the running app (manual,
  needs real GM/child accounts): reject with a reason, the reason shows on
  the player's quest card, the approval queue excludes the rejected row,
  and approve of the same row is refused.
- **030 per_week_boss_art** — applied live: 104 of 106 `story_chapters`
  rows carry a `boss_sprite_config.image` path (52 distinct paths under
  `/images/bosses/`). 51 of the 52 paths exist in `public/images/bosses/`
  on main; the last one (`theembersquestion.webp`) only existed as the
  alias `embersquestion.webp` and is renamed to the DB's name in this PR.
  Boss art for most chapters is still placeholder-to-be-generated (see the
  generation kit added in the boss-art overhaul commits).
- **024 narrative_milestones** — applied outside the CLI, intentionally
  left that way: the live `lore_milestones` table predates CLI tracking and
  the repo's 024 edit (idempotency fix, #47) only makes the file safe to
  replay. An empty-database replay of every recorded migration runs in CI
  on each PR (the isolation job's `db reset`), which is the practical
  proof the replay works; the "Supabase Preview" check stays skipped until
  a preview-branch integration is configured.

## Follow-ups this record creates

- Audit which other ad-hoc SQL exists on the project but in no migration file
  (the 019b-style gap). Compare `pg_proc`/`pg_trigger`/`pg_policies` against
  the repo before trusting a fresh-clone migration replay (T6).
- The recorded migration list can never be reconciled for 026/027 without
  inserting fake records; `docs/DB_STATE.md` is the source of truth instead.
