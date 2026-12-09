# 03 — Claim vs Reality

Each row takes a claim from the README, `CLAUDE.md`, `docs/PROJECT_PLAN.md` or `.swarm/plan.md` and checks it against the code and migrations at `92b3c4e`. Status:

- **Holds**: the code does what the claim says.
- **Partial**: some of it exists.
- **Not held**: the code does something else, or nothing.
- **Unverified**: depends on the live database, which this review could not reach.

## Claims in the README

| # | Claim | Status | Evidence |
|---|---|---|---|
| 1 | "Do the dishes? That's a side quest — +50 XP." | Holds | `chores` has `xp_reward`; quest creation in `ChoreCreator.tsx` (24 KB) takes it |
| 2 | "Finish that online course? That's a main story chapter." | Partial | Story chapters exist (`story_chapters`), but nothing maps a real-world goal to a chapter. Chapters are generated per week, not per goal. |
| 3 | "Hit the gym three times this week? You just cleared a dungeon." | Partial | Quests with `is_boss` (migration 007) provide a boss; no weekly-count mechanic exists |
| 4 | "Unlock rewards — In-game items, character upgrades, new areas." | Partial | Loot store and inventory exist. "New areas" are not implemented as a mechanic; `src/app/play/world` exists but is a codex view. |
| 5 | "I built this with AI agents." | Holds | `.swarm/`, `.claude/`, `CLAUDE.md`, `MASTER_BUILD_PLAYBOOK.md` are all present. The README is honest about it. |
| 6 | "It's a proof of concept that works and that I actually use." | Holds, with a caveat | Suggested by 221 tests and the golden-path e2e test. The caveat is that the only household tested is the author's. |
| 7 | Tech stack: Next.js 16, React 19, Tailwind 3.4, Zustand + Supabase Realtime, Supabase, OpenRouter, Vercel | Holds | `package.json`: `next ^16.4.5`, `react ^19.2.5`, `tailwindcss ^3.4.1`, `zustand ^5.0.12`. `src/lib/ai/client.ts` is OpenRouter-shaped. |
| 8 | "Live: quest-forge-sable.vercel.app" | Unverified | Not fetched in this review |
| 9 | License: CC BY-NC 4.0 | Holds in LICENSE, with a caveat | The repo has a `LICENSE` file (797 bytes), but its content was not compared with the CC text in this review. `CREDITS.md` lists art licences. See the note on NC and commercial use in `08-risks-decisions.md`. |
| 10 | "Getting Started: npm install, npm run dev" | Partial | `package.json` scripts exist. Running it needs `.env` values that `.env.example` describes; a new contributor also needs a Supabase project and migrations applied in order, which the README does not say. |

## Claims in `docs/PROJECT_PLAN.md`

| # | Claim | Status | Evidence |
|---|---|---|---|
| 11 | "Create a new Next.js 14 project" | Not held (historically true, now stale) | `package.json` is Next 16. The plan is an instruction log for a past build, not a current spec. |
| 12 | Step 1.6: "GitHub Actions CI ... runs on every pull request" | Holds | `ci.yml` triggers on `pull_request` for `main`. Note the plan asked for "catches TypeScript errors": `type-check` runs. |
| 13 | Step 2.5: "Supabase Realtime... without refresh" | Partial | `003_enable_realtime.sql` and `017_enable_realtime_chores.sql` add tables to the publication. The client subscription code was not read in full. |
| 14 | Step 3.2: "Export a function to extract a static PNG from the canvas" | Holds | `SpriteCanvas.tsx` (2.1 KB) is small; the compositor (`src/lib/sprites/compositor.ts`, 24 KB) does the work |
| 15 | Step 3.4: "Daily quests show a reset timer" | Unverified | Not searched for in this review |
| 16 | Step 5.2: "Seed the edu_challenges table with at least 50 questions per subject per age tier... 600 questions minimum" | Holds, and exceeds | The seed files total far more than 600. `010` is 443 KB and `020` is 209 KB. |
| 17 | Step 5.7: "Build /api/edu/generate... store generated questions for reuse" | Holds | `src/app/api/edu/generate/route.ts` (6 KB) exists; the rate limiter is called from `src/lib/ai/` |
| 18 | Step 6.3: "Use a Supabase database function (RPC) for atomic HP updates to prevent race conditions" | Holds | `deal_boss_damage` is an RPC; the damage path in practice is the triggers, which run in the same transaction as the approve UPDATE. The atomicity claim is right; the function is not the path used. |
| 19 | Step 6.6: "If the household has exhausted the 52-week boss pool, use Gemini to generate a new boss" | Unverified | Not searched for in this review |
| 20 | Step 8.4 checklist: "A second family can sign up and sees ONLY their own data" | **Not held as a test; unverified as behaviour** | No automated test exists. The policies make it likely. See `02-security-and-data-integrity.md` S4. |
| 21 | Ongoing: "Back up Supabase (or enable point-in-time recovery)" | Unverified | `docs/BACKUP.md` exists (6.5 KB); whether PITR is enabled on the project cannot be seen from the repo |

## Claims in `.swarm/plan.md` (the Next.js 14 → 16 upgrade)

| # | Claim | Status | Evidence |
|---|---|---|---|
| 22 | Phase 1: baseline captured in `.swarm/evidence/upgrade-baseline/` | Holds | The directory exists, with one `evidence.json` |
| 23 | Phase 2.1: upgrade to Next 15 | Holds | `package.json` is on Next 16, so the upgrade went past Next 15 |
| 24 | Phase 2.2: "Run @next/codemod on src/app/... Review each codemod output file" | Unverified | No review record in the repo |
| 25 | Phase 2.8: "Full QA pass on Next.js 15... Verify no high-severity npm audit findings" | Unverified | The audit result is not in the repo |
| 26 | Phase 3.5: "Run npm audit to confirm 0 high-severity vulns" | Unverified | As above |
| 27 | Phase 4.1: "Manual smoke test... Check for console errors, hydration mismatches, and auth flow" | Unverified | Not recorded |
| 28 | Phases 2.3–2.7 are `[ ]` (open) while 2.1 and 2.2 are `[x]`, and the header says "Phase: 1 [COMPLETE]" | Not held (inconsistent) | The plan says phase 2 is pending and 2.8 is open. The header says the file was last updated 2026-04-30, while the package is on Next 16. The plan is stale, not wrong about direction. |

## Claims in `CLAUDE.md`

`CLAUDE.md` is 24 KB and was not read in full for this review. Its header instructions were not checked against the code. Treat it as the maintainer's instruction set for coding agents and do not rely on this table for it.

## The disagreement that matters

**The README says the AI layer is OpenRouter (Gemma primary, `openrouter/free` fallback). `PROJECT_PLAN.md` says Gemini Flash throughout, with a 1,500 requests/day free tier and "Gemini API" in every step.** The code's client (`src/lib/ai/client.ts`, 9.7 KB) is the arbiter, and it is provider-shaped rather than Gemini-specific. The two documents are both out of date in different directions. Whichever is current, the cost model in `PROJECT_PLAN.md` ("sufficient for ~50 active households") is no longer the one the product runs on, and the free-tier numbers are the first thing to re-check.

## Summary

Most of the README is accurate about what exists. The planning documents are historically useful and out of date in their specifics: the Next version, the AI provider, and the status of phases. The one claim that matters for safety, that a second family sees only its own data, is listed as a checklist item and has no test.
