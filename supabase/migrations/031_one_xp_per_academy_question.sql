-- 031_one_xp_per_academy_question.sql
-- (Renumbered from 029 to 031 when this branch merged with main, which had
-- already used 028/029 for close_profiles_self_update / per_household_ai_quota.)
--
-- A player earns XP for an Academy question once. Before this, every correct
-- answer inserted a completion that awarded XP, so answering the same
-- question again paid out again (finding 1 in the security review).
--
-- The partial unique index allows any number of wrong attempts (score 0) but
-- at most one correct completion (score 1) per player and challenge. The
-- /api/edu/submit route accepts a repeat correct answer and awards nothing.
--
-- Before applying, check for existing duplicates. The index cannot be created
-- while they exist, and this migration deletes nothing:
--
--   SELECT player_id, challenge_id, count(*)
--   FROM edu_completions
--   WHERE score = 1
--   GROUP BY player_id, challenge_id
--   HAVING count(*) > 1;
--
-- If that returns rows, decide which completions to keep before running this.

CREATE UNIQUE INDEX IF NOT EXISTS uq_edu_completions_one_correct
  ON edu_completions (player_id, challenge_id)
  WHERE score = 1;
