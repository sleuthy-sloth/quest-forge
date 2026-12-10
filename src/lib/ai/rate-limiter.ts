import { createClient } from '@/lib/supabase/server'
import { logWarning } from '@/lib/errorMonitoring'

/** Daily request budget. Hard limit is 1,500; we stop at 1,400 for safety. */
const DAILY_LIMIT = 1_400

/**
 * Per-household daily budget (S8, docs/reviews/development-plan/02).
 * The global DAILY_LIMIT stays as the circuit breaker; this stops one
 * family from consuming everyone's quota. Override with
 * HOUSEHOLD_AI_DAILY_LIMIT in the environment.
 */
export const HOUSEHOLD_AI_DAILY_LIMIT = Number(process.env.HOUSEHOLD_AI_DAILY_LIMIT ?? 100)

function todayDate(): string {
  return new Date().toISOString().slice(0, 10) // 'YYYY-MM-DD'
}

/**
 * Returns true if we have budget remaining for another AI request today.
 * Uses the get_api_usage_today RPC (read-only, no side effects).
 * Call this BEFORE every AI API call.
 */
export async function canMakeRequest(): Promise<boolean> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .rpc('get_api_usage_today', { p_date: todayDate() })
    if (error) {
      // If the RPC function doesn't exist (migration 015 not yet applied to
      // this Supabase instance), allow requests rather than blocking all AI
      // generation. The AI provider enforces its own hard quota; this limiter
      // only adds a safety margin on top.
      const msg = (error.message ?? '').toLowerCase()
      const isMissingFn =
        msg.includes('function') || error.code === '42883' || error.code === 'PGRST202'
      if (isMissingFn) return true
      logWarning('[rate-limiter] canMakeRequest error:', { error: String(error) })
      return false
    }
    const used = data as number
    if (used >= DAILY_LIMIT) {
      logWarning(`[rate-limiter] daily AI quota reached`, { used, limit: DAILY_LIMIT })
      return false
    }
    return true
  } catch (err) {
    // Distinguish service errors (transient) from quota-exhausted (permanent).
    // On service errors we allow a short retry (next request, at most 5 min)
    // instead of a full-day block. On quota exhausted, keep the full block.
    const msg = String(err).toLowerCase()
    const isQuotaExhausted =
      msg.includes('quota') ||
      msg.includes('exhausted') ||
      msg.includes('rate limit') ||
      msg.includes('429') ||
      msg.includes('too many requests')

    if (isQuotaExhausted) {
      logWarning('[rate-limiter] Quota exhausted, blocking AI requests:', { error: String(err) })
      return false
    }

    // Transient service error — allow retry; the provider's own rate
    // limiting will protect us.
    logWarning('[rate-limiter] Transient error, allowing retry:', { error: String(err) })
    return true
  }
}

/**
 * Atomically increments today's usage counter via a DB RPC.
 * The RPC uses INSERT … ON CONFLICT DO UPDATE, so a single round-trip
 * handles both first-request-of-day row creation and concurrent updates
 * without the read-then-write race of the previous implementation.
 *
 * Call this AFTER a successful AI API response.
 * Returns the new count (useful for logging).
 */
export async function incrementUsage(): Promise<number> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .rpc('increment_api_usage', { p_date: todayDate() })
  if (error) {
    logWarning('[rate-limiter] incrementUsage error:', { error: String(error) })
    return 0
  }
  return data as number
}

/**
 * Returns today's usage count. Useful for admin dashboards / logging.
 */
export async function getUsageToday(): Promise<number> {
  try {
    const supabase = await createClient()
    const { data } = await supabase
      .rpc('get_api_usage_today', { p_date: todayDate() })
    return (data as number) ?? 0
  } catch {
    return 0
  }
}

/**
 * S8: per-household check. True if this household has budget left for
 * another AI request today. Missing RPC (migration 029 not applied yet)
 * degrades to allowing the request, like the global check does.
 * Call this BEFORE every user-triggered AI call, alongside canMakeRequest.
 */
export async function canHouseholdMakeRequest(householdId: string): Promise<boolean> {
  try {
    const supabase = await createClient()
    const { data, error } = await supabase
      .rpc('household_ai_usage_count', { p_date: todayDate(), p_household_id: householdId })
    if (error) {
      const msg = (error.message ?? '').toLowerCase()
      const isMissingFn =
        msg.includes('function') || error.code === '42883' || error.code === 'PGRST202'
      if (isMissingFn) return true
      logWarning('[rate-limiter] canHouseholdMakeRequest error:', { error: String(error) })
      return false
    }
    const used = data as number
    if (used >= HOUSEHOLD_AI_DAILY_LIMIT) {
      logWarning(`[rate-limiter] household AI quota reached`, { householdId, used, limit: HOUSEHOLD_AI_DAILY_LIMIT })
      return false
    }
    return true
  } catch (err) {
    logWarning('[rate-limiter] canHouseholdMakeRequest threw, allowing:', { error: String(err) })
    return true
  }
}

/**
 * S8: atomically increments this household's daily counter via a DB RPC.
 * Call this AFTER a successful user-triggered AI response, alongside
 * incrementUsage. Returns the household's new count.
 */
export async function incrementHouseholdUsage(householdId: string): Promise<number> {
  const supabase = await createClient()
  const { data, error } = await supabase
    .rpc('increment_household_ai_usage', { p_date: todayDate(), p_household_id: householdId })
  if (error) {
    logWarning('[rate-limiter] incrementHouseholdUsage error:', { error: String(error) })
    return 0
  }
  return data as number
}
