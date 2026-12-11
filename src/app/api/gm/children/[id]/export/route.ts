// src/app/api/gm/children/[id]/export/route.ts
import { NextResponse } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient } from '@/lib/supabase/admin'
import { withApiMiddleware } from '@/lib/api/middleware'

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
    return { error: 'Forbidden: only GMs can export a child\'s data.', status: 403, profile: null }
  }

  return { error: null, status: null, profile }
}

/**
 * Fetch every row of one table for the child. A missing table (or any
 * query error) yields an empty list plus a note instead of failing the
 * whole export — the parent still gets everything that exists.
 */
async function safeSelect(
  admin: ReturnType<typeof getAdminClient>,
  table: string,
  columns: string,
  playerId: string,
): Promise<{ rows: unknown[]; note: string | null }> {
  // `purchases` and `player_inventory` are legacy tables that exist in the
  // database but were never added to the generated Database type, so the
  // typed client rejects them by name. One untyped escape hatch inside
  // this helper keeps every table query uniform; results are still
  // validated by the error check below.
  const { data, error } = await (admin as any).from(table).select(columns).eq('player_id', playerId)
  if (error) {
    return { rows: [], note: `${table}: unavailable (${error.message})` }
  }
  return { rows: (data ?? []) as unknown[], note: null }
}

/**
 * GET /api/gm/children/[id]/export
 *
 * Returns one child's data as a JSON download: profile, chore completions
 * (including rejection reasons), Academy completions, redemptions,
 * purchases, inventory, story progress, lore milestones, and the
 * append-only xp_ledger (migration 033).
 *
 * Protected: GM role required, and the child must belong to the GM's
 * household.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const err = await withApiMiddleware(_request, { rateLimit: { maxRequests: 10 }, csrf: false })
  if (err) return err

  const { error, status, profile } = await verifyGm()
  if (error) return NextResponse.json({ error }, { status: status! })

  const { id: playerId } = await params
  const admin = getAdminClient()

  const { data: child } = await admin
    .from('profiles')
    .select('id, household_id, display_name, username, role, age, avatar_config, avatar_class, xp_total, xp_available, level, gold, story_chapter, created_at')
    .eq('id', playerId)
    .eq('household_id', profile!.household_id)
    .eq('role', 'player')
    .single()

  if (!child) {
    return NextResponse.json({ error: 'Child not found in your household.' }, { status: 404 })
  }

  const notes: string[] = []

  // Chore completions, with the chore title joined in; fall back to the
  // bare rows if the embed fails for any reason.
  let chores = await safeSelect(
    admin,
    'chore_completions',
    'id, chore_id, completed_at, verified, verified_at, xp_awarded, gold_awarded, rejected_at, reject_reason, rejected_by, chores(title)',
    playerId,
  )
  if (chores.note) {
    notes.push(chores.note)
    chores = await safeSelect(
      admin,
      'chore_completions',
      'id, chore_id, completed_at, verified, verified_at, xp_awarded, gold_awarded, rejected_at, reject_reason, rejected_by',
      playerId,
    )
    if (chores.note) notes.push(chores.note)
  }

  // Academy completions, with the challenge title/subject joined in.
  let edu = await safeSelect(
    admin,
    'edu_completions',
    'id, challenge_id, score, completed_at, xp_awarded, edu_challenges(title, subject)',
    playerId,
  )
  if (edu.note) {
    notes.push(edu.note)
    edu = await safeSelect(
      admin,
      'edu_completions',
      'id, challenge_id, score, completed_at, xp_awarded',
      playerId,
    )
    if (edu.note) notes.push(edu.note)
  }

  const redemptions = await safeSelect(admin, 'redemptions', 'id, reward_id, status, created_at, approved_at', playerId)
  if (redemptions.note) notes.push(redemptions.note)

  const purchases = await safeSelect(admin, 'purchases', 'id, item_id, purchased_at, redeemed, redeemed_at', playerId)
  if (purchases.note) notes.push(purchases.note)

  const inventory = await safeSelect(admin, 'inventory', 'id, item_name, item_type, description, equipped, acquired_at', playerId)
  if (inventory.note) notes.push(inventory.note)

  const playerInventory = await safeSelect(admin, 'player_inventory', 'id, reward_id, created_at', playerId)
  if (playerInventory.note) notes.push(playerInventory.note)

  const storyProgress = await safeSelect(admin, 'story_progress', 'id, chapter_id, contribution_xp, unlocked_at', playerId)
  if (storyProgress.note) notes.push(storyProgress.note)

  const loreMilestones = await safeSelect(admin, 'lore_milestones', 'id, chapter_id, text, created_at', playerId)
  if (loreMilestones.note) notes.push(loreMilestones.note)

  // Append-only XP/gold ledger (migration 033): one row per award, spend,
  // adjustment or reversal. Read as part of the export so the balances on
  // the profile can be audited against the history that produced them.
  const xpLedger = await safeSelect(
    admin,
    'xp_ledger',
    'id, source_type, source_id, xp, gold, reason, reversal_of, reversed_by, created_at',
    playerId,
  )
  if (xpLedger.note) notes.push(xpLedger.note)

  const payload = {
    exported_at: new Date().toISOString(),
    exported_by_household_id: profile!.household_id,
    app: 'Quest Forge: The Emberlight Chronicles',
    profile: child,
    chore_completions: chores.rows,
    edu_completions: edu.rows,
    redemptions: redemptions.rows,
    purchases: purchases.rows,
    inventory: inventory.rows,
    player_inventory: playerInventory.rows,
    story_progress: storyProgress.rows,
    lore_milestones: loreMilestones.rows,
    xp_ledger: xpLedger.rows,
    meta: {
      notes: [
        'The xp_ledger section is the append-only XP/gold history (migration 033): one row per award, spend, adjustment, or reversal. Summing it explains the xp_total / xp_available / gold balances on the profile record.',
        ...notes,
      ],
    },
  }

  const filenameDate = new Date().toISOString().slice(0, 10)
  const filename = `quest-forge-${child.username}-export-${filenameDate}.json`

  return new NextResponse(JSON.stringify(payload, null, 2), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Content-Disposition': `attachment; filename="${filename}"`,
    },
  })
}
