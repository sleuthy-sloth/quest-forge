# 01 — Current State Audit

Verified against tree `92b3c4e` on `main`. Read from source. Nothing executed.

## Stack, as the code has it

| Layer | What the code shows |
|---|---|
| Framework | Next.js 16 (`next: ^16.4.5`), App Router, React 19 |
| Styling | Tailwind 3.4, custom palette in `tailwind.config.ts`, 24 KB of `globals.css` |
| State | Zustand (`useQuestStore`, `useAudioStore`), hooks per domain |
| Data | Supabase: Postgres, Auth, Realtime, RLS |
| AI | `src/lib/ai/` — client, flavour, edu, story, parse, rate-limiter |
| Tests | Vitest (unit), Testing Library, Playwright (e2e) |
| Deploy | Vercel |

Note the README says OpenRouter (`Gemma free primary`, `openrouter/free` fallback) while `docs/PROJECT_PLAN.md` says Gemini Flash throughout. The code has its own client in `src/lib/ai/client.ts`. The two documents disagree; only one reflects the code. See `03-claim-vs-reality.md`.

## Route inventory

**Pages (App Router)**

- `/` — landing (`LandingClient.tsx`, 8.5 KB)
- `/login`, `/signup`, `/forgot-password`, `/reset-password` — auth. All four are large (19–29 KB each).
- `/dashboard` — GM overview; plus `/chores`, `/loot`, `/players`, `/progress`, `/story`, `/approvals`, `/redemptions`, `/settings`, `/settings/about`
- `/play` — player hub; plus `/quests`, `/loot`, `/boss`, `/story`, `/world`, `/profile`, `/create-character`, `/academy` and eight academy sub-pages
- Error and loading boundaries on essentially every segment, which is good discipline and unusual at this size.

**API routes (20 files)**

`/api/auth/` — `create-child`, `invite-gm`, `signup-gm`, `lookup-username`, `signout`, `update-password`
`/api/chores/` — `route.ts` (8.9 KB), `approve`, `reject`, `flavor`
`/api/edu/` — `challenges`, `generate`, `submit`
`/api/gm/` — `household`
`/api/loot/` — `purchase`
`/api/quests/` — `flavor`
`/api/story/` — `advance-week`, `chapters`, `deeds`, `generate`, `generate-opening`
`/api/admin/` — `seed-story`
`/api/health`

## Schema

27 migration files, `001` through `027`. The 001 schema defines:

**Tables**: `households`, `profiles`, `chores`, `chore_completions`, `edu_challenges`, `edu_completions`, `loot_store_items`, `purchases`, `story_chapters`, `story_progress`, `inventory`, `api_usage`.

**Enums**: `user_role`, `recurrence_type`, `difficulty_type`, `subject_type`, `age_tier_type`, `challenge_type`, `loot_category`, `item_type`. (`monthly` added to `recurrence_type` in 002.)

**Functions**: `get_my_household_id()`, `is_gm(hid)`, `deal_boss_damage()`, `handle_chore_verified()`, `handle_edu_completed()`, `recalculate_level()`, and later `purchase_loot_item()` (016), `purchase_reward()` (023).

**Triggers**: `on_chore_verified`, `on_edu_completed`, `on_xp_change`, plus the 026/027 reward-enforcement triggers.

**Design worth noting**: `profiles.id` references `auth.users(id) ON DELETE CASCADE`, `username` is globally `UNIQUE`, and level is derived by a `BEFORE UPDATE OF xp_total` trigger using `threshold(N) = 50·N·(N+1)/2` capped at 100.

Migration trajectory is visible and mostly healthy: 004 fixes a chore trigger, 008 fixes an RLS circular dependency at signup (a genuinely subtle bug — `get_my_household_id()` returns NULL before the profile exists, so the household SELECT was denied), 015 makes the rate limiter atomic, 016 makes purchase atomic, 019–022 fix boss-defeat semantics, 023 reconciles duplicate reward models, 026–027 close reward forgery.

**Two migrations are explicitly unapplied.** Both 026 and 027 carry a header saying they were written 2026-12-06 and have **not been run against the Supabase project**, because there was no database access from the environment that wrote them. Until they are applied, the holes they describe are open.

