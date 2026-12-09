# Quest Forge: Development and Improvement Plan

Repository: `sleuthy-sloth/quest-forge` (public, CC BY-NC 4.0, default branch `main`, last push 2026-12-07).
Verified against tree `92b3c4e` (the commit "First-batch improvements…"). Read from source on GitHub. Nothing was executed: there is no shell in this environment, so all behavioural claims are from reading code and migrations, and CI results are from the GitHub Actions API.

## How this differs from the Gridloom plan

Gridloom is pre-alpha code with no users. Quest Forge is a **live app that holds children's accounts and is already used by a family**. Its README says it "actually uses" it. That changes the priorities:

- Data safety and child-safety come before features. A defect that lets a player change their own XP, or see another household's data, is a real harm, not a bug report.
- Migrations that have been written but **not applied to the live database** are the most urgent items in the repo. The code and the database currently disagree, and that gap is where the security holes are.
- The repo carries a large amount of agent-generated working material (`.swarm/`, `.claude/`, `docs/superpowers/`, `CLAUDE.md`, `MASTER_BUILD_PLAYBOOK.md`). Some of it is useful. Some of it is committed runtime state, including a SQLite database and lock files with a local macOS path in them. That needs a decision, not just a deletion.

## How to read this set

| File | Purpose |
|---|---|
| [00-executive-assessment.md](00-executive-assessment.md) | The verdict in one page, and the three things to do first |
| [01-current-state-audit.md](01-current-state-audit.md) | What exists: routes, schema, components, tests, CI, and what is committed that should not be |
| [02-security-and-data-integrity.md](02-security-and-data-integrity.md) | Findings on access control, forged rewards, child accounts and the unapplied migrations, with severity |
| [03-claim-vs-reality.md](03-claim-vs-reality.md) | The README, CLAUDE.md and PROJECT_PLAN claims checked against the code |
| [04-repository-hygiene.md](04-repository-hygiene.md) | What to keep, move or remove from the repo, and the commit-history question |
| [05-roadmap.md](05-roadmap.md) | Ordered waves with done-conditions: security first, then correctness, then product |
| [06-testing-and-ci.md](06-testing-and-ci.md) | CI gaps, the test that is missing, and the checks that must block merges |
| [07-product-and-polish.md](07-product-and-polish.md) | Product gaps for a family app, the polish checklist, and what to cut |
| [08-risks-decisions.md](08-risks-decisions.md) | Risk register and the decisions the maintainer must make |

## The five statements that shape everything else

1. **Child data is the highest-stakes thing in the repo.** Username-and-password child accounts, age fields, and a household scoping model all depend on RLS being correct. The most important findings are about whether it is.
2. **The database schema is ahead of, and in places disagrees with, the migrations the app relies on.** Migrations 026 and 027 are explicitly marked "NOT YET APPLIED". Migration 023 drops and renames tables the app code still references. Nobody can say from the repo alone what the live database looks like.
3. **Several defenses are only as strong as the client that calls them.** Chore XP is re-derived on approval, but the completion row itself is client-inserted. Academy scores are client-claimed. Each has a server-side fix in code that is only half closed by the database.
4. **The project is further along than its planning documents say, and less finished than its CI suggests.** CI is green on the last commit, but the build depends on secrets and there is no test that runs the RLS policies at all.
5. **The product works for one family and has not been tested with a second.** The PROJECT_PLAN's last checklist item, "a second family can sign up and sees ONLY their own data", is exactly the test that does not exist.

## Assumption stated up front

The goal is the one the README and PROJECT_PLAN state: a family can run its chores, rewards and learning through the app, on real devices, with children's data kept private. Everything here serves that. Where the maintainer's own plan (`docs/PROJECT_PLAN.md`, `.swarm/plan.md`) conflicts with what is safe, this set says so and recommends the safe option.
