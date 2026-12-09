import { NextResponse } from 'next/server'
import { z } from 'zod'
import { getAdminClient } from '@/lib/supabase/admin'
import { seedStoryChaptersForHousehold } from '@/lib/story/seed-chapters'
import { withApiMiddleware } from '@/lib/api/middleware'
import { logError } from '@/lib/errorMonitoring'

const SignupGmSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(8).max(72),
  householdName: z.string().min(2).max(60),
  displayName: z.string().min(2).max(40),
})

/**
 * POST /api/auth/signup-gm
 *
 * Creates a Game Master account end-to-end using the admin client so that
 * RLS policies never block the operation (they require an authenticated
 * session, which doesn't exist yet during signup).
 *
 * Flow:
 *  1. Admin creates the Supabase Auth user (email_confirm: true)
 *  2. Admin inserts the household row
 *  3. Admin inserts the GM profile row
 *  4. Returns success — the client then calls signInWithPassword to get a session
 *
 * Rolls back (deletes auth user) if any subsequent step fails.
 */
export async function POST(request: Request) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 5 }, csrf: false })
  if (err) return err

  try {
    return await handleSignup(request)
  } catch (err) {
    logError(err instanceof Error ? err : new Error(String(err)), { context: 'signup-gm unexpected crash' })
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'An unexpected server error occurred.' },
      { status: 500 },
    )
  }
}

async function handleSignup(request: Request) {
  // D-1 (docs/reviews/development-plan/08): who may use the hosted app?
  // Default is invite-only until the isolation test and the child-privacy
  // work are done. Set SIGNUP_OPEN=true to reopen public sign-up.
  if (process.env.SIGNUP_OPEN !== 'true') {
    return NextResponse.json(
      { error: 'Sign-up is invite-only. Ask a household to add you as a co-GM.' },
      { status: 403 },
    )
  }

  let body: unknown
  try { body = await request.json() } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const result = SignupGmSchema.safeParse(body)
  if (!result.success) {
    return NextResponse.json({ error: result.error.issues[0].message }, { status: 400 })
  }

  const { email, password, householdName, displayName } = result.data

  let admin
  try {
    admin = getAdminClient()
  } catch {
    return NextResponse.json(
      { error: 'Server configuration error: admin client unavailable. Please check SUPABASE_SERVICE_ROLE_KEY.' },
      { status: 500 },
    )
  }

  // 1. Create Auth user
  const { data: authData, error: authError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })

  if (authError) {
    if (
      authError.status === 422 ||
      authError.message.toLowerCase().includes('already registered') ||
      authError.message.toLowerCase().includes('already exists')
    ) {
      return NextResponse.json(
        { error: 'An account with this email already exists. Try logging in.' },
        { status: 409 }
      )
    }
    logError(authError, { context: 'signup-gm createUser failed', status: authError.status })
    return NextResponse.json({ error: 'Could not create account.' }, { status: 500 })
  }

  const userId = authData.user.id

  // 2. Create household
  const { data: households, error: householdError } = await admin
    .from('households')
    .insert({ name: householdName, created_by: userId })
    .select('id')

  if (householdError || !households || households.length === 0) {
    const { error: rollbackError } = await admin.auth.admin.deleteUser(userId)
    if (rollbackError) {
      logError(rollbackError, { context: 'signup-gm rollback deleteUser failed — orphaned auth user', userId })
    }
    logError(householdError ? new Error(householdError.message) : new Error('Household insert returned no rows.'), { context: 'signup-gm household insert failed', code: householdError?.code })
    return NextResponse.json({ error: 'Could not create household.' }, { status: 500 })
  }

  const householdId = households[0].id

  // 3. Create GM profile
  const username = `gm_${email.split('@')[0].toLowerCase().replace(/[^a-z0-9_]/g, '_')}_${Date.now().toString(36)}`

  const { error: profileError } = await admin
    .from('profiles')
    .insert({
      id: userId,
      household_id: householdId,
      display_name: displayName,
      username,
      role: 'gm',
    })

  if (profileError) {
    const { error: rollbackError } = await admin.auth.admin.deleteUser(userId)
    if (rollbackError) {
      logError(rollbackError, { context: 'signup-gm rollback deleteUser failed — orphaned auth user', userId })
    }
    logError(new Error(profileError.message), { context: 'signup-gm profile insert failed', code: profileError.code })
    return NextResponse.json({ error: 'Could not create profile.' }, { status: 500 })
  }

  // 4. Seed 52 story chapters for the new household. Best-effort: a failure
  // here leaves the household functional and an admin can re-run the seeder
  // via /api/admin/seed-story.
  try {
    await seedStoryChaptersForHousehold(admin, householdId)
  } catch (seedErr) {
    logError(seedErr instanceof Error ? seedErr : new Error(String(seedErr)), { context: 'signup-gm seedStoryChaptersForHousehold failed' })
  }

  return NextResponse.json({ success: true }, { status: 201 })
}
