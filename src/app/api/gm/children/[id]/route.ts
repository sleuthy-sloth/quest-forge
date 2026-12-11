// src/app/api/gm/children/[id]/route.ts
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient } from '@/lib/supabase/admin'
import { withApiMiddleware } from '@/lib/api/middleware'
import { logError } from '@/lib/errorMonitoring'

const Schema = z.object({
  // Typed confirmation: the GM must type the child's username exactly.
  confirmUsername: z.string().min(1, 'Type the child\'s username to confirm.'),
})

async function verifyGm() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Unauthorized.', status: 401, profile: null }

  const { data: profile } = await supabase
    .from('profiles')
    .select('id, role, household_id')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'gm') {
    return { error: 'Forbidden: only GMs can delete a child.', status: 403, profile: null }
  }

  return { error: null, status: null, profile }
}

// Every table that holds rows scoped to one player. All of these also
// have ON DELETE CASCADE from profiles(id), so deleting the profile is a
// backstop — but we delete explicitly first so we can report exact counts.
const PLAYER_TABLES = [
  'chore_completions',
  'edu_completions',
  'redemptions',
  'purchases',
  'inventory',
  'player_inventory',
  'story_progress',
  'lore_milestones',
  // Append-only XP/gold audit ledger (migration 033) — included so the
  // reported counts match everything the child actually owns.
  'xp_ledger',
] as const

/**
 * DELETE /api/gm/children/[id]
 *
 * Permanently deletes one child: all of their rows across every
 * player-scoped table, then their profile row, then their login
 * (Supabase Auth user). Only reversible by re-creating the child.
 *
 * Body: { confirmUsername } — must match the child's username exactly
 * (case-insensitive). This is checked server-side, not just in the UI.
 *
 * No new migration is required: every table deleted here already exists.
 *
 * Protected: GM role required, and the child must belong to the GM's
 * household. Returns per-table deletion counts in `deleted`.
 */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 10 }, csrf: true })
  if (err) return err

  const { error, status, profile } = await verifyGm()
  if (error) return NextResponse.json({ error }, { status: status! })

  const { id: playerId } = await params
  const admin = getAdminClient()

  const { data: child } = await admin
    .from('profiles')
    .select('id, display_name, username')
    .eq('id', playerId)
    .eq('household_id', profile!.household_id)
    .eq('role', 'player')
    .single()

  if (!child) {
    return NextResponse.json({ error: 'Child not found in your household.' }, { status: 404 })
  }

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const result = Schema.safeParse(body)
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  if (result.data.confirmUsername.trim().toLowerCase() !== child.username.toLowerCase()) {
    return NextResponse.json(
      { error: 'Confirmation does not match the child\'s username. Nothing was deleted.' },
      { status: 400 },
    )
  }

  const deleted: Record<string, number> = {}
  const warnings: string[] = []

  // 1. Delete the child's rows table by table, counting each one.
  // A table that errors (e.g. it does not exist in this database) is
  // recorded as a warning and skipped — the profile delete below still
  // removes those rows via ON DELETE CASCADE.
  for (const table of PLAYER_TABLES) {
    // `purchases` and `player_inventory` are legacy tables that exist in
    // the database but were never added to the generated Database type, so
    // the typed client rejects them by name. One untyped escape hatch here
    // keeps the loop uniform (precedent: `as any` in the household route).
    const { data, error: deleteError } = await (admin as any)
      .from(table)
      .delete()
      .eq('player_id', playerId)
      .select('id')
    if (deleteError) {
      warnings.push(`${table}: could not delete directly (${deleteError.message}); will rely on cascade from the profile delete.`)
      deleted[table] = 0
      logError(new Error(deleteError.message), { context: `child delete: ${table}`, code: deleteError.code })
    } else {
      deleted[table] = data?.length ?? 0
    }
  }

  // 2. Delete the profile row itself.
  const { error: profileError } = await admin
    .from('profiles')
    .delete()
    .eq('id', playerId)
  if (profileError) {
    logError(new Error(profileError.message), { context: 'child delete: profile', code: profileError.code })
    return NextResponse.json(
      { error: 'Failed to delete the child\'s profile. Some of their rows may already have been deleted.', deleted, warnings },
      { status: 500 },
    )
  }
  deleted.profiles = 1

  // 3. Delete the login (Supabase Auth user). The username/password login
  // stops working the moment this succeeds.
  const { error: authError } = await admin.auth.admin.deleteUser(playerId)
  if (authError) {
    warnings.push(`Login could not be removed (${authError.message}). The profile and all of the child's data are deleted, but the sign-in account may still exist — remove it from Supabase Auth manually.`)
    logError(new Error(authError.message), { context: 'child delete: auth user' })
  }

  return NextResponse.json({
    success: true,
    display_name: child.display_name,
    username: child.username,
    deleted,
    warnings,
    notes: [
      'Chores this child created or was assigned to are kept, but no longer name them (their creator/assignee becomes blank).',
      'Deletion is permanent. The only way back is to re-create the child as a new adventurer.',
    ],
  })
}
