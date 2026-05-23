-- ============================================================
-- Quest Forge — Migration 025
-- Fix story_chapters content/sequence_order defaults
-- ============================================================
--
-- Migration 009 added `content` and `sequence_order` to
-- story_chapters, but set `sequence_order NOT NULL` without a
-- DEFAULT.  New rows inserted without an explicit sequence_order
-- will fail.  This migration adds a safe DEFAULT and ensures
-- the column is backfilled for any rows that slipped through.

-- 1. Ensure content column exists (idempotent)
ALTER TABLE story_chapters
  ADD COLUMN IF NOT EXISTS content text NOT NULL DEFAULT '';

-- 2. Ensure sequence_order column exists (idempotent)
ALTER TABLE story_chapters
  ADD COLUMN IF NOT EXISTS sequence_order int;

-- 3. Backfill any rows where content is still empty
UPDATE story_chapters
   SET content = COALESCE(NULLIF(content, ''), narrative_text, ''),
       sequence_order = COALESCE(sequence_order, week_number)
 WHERE content = ''
    OR sequence_order IS NULL;

-- 4. Add a DEFAULT for sequence_order so new INSERTs work without it
ALTER TABLE story_chapters
  ALTER COLUMN sequence_order SET DEFAULT 0;

-- 5. Ensure NOT NULL constraint (safe now that all rows have a value)
ALTER TABLE story_chapters
  ALTER COLUMN sequence_order SET NOT NULL;

-- 6. Index for ordered reads (idempotent via IF NOT EXISTS)
CREATE INDEX IF NOT EXISTS idx_story_chapters_household_seq
  ON story_chapters(household_id, sequence_order);
