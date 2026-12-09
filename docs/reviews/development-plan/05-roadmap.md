# 05 — Roadmap

Ordered by harm, not by interest. The security items come first because the app already holds children's accounts and is in use. Product work resumes only after Wave 2 is done.

Each wave has a done-condition. A wave is not done until its test exists.

## Wave 0 — Know what is live (1 hour)

Nothing else is reliable until this is done.

- **Reconcile the migrations with the live database.** `supabase migration list --linked`, then compare the applied list against `supabase/migrations/`. Record the result in `.swarm/` or a short `docs/DB_STATE.md`.
- **Run the verification queries in `02-security-and-data-integrity.md`** for S1, S2, S3, S10 and S11. Write down which hold.
- **Decide whether any player can currently write to `profiles` beyond their own name and avatar** (S1). If yes, treat Wave 1 item 1 as an incident and do it today.

**Done when**: a written record exists of the live state for each of S1 to S11, with the query output.

## Wave 1 — Close the trust boundary (the urgent work)

1. **Revoke the self-update of privileged profile columns (S1).** Column-level `GRANT` on `display_name`, `avatar_config`, `avatar_class` only. A `WITH CHECK` that `role`, `household_id`, `xp_total`, `xp_available`, `gold` and `level` are unchanged for the caller. Add a server path for GM edits to other profiles.
2. **Apply 026 and 027 (S2, S3)**, then remove `INSERT` on `chore_completions` and `edu_completions` from `authenticated`. Route all completion writes through server code.
3. **Make `/api/edu/submit` the only writer for Academy scores**, using the service role after it checks the answer (S3).
4. **Revoke `deal_boss_damage` from `authenticated` (S10)** and add the `auth.uid()` identity check to `purchase_reward` and `purchase_loot_item` (S11).
5. **Read `invite-gm` and `signup-gm` in full (S12)** and fix anything that lets an invite promote or join the wrong household.

**Done when**: the isolation and privilege tests in `06-testing-and-ci.md` (T1 to T4) pass against a local Supabase, and the same checks pass against the live project in a read-only way.

## Wave 2 — Make the test that matters (2–3 days)

- **Write the two-household isolation test (T1).** It is the single most important test in the repository and it does not exist.
- **Write the privilege test (T2)** that a player cannot change XP, gold, role or household.
- **Add the RPC identity test (T3)** and the `deal_boss_damage` revocation test.
- **Run these in CI** against a local Supabase started in the job, not only by hand.

**Done when**: CI fails if any policy is weakened. Verify this by temporarily removing one `WHERE household_id = …` clause in a branch and confirming the test goes red.

## Wave 3 — Close the remaining high and medium findings (1 week)

- S5 — child username enumeration via `lookup-username`; uniform response and rate limit.
- S6 — raise the child password minimum to eight and show strength to the GM.
- S7 — add `/api/quests` to the household prefixes (defense-in-depth only; the flavor route already checks `getUser()` itself and is not an open proxy).
- S8 — key AI usage on household as well as date.
- S9 — check the result of the child-account rollback and surface an orphan auth user.

**Done when**: each has a test, and the rate-limiter and auth tests in `src/lib/api/__tests__/` cover the new behaviour.

## Wave 4 — Repository and CI hygiene (2–3 hours)

- Apply `04-repository-hygiene.md` steps 1–3: `.gitignore`, remove working state, archive superseded plans.
- Add Playwright to CI (it is configured but not run). Start with the golden path; it is already written.
- Add `npm audit --omit=dev` as a non-blocking job, then make it blocking for `high` once the baseline is clean.
- Fix the mirror workflow: `mirror.yml` failed on the last commit. Find out why and fix or remove the duplicate.

**Done when**: a clean clone has no `.swarm` state, CI runs lint, type-check, build, unit tests, isolation tests and Playwright, and both mirror workflows are green or one is removed.

## Wave 5 — Correctness of the product as it is (1–2 weeks)

These are the gaps between the claims and the code in `03-claim-vs-reality.md`:

- Reconcile the AI provider story in the README and `PROJECT_PLAN.md` with the code, and update the cost model.
- Decide the real-world goal mechanic: the README promises "finish that online course is a main story chapter". Either build a per-goal chapter or change the README.
- Check the Realtime client subscriptions for the approval queue (claim 13) and the boss HP bar.
- Verify the daily-quest reset timer (claim 15).
- Verify the Gemini-generated boss path after the 52-week pool (claim 19).

**Done when**: every claim in the README is either true, with a test, or removed.

## Wave 6 — Product polish for a family that is not the author (2–4 weeks)

See `07-product-and-polish.md` for the detail. In order:

1. A second household, created from scratch, used for a week. Every defect found goes into the issue tracker.
2. Onboarding for a parent who did not build the app.
3. Image weight: convert the 60 PNGs to WebP at display size.
4. A privacy and data-retention page, and a parental-consent record for children under 13 (see `08-risks-decisions.md`).
5. Accessibility pass at 375px and with a screen reader on the player's hub.

**Done when**: a family other than the author has used it for two weeks, and the defects they hit are fixed or written down.

## Cut list

Things not to do now, even though they are tempting:

- New game modes or new subjects. The six subjects are enough.
- A marketplace or public sharing of rewards. It contradicts the family-only model.
- A GM-facing analytics dashboard. Useful later; it adds a data surface before the privacy review.
- Moving off Supabase. The RLS work is the valuable part and it is portable only in principle.
- Rewriting the boss/chapter model. Migrations 014, 019, 022 and 023 show it has been tuned several times; it is working.
