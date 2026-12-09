-- ============================================================
-- Quest Forge — Migration 029
-- Per-household daily AI quota (S8 from
-- docs/reviews/development-plan/02-security-and-data-integrity.md)
-- ============================================================
--
-- increment_api_usage (015) keys only on the date: one row per day for the
-- whole deployment, so one family's challenge generation consumes everyone's
-- budget. The global counter stays as the circuit breaker; this migration
-- adds a per-household counter so a single family can exhaust only itself.
--
-- Limits live in the application (HOUSEHOLD_AI_DAILY_LIMIT in
-- src/lib/ai/rate-limiter.ts), not here — the DB only counts.

-- ── Table ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS household_api_usage (
  date          date        NOT NULL,
  household_id  uuid        NOT NULL REFERENCES households(id) ON DELETE CASCADE,
  request_count int         NOT NULL DEFAULT 0 CHECK (request_count >= 0),
  last_updated  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (date, household_id)
);

ALTER TABLE household_api_usage ENABLE ROW LEVEL SECURITY;
-- No policies: rows are only read and written through the SECURITY DEFINER
-- RPCs below, which verify the caller's own household. Direct reads and
-- writes by authenticated clients are denied.

-- ── Read helper ─────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION household_ai_usage_count(
  p_date         date,
  p_household_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_my_household uuid;
  v_count        integer;
BEGIN
  SELECT public.get_my_household_id() INTO v_my_household;
  IF p_household_id IS DISTINCT FROM v_my_household THEN
    RAISE EXCEPTION 'household mismatch';
  END IF;

  SELECT request_count INTO v_count
  FROM household_api_usage
  WHERE date = p_date AND household_id = p_household_id;

  RETURN COALESCE(v_count, 0);
END;
$$;

-- ── Atomic increment ────────────────────────────────────────────
CREATE OR REPLACE FUNCTION increment_household_ai_usage(
  p_date         date,
  p_household_id uuid
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
AS $$
DECLARE
  v_my_household uuid;
  v_new_count    integer;
BEGIN
  SELECT public.get_my_household_id() INTO v_my_household;
  IF p_household_id IS DISTINCT FROM v_my_household THEN
    RAISE EXCEPTION 'household mismatch';
  END IF;

  INSERT INTO household_api_usage (date, household_id, request_count, last_updated)
  VALUES (p_date, p_household_id, 1, now())
  ON CONFLICT (date, household_id)
  DO UPDATE SET
    request_count = household_api_usage.request_count + 1,
    last_updated  = now()
  RETURNING request_count INTO v_new_count;

  RETURN v_new_count;
END;
$$;
