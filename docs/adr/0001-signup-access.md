# ADR 0001 — GM sign-up is invite-only by default

Date: 2026-12-08. Decision D-1 in `docs/reviews/development-plan/08-risks-decisions.md`.

## Context

`/api/auth/signup-gm` lets anyone create a household and become its Game
Master. Quest Forge holds children's accounts (usernames, ages, avatars), and
the isolation test between households (T1) and the child-privacy work
(R-7, R-8: child data reaching the AI provider; children under 13 without a
consent record) are not finished. Open sign-up makes those unfinished controls
externally load-bearing today, not after Wave 2.

## Decision

`/api/auth/signup-gm` refuses new households unless `SIGNUP_OPEN=true` is set
in the environment. The default (unset) is closed. Existing households grow
through `/api/auth/invite-gm`, which is verified as safe (S12): only a
verified GM of the household can call it, and the co-GM is placed in the
caller's own household.

## Consequences

- A new family joins by invitation, not by finding the public deployment.
- Reopening public sign-up later is one environment variable — but by then
  T1 must be green in CI and R-7/R-8 addressed: a privacy page, a parental
  consent record, and a disclosure of what story/flavour prompts send to the
  AI provider.
- The `/signup` page will show the route's 403 message if someone tries.
