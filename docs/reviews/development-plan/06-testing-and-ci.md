# 06 — Testing and CI

## What exists

- **Unit tests** (Vitest, `npm run test`): about 221 by the last commit message, covering the rate limiter, CSRF, body limits, sanitisation, XP maths, palette, particles, pixel badge and progress maths, purchase, edu submit, the sprite compositor, the quest store, and the XP bar component.
- **End-to-end** (Playwright, `e2e/`): `golden-path.spec.ts` and `story-progression.spec.ts`. Written and configured, but **not run in CI**.
- **CI** (`.github/workflows/ci.yml`): one job. `npm ci`, `lint`, `type-check`, `build` (with two Supabase secrets), `test`.

## What is missing, in order of importance

### T1. The two-household isolation test (missing, critical)

Nothing automated proves that household A cannot see or change household B. The policies are the only protection (S4). This test creates two complete households against a local Supabase and checks both directions.

Setup: start Supabase locally in CI (`supabase start`), apply all migrations in order, create:

- Household A: a GM, a child, a chore, a loot item, a story chapter.
- Household B: the same.

Then, as each user (using their own JWT, through the REST API, not the app code), assert:

| Table | Read other household | Insert into other household | Update other household | Delete other household |
|---|---|---|---|---|
| `profiles` | 0 rows | refused | refused | refused |
| `chores` | 0 rows | refused | refused | refused |
| `chore_completions` | 0 rows | refused | refused | refused |
| `edu_completions` | 0 rows | refused | refused | refused |
| `loot_store_items` | 0 rows | refused | refused | refused |
| `purchases` / `redemptions` | 0 rows | refused | refused | refused |
| `story_chapters` | 0 rows | refused | refused | refused |
| `story_progress` | 0 rows | refused | refused | refused |
| `inventory` | 0 rows | refused | refused | refused |
| `quests` | 0 rows | refused | refused | refused |
| `households` | 0 rows | refused | refused | refused |

Plus: the `rpc` calls `purchase_reward`, `deal_boss_damage` and `increment_api_usage` with another household's ids must fail or do nothing.

**Done when**: the test runs in CI and fails when one `household_id` filter is removed from one policy in a scratch branch.

### T2. The privilege test (missing, critical)

As a child, against the live policy set:

- `update profiles set xp_total = 99999 where id = auth.uid()` — refused.
- `update profiles set gold = 99999 ...` — refused.
- `update profiles set role = 'gm' ...` — refused.
- `update profiles set household_id = '<other>' ...` — refused.
- `update profiles set display_name = 'Sam' ...` — allowed.
- `insert into chore_completions (...) values (...)` — refused once Wave 1 item 2 is done.
- `insert into edu_completions (...) values (...)` — refused once Wave 1 item 2 is done.

This test is what makes S1 stay fixed.

### T3. The RPC identity and revocation test (missing, high)

- `rpc('purchase_reward', {p_player_id: <other player>, ...})` — refused.
- `rpc('deal_boss_damage', ...)` as a player — refused (permission denied).

### T4. The reward-economy test (missing, high)

- A forged `xp_awarded` on an INSERT is overwritten to the chore's real value (026).
- An Academy submit with a wrong answer awards zero XP (`/api/edu/submit`).
- Approving a completion is idempotent: approving twice awards once (the route's `.eq('verified', false)` guard).
- Approving the last chore of the day with a boss at 1 HP defeats the boss, and approving while other chores are open caps damage at 1 HP (migrations 019 and 022). This logic is subtle and has been changed four times; it needs a test before a fifth.

### T5. Playwright in CI (configured, not run, high value)

Add a job that starts the dev server against a local Supabase and runs `golden-path.spec.ts`. The golden path is already written; running it is the cheap win.

### T6. Migration replay (missing, medium)

The migrations are ordered and several depend on earlier state (023 renames columns that 007 created, and drops tables). A CI job that applies all migrations to an empty database catches any that fail when run from scratch. Today nothing does this, so a migration that works on the author's database and fails on a fresh one would go unnoticed until a second family tried to set up.

### T7. Trigger regression tests (missing, medium)

`handle_chore_verified`, `handle_edu_completed` and `recalculate_level` have been rewritten repeatedly. A table of inputs and expected XP, gold, boss HP and level, run against a local database, would catch a regression in the reward economy, which is the part families notice first.

## CI changes, in order

1. **Add a Supabase job** that starts a local stack, applies migrations from empty, and runs T1 to T4 and T6.
2. **Add Playwright** (T5) as a separate job, using the same local stack.
3. **Keep the existing job** as the fast path: lint, type-check, unit tests, build.
4. **Make the isolation job required** for merge to `main`.
5. **Pin Node** to the version in `package.json` `engines` if one exists, or to 20 as the workflow does now; the workflow currently says `'20'` while CLAUDE.md may say otherwise. Check before pinning.
6. **Secrets in the build job**: the build needs `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The isolation job should use the local stack's keys, never the production project's. Make this explicit in the workflow, so a future edit cannot point the tests at production.

## What must block a merge

- Lint, type-check, build, unit tests (existing).
- Isolation and privilege tests (T1, T2, T3) — new, and the most important.
- Migration replay from empty (T6).
- Playwright golden path (T5), once it is green on `main`.

## What should not block

- Coverage percentage.
- Bundle size (report, then gate later).
- `npm audit` findings below `high` (report).

## A note on the test data

The isolation and reward tests need seeded households. Do not seed them from the production question bank: it is 600+ rows and slow. Seed a minimal fixture (two households, two challenges, one chore, one chapter) in `supabase/tests/fixtures.sql`, and keep the question bank out of the test path.
