import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient } from '@/lib/supabase/admin'
import { withApiMiddleware } from '@/lib/api/middleware'
import { logError } from '@/lib/errorMonitoring'

const Schema = z.object({
  choreId: z.string().uuid('choreId must be a valid UUID'),
})

/**
 * POST /api/chores/complete
 *
 * Server-side authority for marking a chore complete (migration 034).
 *
 * Before 034 the client inserted into `chore_completions` directly,
 * supplying its own xp_awarded / gold_awarded. The INSERT policy and grant
 * are now revoked, so this route is the only writer: it verifies the chore
 * is active, in the caller's household, and (if assigned) assigned to the
 * caller, then derives the rewards from the chore row itself and inserts
 * through the service-role admin client.
 *
 * GM approve/reject stay on /api/chores/approve + /api/chores/reject.
 *
 * Returns the created completion row (the shape the client expects), or
 * an error status.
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
    return NextResponse.json({ error: 'Only players can complete chores.' }, { status: 403 })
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

  const { choreId } = result.data

  // ── Load the chore — must be active, own household, own assignment ───
  // SELECT stays on the user client: chores_select is household-scoped
  // and unchanged, so a foreign chore id reads as "not found" here.
  const { data: chore, error: choreError } = await supabase
    .from('chores')
    .select('id, household_id, is_active, assigned_to, xp_reward, gold_reward')
    .eq('id', choreId)
    .maybeSingle()

  if (choreError) {
    logError(new Error(choreError.message), { context: 'chores/complete chore query failed', code: choreError.code })
    return NextResponse.json({ error: 'Failed to look up the chore.' }, { status: 500 })
  }

  if (!chore || chore.household_id !== profile.household_id) {
    return NextResponse.json({ error: 'Chore not found in your household.' }, { status: 404 })
  }

  if (!chore.is_active) {
    return NextResponse.json({ error: 'This chore is no longer active.' }, { status: 400 })
  }

  if (chore.assigned_to && chore.assigned_to !== user.id) {
    return NextResponse.json({ error: 'This chore is assigned to another player.' }, { status: 403 })
  }

  // ── Persist — server-derived rewards, admin client (RLS blocks clients)
  const admin = getAdminClient()
  const { data: completion, error: insertError } = await admin
    .from('chore_completions')
    .insert({
      chore_id: chore.id,
      player_id: user.id,
      household_id: profile.household_id,
      xp_awarded: chore.xp_reward,
      gold_awarded: chore.gold_reward,
    })
    .select('id, chore_id, player_id, household_id, completed_at, verified, xp_awarded, gold_awarded')
    .single()

  if (insertError || !completion) {
    logError(new Error(insertError?.message ?? 'no row returned'), {
      context: 'chores/complete insert failed',
      code: insertError?.code,
      choreId,
    })
    return NextResponse.json({ error: 'Failed to save the completion.' }, { status: 500 })
  }

  return NextResponse.json(completion)
}
