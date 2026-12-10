// src/app/api/gm/ai-story/route.ts
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { getAdminClient } from '@/lib/supabase/admin'
import { withApiMiddleware } from '@/lib/api/middleware'

const Schema = z.object({
  enabled: z.boolean(),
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
    return { error: 'Forbidden: only GMs can change household settings.', status: 403, profile: null }
  }

  return { error: null, status: null, profile }
}

/**
 * GET /api/gm/ai-story
 *
 * Returns the household's AI storyteller setting.
 * Stored in households.settings.ai_story_enabled; absent means on.
 *
 * Protected: GM role required.
 */
export async function GET() {
  const { error, status, profile } = await verifyGm()
  if (error) return NextResponse.json({ error }, { status: status! })

  const admin = getAdminClient()
  const { data: household } = await admin
    .from('households')
    .select('settings')
    .eq('id', profile!.household_id)
    .single()

  const enabled = (household?.settings as { ai_story_enabled?: boolean } | null)?.ai_story_enabled !== false
  return NextResponse.json({ enabled })
}

/**
 * POST /api/gm/ai-story
 *
 * Sets the household's AI storyteller setting. When off, weekly victory
 * and opening narratives use the written fallback text instead of the AI,
 * and no child names or accomplishments leave the household.
 *
 * Protected: GM role required.
 */
export async function POST(request: Request) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 10 }, csrf: true })
  if (err) return err

  const { error, status, profile } = await verifyGm()
  if (error) return NextResponse.json({ error }, { status: status! })

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const result = Schema.safeParse(body)
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  const admin = getAdminClient()
  const { data: household } = await admin
    .from('households')
    .select('settings')
    .eq('id', profile!.household_id)
    .single()

  const currentSettings = household?.settings
  const settings = {
    ...(currentSettings && typeof currentSettings === 'object' && !Array.isArray(currentSettings)
      ? currentSettings
      : {}),
    ai_story_enabled: result.data.enabled,
  }
  const { error: updateError } = await admin
    .from('households')
    .update({ settings })
    .eq('id', profile!.household_id)

  if (updateError) {
    return NextResponse.json({ error: 'Failed to save setting.' }, { status: 500 })
  }

  return NextResponse.json({ success: true, enabled: result.data.enabled })
}
