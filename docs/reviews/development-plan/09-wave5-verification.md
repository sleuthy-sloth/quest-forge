# 09 — Wave 5 verification record

Executed 2026-12-09 against `main`. Each roadmap Wave 5 item was verified
against the code rather than assumed.

## Realtime approval queue and boss HP bar (claim 13) — Holds

- `src/hooks/useBoss.ts:133` subscribes to `story_chapters` UPDATE with
  `filter: household_id=eq.<household>`, updating only the chapter currently
  on screen.
- `src/app/dashboard/approvals/page.tsx:132` subscribes to
  `chore_completions` INSERT with the same household filter, then refetches
  with joins (the INSERT payload only carries raw columns).
- Both channels are scoped to the caller's household. Realtime delivers
  rows under the subscriber's JWT, so RLS is the backstop.

## Daily-quest reset timer (claim 15) — Holds

`src/components/quests/QuestsClient.tsx:146` computes the next local
midnight and renders a countdown. The claim in PROJECT_PLAN step 3.4 is
implemented.

## AI-generated boss after the 52-week pool (claim 19, PROJECT_PLAN 6.6) — Not implemented

`/api/story/advance-week` returns 400 "No more chapters to unlock." once the
seeded pool (`seed-chapters.ts`: week-0 prologue + weeks 1–52) is exhausted.
No AI boss generation exists. The story ends at the pool. Recorded on the
PROJECT_PLAN banner rather than built — generating endless bosses is a
product decision (cost, narrative quality), not a gap fix.

## AI provider story (D-3) — resolved in documents

The code is the arbiter: `src/lib/ai/client.ts` is OpenRouter
(`google/gemma-4-26b-a4b-it:free` primary, `openrouter/free` fallback).
The README already said OpenRouter and was correct. PROJECT_PLAN's
Gemini-only story and its 1,500/day cost model were stale; the plan now
carries a historical-build-log banner naming the current provider and the
current limits (1,400/day deployment circuit breaker + per-household
`HOUSEHOLD_AI_DAILY_LIMIT`).

## README promises vs the product (claims 2, 3, 4)

- "Finish that online course? That's a main story chapter." — there is no
  real-world-goal-to-chapter mechanic; chapters are weekly boss chapters fed
  by quest completion. README reworded.
- "Hit the gym three times this week? You just cleared a dungeon." — there
  are boss quests (`is_boss`, 007) but no weekly-count mechanic. Removed.
- "New areas" as a reward — `src/app/play/world` is a codex view, not a
  mechanic. README reworded to what the loot store actually grants.

## Done-condition

Every claim the README makes is now true of the code, or the claim was
removed. The two remaining mismatches (goal-to-chapter mechanic, endless
bosses) are documented as product decisions for Wave 6, not silent gaps.
