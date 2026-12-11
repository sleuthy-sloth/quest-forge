import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient } from '@/lib/supabase/admin'
import { generateEduChallenges, type EduSubject, type AgeTier } from '@/lib/ai/edu'
import { householdAiQuota, bumpHouseholdAiUsage } from '@/lib/ai/household-quota'
import { withApiMiddleware, AI_MAX_BODY_SIZE } from '@/lib/api/middleware'
import { logError, logWarning } from '@/lib/errorMonitoring'

export const maxDuration = 30

const SUBJECTS = ['math', 'reading', 'science', 'history', 'vocabulary', 'logic', 'general_knowledge', 'life_skills'] as const
const AGE_TIERS = ['junior', 'senior'] as const

const Schema = z.object({
  subject: z.enum(SUBJECTS),
  age_tier: z.enum(AGE_TIERS),
  count: z.number().int().min(1).max(15).optional().default(5),
})

/**
 * Difficulty heuristic: senior tiers are harder than junior. Also, the AI
 * varies xp_reward 15–40, so map xp into the 1–5 difficulty bucket required
 * by the edu_challenges schema.
 */
function deriveDifficulty(xpReward: number, ageTier: AgeTier): number {
  const base = ageTier === 'senior' ? 3 : 2
  if (xpReward >= 38) return Math.min(5, base + 2)
  if (xpReward >= 30) return Math.min(5, base + 1)
  if (xpReward >= 22) return base
  if (xpReward >= 17) return Math.max(1, base - 1)
  return Math.max(1, base - 2)
}

/**
 * POST /api/edu/generate
 *
 * Generates a fresh batch of quiz questions via the AI client AND persists
 * them into the `edu_challenges` table so subsequent inserts into
 * `edu_completions` (which has a UUID FK to `edu_challenges.id`) can succeed.
 *
 * Returns 200 with `{ questions: [...] }` (each question has a real UUID `id`)
 * on success, or `{ questions: [] }` when AI is unavailable / rate-limited so
 * the client falls back to seeded `edu_challenges` rows.
 */
export async function POST(request: Request) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 30 }, csrf: true, bodyLimit: AI_MAX_BODY_SIZE })
  if (err) return err

  try {
    // ── Auth ──────────────────────────────────────────────────────────────────
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) {
      return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
    }

    // ── Household (S8: per-household AI quota) ─────────────────────────────
    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('household_id')
      .eq('id', user.id)
      .single()
    if (!callerProfile?.household_id) {
      return NextResponse.json({ error: 'No household membership found.' }, { status: 403 })
    }
    if (!(await householdAiQuota(callerProfile.household_id))) {
      return NextResponse.json({ error: 'Your household has used its daily AI allowance. Try again tomorrow.' }, { status: 429 })
    }

    // ── Parse body ───────────────────────────────────────────────────────────
    let body: unknown
    try { body = await request.json() } catch {
      return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
    }

    const result = Schema.safeParse(body)
    if (!result.success) {
      return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
    }

    const { subject, age_tier, count } = result.data

    // Log which AI providers are configured on each request for debuggability
    const hasOpenRouter = !!process.env.OPENROUTER_API_KEY
    if (!hasOpenRouter) {
      logWarning('[edu/generate] No AI provider configured — returning empty for DB fallback')
      return NextResponse.json({ questions: [] })
    }

    // ── Generate ─────────────────────────────────────────────────────────────
    // 25s safety net — the AI client itself aborts at 20s, so this only fires
    // if something unexpected stalls between the SDK throw and Promise resolution.
    const timeoutPromise = new Promise<null>((resolve) =>
      setTimeout(() => {
        logWarning('[edu/generate] generation timed out after 25s')
        resolve(null)
      }, 25_000),
    )


    let generated: Awaited<ReturnType<typeof generateEduChallenges>> | null
    try {
      generated = await Promise.race([
        generateEduChallenges(subject as EduSubject, age_tier as AgeTier, count),
        timeoutPromise,
      ])
    } catch (err) {
      logError(err instanceof Error ? err : new Error(String(err)), { context: 'edu/generate generation threw' })
      generated = null
    }


    if (!generated || generated.length === 0) {
      return NextResponse.json({ questions: [] })
    }

    // S8: count the successful generation against the household's budget.
    await bumpHouseholdAiUsage(callerProfile.household_id)

    // ── Persist ──────────────────────────────────────────────────────────────
    let admin
    try {
      admin = getAdminClient()
    } catch (err) {
      logError(err instanceof Error ? err : new Error(String(err)), { context: 'edu/generate admin client unavailable' })
      return NextResponse.json({ questions: [] })
    }

    // Migration 034: the answer key lives in the server-only correct_answer
    // COLUMN, never in the public content jsonb (which any authenticated
    // user can read). Grading happens in /api/edu/submit against the column.
    const rows = generated.map((q) => ({
      title: q.title,
      subject: subject as EduSubject,
      age_tier: age_tier as AgeTier,
      difficulty: deriveDifficulty(q.xp_reward, age_tier as AgeTier),
      xp_reward: q.xp_reward,
      challenge_type: 'ai_generated' as const,
      correct_answer: q.content.correct_answer,
      content: {
        question: q.content.question,
        options: q.content.options,
        explanation: q.content.explanation,
      },
      is_active: true,
    }))

    const { data: inserted, error: insertError } = await admin
      .from('edu_challenges')
      .insert(rows)
      .select('id, title, content, xp_reward')

    if (insertError || !inserted) {
      logError(new Error(insertError.message), { context: 'edu/generate failed to persist AI questions', code: insertError.code })
      return NextResponse.json({ questions: [] })
    }

    return NextResponse.json({ questions: inserted })
  } catch (err) {
    // Top-level safety net — should never reach here, but if it does we want
    // to see exactly what blew up instead of a mysterious Duration: 0ms.
    logError(err instanceof Error ? err : new Error(String(err)), { context: 'edu/generate unhandled error' })
    return NextResponse.json({ questions: [] })
  }
}
