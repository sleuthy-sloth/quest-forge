import { createClient } from '@/lib/supabase/server'
import { logWarning } from '@/lib/errorMonitoring'

/** Daily request budget. Hard limit is 1,500; we stop at 1,400 for safety. */
const DAILY_LIMIT = 1_400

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
    // If we can't read the table, be conservative and deny — but log it,
    // because a silent deny here would manifest as "AI questions never work"
    // with no visible cause.
    logWarning('[rate-limiter] canMakeRequest threw, denying AI request:', { error: String(err) })
    return false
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
