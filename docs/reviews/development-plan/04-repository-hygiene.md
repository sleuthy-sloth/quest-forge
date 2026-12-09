# 04 — Repository Hygiene

The repository mixes three kinds of material: the product (`src/`, `supabase/`, `public/`, `seeds/`), the maintainer's documentation (`docs/`, `README.md`, `CREDITS.md`, `LICENSE`), and agent working state (`.swarm/`, `.claude/`, `CLAUDE.md`, `MASTER_BUILD_PLAYBOOK.md`, `docs/superpowers/`). The third kind is most of the clutter and some of the risk.

## What is in the third category, and what it weighs

| Path | Size | What it is | Recommendation |
|---|---|---|---|
| `.swarm/swarm.db`, `-shm`, `-wal` | 4 KB, 32 KB, 78 KB | A SQLite database of agent swarm state | **Remove from the repo.** Binary working state, not source. |
| `.swarm/session/state.json` | 78 KB | Agent session state | Remove |
| `.swarm/session/shell-audit.jsonl` | 50 KB | A log of shell commands run by an agent | Remove. It may contain paths and command arguments; review before any public copy. |
| `.swarm/repo-graph.json`, `repo-graph 2.json` | 152 KB, 148 KB | A dependency graph produced by a tool | Remove; regenerable |
| `.swarm/curator-summary.json` | 96 KB | Agent output | Remove |
| `.swarm/knowledge.jsonl` | 19 KB | Agent memory | Remove, or keep only if the maintainer wants the agent memory public |
| `.swarm/plan-ledger.archived-*.jsonl` | 59 KB | An archived planning ledger | Remove |
| `.swarm/evidence/sbom-*.json` (two) and `sbom_generate` | 102 KB, 109 KB, 53 KB | Software bills of materials | Remove from source. Generate in CI and attach to a release instead. |
| `.swarm/evidence/**` (≈40 files) | small each | Verification receipts from agent runs | Remove. The secretscan receipt is not evidence of a secret scan of this repo. |
| `.swarm/locks/*.lock` (≈30 files) | 0 bytes each | Lock files whose **names** are base64 absolute paths (for example, `L1VzZXJzL3Nwa29laGwv…` = `/Users/spkoehl/…`) | Remove. This is the one item that discloses a local path including the maintainer's username. |
| `.swarm/**/* 2.json`, `… 2.json` | many | Duplicate files with a space and "2" in the name | Remove. They are identical copies; `git` does not need them. |
| `.swarm/telemetry.jsonl` | 0 bytes | Empty | Remove |
| `.claude/settings.local.json` | 2.7 KB | Local agent permissions | Remove, and add `.claude/*.local.json` to `.gitignore` |
| `CLAUDE.md` | 24 KB | Instructions for coding agents | **Keep**, but review for anything personal |
| `MASTER_BUILD_PLAYBOOK.md` | 55 KB | A long build playbook | Move to `docs/` or remove if superseded by `PROJECT_PLAN.md` |
| `docs/superpowers/plans/*` and `specs/*` (seven pairs, >300 KB) | — | Dated plan and spec pairs from March 2026 | Move to `docs/archive/` |

Total of the removable material: roughly 1.2 MB of the repo's text, plus about 60 PNG files at 0.5–1.5 MB each (see below).

## The binary assets

`public/images/` holds about sixty PNGs, most between 550 KB and 1.5 MB. Many are duplicated: `intro_elder.png` and `walkthrough/gm_1.png` share a blob SHA, and `hero_team.png`, `heroes_success.png` and `walkthrough/player_6.png` do too. Duplicated blobs cost nothing extra in git, but the walkthrough folder is a copy of the UI folder.

Two things to decide:

- **Whether the walkthrough images should be separate files at all.** Keep one copy and reference it, or generate them.
- **Whether the images need compressing.** A 1.5 MB PNG for a portrait on a phone is wasteful. WebP at a sensible size would cut the bundle and the first load, and matters more on the family's tablets than on the author's machine. This is a performance item for `05-roadmap.md`, not a hygiene emergency.

## The duplicate-file problem

Several files are present twice, once with a `2` in the name, for example `.swarm/evidence/2.2 2.json` and `.swarm/evidence/2.2.json` (same SHA). These are the output of a tool that writes conflicting copies. Delete the `… 2.…` copies and fix the tool.

## The commit history question

The history is the part to think about before deleting anything.

- **Deleting the files from `main` does not remove them from history.** Anyone can still read the `.swarm/swarm.db` and the lock files at older commits.
- **Rewriting history removes them from the default view but breaks every clone and fork**, and the repository is public and mirrored to Codeberg with `git push --force --all` (see `08-risks-decisions.md`). A forced rewrite would also propagate.
- **The local-path disclosure is the only item where history matters.** The username appears in lock-file names in history. Whether that is worth a rewrite is the maintainer's decision. It is not a credential and it is not a child's data. My recommendation: remove the files going forward, add `.swarm/` to `.gitignore`, and do **not** rewrite history unless the maintainer decides the username disclosure matters. A rewrite costs more in disruption than it saves in exposure, and it would not remove anything from existing forks or the Codeberg mirror.

## What to add to `.gitignore`

```
.swarm/
.claude/*.local.json
*.db
*.db-shm
*.db-wal
```

Check the existing `.gitignore` (630 bytes) first; some of this may already be covered.

## The order

1. Add `.swarm/` and the local-settings patterns to `.gitignore`.
2. Remove the working state in one commit, so it is easy to review.
3. Move the superseded plans in `docs/superpowers/` and `MASTER_BUILD_PLAYBOOK.md` into `docs/archive/`.
4. Decide on the walkthrough duplicates and the image sizes as a separate, performance-focused change.
5. Leave the history alone unless the maintainer explicitly chooses otherwise.

## What not to remove

- `CLAUDE.md` is useful to the maintainer's future sessions. Keep it and review it, do not delete it.
- `seeds/` and the migration seed files are the question bank. They are product content and must stay.
- `src/lore/` is game content and must stay.
- `docs/GAME_DESIGN_DOC.md`, `docs/LORE_CODEX.md`, `docs/PROJECT_PLAN.md`, `docs/ART_PIPELINE.md` and `docs/BACKUP.md` are real documentation. Keep them.
