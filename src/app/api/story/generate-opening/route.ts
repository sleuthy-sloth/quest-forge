import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { generateOpeningNarrative } from '@/lib/ai/story'
import { householdAiQuota, bumpHouseholdAiUsage } from '@/lib/ai/household-quota'
import bossesRaw from '@/lore/bosses.json'
import { withApiMiddleware, AI_MAX_BODY_SIZE } from '@/lib/api/middleware'

export const maxDuration = 60

const Schema = z.object({
  chapterId: z.string().uuid('Invalid chapter ID'),
})

export async function POST(request: Request) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 20 }, csrf: true, bodyLimit: AI_MAX_BODY_SIZE })
  if (err) return err

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()

  if (!user) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const result = Schema.safeParse(body)
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  const { chapterId } = result.data

  // Fetch profile to get household_id and verify GM role
  const { data: profile } = await supabase
    .from('profiles')
    .select('household_id, role')
    .eq('id', user.id)
    .single()

  if (!profile || profile.role !== 'gm') {
    return NextResponse.json({ error: 'Only GMs can generate intros.' }, { status: 403 })
  }

  // AI storyteller opt-out: households.settings.ai_story_enabled, default on.
  const { data: household } = await supabase
    .from('households')
    .select('settings')
    .eq('id', profile.household_id)
    .single()
  const aiEnabled = (household?.settings as { ai_story_enabled?: boolean } | null)?.ai_story_enabled !== false

  // S8: the intro's AI narration burns the household's own budget.
  // Skipped when the storyteller is off — no AI call is made at all.
  if (aiEnabled && !(await householdAiQuota(profile.household_id))) {
    return NextResponse.json({ error: 'Your household has used its daily AI allowance. Try again tomorrow.' }, { status: 429 })
  }

  // Fetch chapter
  const { data: chapter, error: chapterError } = await supabase
    .from('story_chapters')
    .select('*')
    .eq('id', chapterId)
    .eq('household_id', profile.household_id)
    .single()

  if (chapterError || !chapter) {
    return NextResponse.json({ error: 'Chapter not found.' }, { status: 404 })
  }

  // Find region/arc context from lore
  const loreBoss = (bossesRaw.bosses as any[]).find(b => b.week === chapter.week_number)
  const loreArc = loreBoss ? (bossesRaw.arcs as any[]).find(a => a.arc_number === loreBoss.arc) : null

  const narrative = await generateOpeningNarrative(
    {
      name: chapter.boss_name ?? 'The Unknown Threat',
      description: chapter.boss_description,
      weekNumber: chapter.week_number,
    },
    loreArc?.region ?? 'Embervale',
    loreArc?.name ?? 'The Saga',
    { aiEnabled },
  )
  if (aiEnabled) await bumpHouseholdAiUsage(profile.household_id)

  // We don't persist automatically here; the GM can edit/save from the UI
  return NextResponse.json({ narrative })
}
