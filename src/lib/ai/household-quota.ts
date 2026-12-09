import { canHouseholdMakeRequest, incrementHouseholdUsage } from './rate-limiter'

/**
 * S8 (docs/reviews/development-plan/02): per-household AI quota.
 *
 * The global limiter in rate-limiter.ts stays as the deployment-wide circuit
 * breaker; these helpers key user-triggered generation on the household so
 * one family can only exhaust its own budget, not every family's.
 *
 * Call householdAiQuota BEFORE the AI call (after the caller's household is
 * known), and bumpHouseholdAiUsage AFTER a successful AI response.
 */
export async function householdAiQuota(
  householdId: string | null | undefined,
): Promise<boolean> {
  if (!householdId) return false
  return canHouseholdMakeRequest(householdId)
}

export async function bumpHouseholdAiUsage(
  householdId: string | null | undefined,
): Promise<void> {
  if (!householdId) return
  await incrementHouseholdUsage(householdId)
}
