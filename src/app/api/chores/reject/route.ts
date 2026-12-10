// src/app/api/chores/reject/route.ts
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { withApiMiddleware } from '@/lib/api/middleware'
import { logError } from '@/lib/errorMonitoring'

const Schema = z.object({
  completionId: z.string().uuid('completionId must be a valid UUID'),
  reason: z.string().max(500).optional().nullable(),
})

/**
 * POST /api/chores/reject
 *
 * Rejects a pending chore completion by keeping the row and marking it
 * rejected (rejected_at + reject_reason + rejected_by). The player sees
 * the reason on the quest card and can resubmit. Rejected rows never award
 * XP: the handle_chore_verified trigger only fires on the verified
 * false -> true transition, and the approve path refuses rejected rows.
 *
 * Protected: GM role required.
 */
export async function POST(request: Request) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 60 }, csrf: true })
  if (err) return err

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('role, household_id')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'gm') {
    return NextResponse.json({ error: 'Forbidden.' }, { status: 403 })
  }

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const result = Schema.safeParse(body)
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  const { completionId, reason } = result.data

  // Keep the row: mark it rejected instead of deleting it, so the player
  // sees why and the rejection is on the record. verified stays false, so
  // the award trigger (verified false -> true only) does not fire.
  const { data: rejected, error } = await supabase
    .from('chore_completions')
    .update({
      rejected_at: new Date().toISOString(),
      reject_reason: reason?.trim() ? reason.trim() : null,
      rejected_by: user.id,
    })
    .eq('id', completionId)
    .eq('household_id', profile.household_id)
    .eq('verified', false)
    .is('rejected_at', null)
    .select('id')

  if (error) {
    logError(new Error(error.message), { context: 'reject update error', code: error.code })
    return NextResponse.json({ error: 'Failed to reject completion.' }, { status: 500 })
  }

  if (!rejected || rejected.length === 0) {
    return NextResponse.json(
      { error: 'Completion not found, already approved, or already rejected.' },
      { status: 404 }
    )
  }

  return NextResponse.json({ success: true })
}
