# 08 — Risks and Decisions

## Risk register

Likelihood and impact are judged from the repository, not measured.

| ID | Risk | L | I | Evidence | Mitigation | Action |
|---|---|---|---|---|---|---|
| R-1 | A child escalates their own role or XP | High | Severe | S1: `profiles_update` lets a player update their own row, no column restriction, unless changed in the live database | Wave 1 item 1; verify first (Wave 0) | Verify today |
| R-2 | A player inserts completions or scores that award XP | High | High | S2, S3: direct INSERT policies; 026 and 027 unapplied | Apply 026/027, then remove client INSERT | Wave 1 item 2 |
| R-3 | One family sees another's data | Low–Medium | Severe | Policies are consistent, but no test; S4 | Isolation test T1 | Wave 2 |
| R-4 | The live database does not match the migrations | High | High | 026 and 027 say "NOT YET APPLIED"; 023 drops tables | Wave 0 reconciliation | Wave 0 |
| R-5 | A migration fails on a fresh database | Medium | High | Migrations 007, 023 and others rename or drop state that earlier ones create | Replay test T6 | Wave 2 |
| R-6 | AI quota exhausted for every family at once | Medium | Medium | S8: global daily counter; free tiers in PROJECT_PLAN | Per-household keying; visible fallback | Wave 3 |
| R-7 | Child personal data sent to a third-party AI provider | High | Medium–High | PROJECT_PLAN step 6.4 includes child names and accomplishments in prompts | Disclose to parent; make it optional; minimise (use first name or nickname) | Before any second family |
| R-8 | The app is used by children under 13 without a consent record | High | High (legal) | Child accounts with ages 4–17 (`create-child`) | Parental consent record; privacy page; jurisdiction check | Before any second family |
| R-9 | Single maintainer, no second reviewer for RLS changes | High | High | One author in the commit history; policies are the security boundary | Require a second review for any `supabase/migrations` change | Ongoing |
| R-10 | The repository discloses the maintainer's local path and agent state | Certain | Low | `.swarm/locks/` names decode to `/Users/…`; `shell-audit.jsonl` | Hygiene steps; no history rewrite unless chosen | Wave 4 |
| R-11 | NC licence and a paid or sponsored deployment | Low now | Medium | CC BY-NC 4.0 (README) and `.github/FUNDING.yml` (22 bytes, present) | Decide whether funding or any commercial use is intended; NC prohibits commercial use | Maintainer decision |
| R-12 | Art licences incomplete | Medium | Low–Medium | PROJECT_PLAN requires CREDITS.md for CC-BY-SA; `CREDITS.md` exists (4.1 KB); completeness not checked | Check every asset in `public/` against CREDITS.md | Wave 6 |
| R-13 | The mirror workflow force-pushes over the Codeberg copy | Medium | Low–Medium | `git push --force --all codeberg` in `mirror-codeberg.yml` and `mirror.yml`; `mirror.yml` failed on the last commit | Fix or remove one; confirm force is intended | Wave 4 |
| R-14 | Planning documents mislead future work | High | Low–Medium | `03-claim-vs-reality.md`: Next version, AI provider and phase status are all out of date | Update or archive `PROJECT_PLAN.md` and `.swarm/plan.md` | Wave 4 |

## Decisions the maintainer must make

Each has a recommended default. Record the choice in `docs/adr/` or in the README, so the next change does not reopen it by accident.

**D-1. Who may use the hosted app?**
- Options: only the author's family; any family, open sign-up; invited families only.
- Recommended default: **invited families only** until Wave 1 to 3 are done. Open sign-up for children's accounts needs the consent and privacy work first.
- Why it matters: it decides whether R-7 and R-8 are today's problem or next month's.

**D-2. Does child data go to the AI provider?**
- Options: yes, with a disclosure and a switch; yes, with first names only; no, use only the pre-seeded content.
- Recommended default: **no child names in prompts**, and use the pre-seeded question bank for the Academy. Story generation can use the family's nickname set by the parent, which is opt-in.
- Why it matters: R-7 is a disclosure failure, not a code failure, and it is the one most likely to end the project.

**D-3. Which AI provider is the product's provider?**
- Options: OpenRouter (README), Gemini (PROJECT_PLAN), either with a fallback.
- Recommended default: decide once, document it in the README, and update the cost model. The code supports OpenRouter-shaped calls; the free tier numbers in `PROJECT_PLAN.md` no longer describe what runs.

**D-4. Is migration 023 a one-way door?**
- It drops `purchases`, `loot_store_items` and `player_inventory`. If the live database still has data in them, that data is gone once 023 ran.
- Recommended default: **assume 023 has been applied** unless Wave 0 shows otherwise, and check that the redemptions table holds the historical purchase data that 023 migrated. Do not run any further destructive migration without a backup taken first.

**D-5. Do we rewrite git history to remove the local path and agent state?**
- Recommended default: **no**. Remove from the tree going forward. A rewrite would not remove copies in forks or on the Codeberg mirror, and would force-push over both.

**D-6. Is `.swarm/` and agent state part of the project?**
- Options: keep it public as a record of how the app was built; keep only the human-readable plan; remove it entirely.
- Recommended default: keep `CLAUDE.md` and one plan document; remove the working state (`04-repository-hygiene.md`). If the process is interesting, write it up in `docs/` rather than committing the state.

**D-7. Is the NC licence intended?**
- The README says CC BY-NC 4.0. `FUNDING.yml` is present. If any family pays, or the project is sponsored in a way that is commercial, NC applies.
- Recommended default: confirm the intent in writing in the README, once, so it is clear to other families and to the author.

**D-8. Is the GM role for a second parent a feature?**
- `invite-gm` exists. A household may have two parents. Whether they have equal rights, including changing the other parent's password, is a product choice.
- Recommended default: two GMs have equal rights within a household; neither can change the other's login without going through the account owner. This needs checking against `invite-gm` (S12).

## What to do first, in one line

Verify S1 against the live database; if it holds, fix it today, before anything else in this set.