**Migration 023 is destructive** and inside a `DO $$ … END $$` block: it drops `purchases`, `loot_store_items` and `player_inventory` `CASCADE`, and drops `purchase_loot_item`. Any code path still referencing those tables fails after it runs.

## Seed and content

- `seeds/` — ten JSON question banks (`history`, `logic`, `math`, `reading`, `science`, `vocab` × junior/senior), 26–60 KB each.
- `supabase/migrations/010_seed_edu_challenges.sql` (443 KB) and `020` (209 KB) seed these into `edu_challenges`.
- `src/lore/` — `world.json`, `chapters.json`, `bosses.json`, `classes.json`.
- `public/images/` — roughly 60 PNGs at 550 KB–1.5 MB each: backgrounds, bosses, lore art, portraits, UI, icons, walkthrough screenshots. Many are duplicated (e.g. `intro_elder.png` and `walkthrough/gm_1.png` share the same blob SHA).

## Tests

Unit tests (Vitest) in `__tests__` directories: `src/lib/` (8 files), `src/lib/ai/` (2), `src/lib/api/` (5), `src/lib/sprites/` (1), `src/store/` (1), `src/components/qf/__tests__` (1), `src/components/ui/__tests__` (1).

Playwright e2e: `e2e/golden-path.spec.ts` (7.8 KB), `e2e/story-progression.spec.ts` (6.3 KB).

The last commit message states **221 tests total**. That is a lot, and the covered areas are the right ones: rate limiting, CSRF, body limits, sanitisation, XP maths, purchase, edu submit, palette, particles.

**What is not tested at all**: the RLS policies, the reward triggers, `purchase_reward`, and cross-household isolation. Those are the four things where a bug is silent and severe.

## CI

`.github/workflows/ci.yml` — one job on `ubuntu-latest`: checkout, Node 20 with npm cache, `npm ci`, `lint`, `type-check`, `build` (with Supabase URL and anon key from secrets), `test`. **Playwright is not run in CI** despite being installed and configured.

Latest run on `92b3c4e`: **success**. (From the GitHub Actions API.)

Two mirror workflows exist: `mirror.yml` and `mirror-codeberg.yml`, both pushing to Codeberg. On the last commit, `mirror-codeberg.yml` **succeeded** and `mirror.yml` **failed**. Both are scoped with `if: github.repository_owner == 'sleuthy-sloth'`.

## Committed working material

This is a significant part of the repository and needs a decision, covered in `04-repository-hygiene.md`.

- `.swarm/` — plan, ledger, 152 KB repo-graph, 95 KB curator summary, 78 KB session state, 50 KB shell audit log, **`swarm.db` (SQLite) with `swarm.db-shm` and `swarm.db-wal`**, dozens of duplicate `… 2.json` files, and lock files whose *names* are base64-encoded absolute paths such as `L1VzZXJzL3Nwa29laGwv...` which decode to `/Users/spkoehl/Documents/OpenCode/quest-forge/...`.
- `.swarm/evidence/` — includes a secretscan result claiming "0 findings, 4 files scanned" against a repo of hundreds of files, and several SBOMs over 100 KB each.
- `.claude/settings.local.json` (2.7 KB) — local agent settings, committed.
- `CLAUDE.md` (24 KB), `MASTER_BUILD_PLAYBOOK.md` (55 KB), `docs/superpowers/` (seven plan/spec pairs totalling over 300 KB), `docs/GAME_DESIGN_DOC.md`, `docs/LORE_CODEX.md`, `docs/ART_PIPELINE.md`, `docs/BACKUP.md`.

Some of this is genuinely valuable design documentation. Most of it is agent working state that should not be in a public repo.

## Summary judgement

A working, unusually complete consumer app with a sound architecture, a real design system, and a test suite that covers most of the boring-but-important plumbing. Its weakness is concentrated exactly where a family app cannot afford it: the database's trust boundary with the client, verified only by hand, with two fixes written and not applied, and no automated proof that one household cannot see another.
