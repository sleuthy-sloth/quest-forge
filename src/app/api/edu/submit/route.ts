import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { withApiMiddleware } from '@/lib/api/middleware'
import { logError } from '@/lib/errorMonitoring'

const Schema = z.object({
  challengeId: z.string().uuid('challengeId must be a valid UUID'),
  selectedAnswer: z.string().min(1).max(500),
})

/**
 * POST /api/edu/submit
 *
 * Server-side authority for Academy answers (improvement plan §1.1).
 *
 * The client used to decide `correct` and `xp_awarded` itself and insert
 * directly into `edu_completions` — both values were client-supplied and
 * forgeable from devtools. This route takes only the challenge id and the
 * selected answer string, loads the challenge row server-side, re-checks
 * the answer against the stored `content.correct_answer`, and derives
 * `score` + `xp_awarded` from the challenge's own `xp_reward`. The
 * authenticated user's id (not a client-supplied player id) is the
 * `player_id`, and their profile's household is the `household_id`.
 *
 * Fallback (hardcoded, non-UUID) questions never reach this route — the
 * hook keeps them session-only, as before, because there is no DB row to
 * check against and no XP is persisted for them.
 *
 * A question pays XP once per player (migration 029). Returns 200 with
 * `{ success, correct, xpAwarded }`, or an error status.
 */
export async function POST(request: Request) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 60 }, csrf: true })
  if (err) return err

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  // ── Verify the caller is a player ────────────────────────────────────
  const { data: profile } = await supabase
    .from('profiles')
    .select('id, role, household_id')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'player') {
    return NextResponse.json({ error: 'Only players can answer Academy questions.' }, { status: 403 })
  }

  // ── Parse body ───────────────────────────────────────────────────────
  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const result = Schema.safeParse(body)
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  const { challengeId, selectedAnswer } = result.data

  // ── Load the challenge — the server is the authority on the answer ───
  const { data: challenge, error: challengeError } = await supabase
    .from('edu_challenges')
    .select('id, xp_reward, content')
    .eq('id', challengeId)
    .eq('is_active', true)
    .single()

  if (challengeError || !challenge) {
    return NextResponse.json({ error: 'Challenge not found.' }, { status: 404 })
  }

  const content = challenge.content as { correct_answer?: unknown } | null
  const correctAnswer = content?.correct_answer
  if (typeof correctAnswer !== 'string') {
    logError(new Error('Challenge has no answer key.'), { context: 'edu/submit missing correct_answer', challengeId })
    return NextResponse.json({ error: 'Challenge has no answer key.' }, { status: 500 })
  }

  // Same comparison the client used (exact string match on the option text).
  const correct = selectedAnswer === correctAnswer
  const xpAwarded = correct ? challenge.xp_reward : 0

  // ── Persist — server-derived score + XP only ─────────────────────────
  const { error: insertError } = await supabase.from('edu_completions').insert({
    household_id: profile.household_id,
    challenge_id: challengeId,
    player_id: user.id,
    score: correct ? 1 : 0,
    completed_at: new Date().toISOString(),
    xp_awarded: xpAwarded,
  })

  if (insertError) {
    // Migration 029 allows one correct completion per player and question.
    // A repeat correct answer is accepted, but it earns no XP.
    if (correct && insertError.code === '23505') {
      return NextResponse.json({ success: true, correct, xpAwarded: 0 })
    }
    logError(new Error(insertError.message), { context: 'edu/submit insert failed', challengeId, code: insertError.code })
    return NextResponse.json({ error: 'Failed to save answer.' }, { status: 500 })
  }

  return NextResponse.json({ success: true, correct, xpAwarded })
}
