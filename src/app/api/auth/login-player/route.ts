import { NextResponse } from 'next/server'
import { getAdminClient } from '@/lib/supabase/admin'
import { withApiMiddleware } from '@/lib/api/middleware'
import { logError } from '@/lib/errorMonitoring'

/**
 * POST /api/auth/login-player
 *
 * Username/password sign-in for child accounts, done entirely server-side.
 * Replaces /api/auth/lookup-username, which resolved a username to the
 * internal auth email and handed it to the browser — a household id (and an
 * email shape) leak, and it made the browser the actor of the sign-in.
 *
 * Body: { username: string, password: string }
 *
 * The admin client resolves the player profile by username, derives the
 * internal auth email (`username@household-id.questforge.local`), performs
 * the password grant server-side, and returns ONLY session tokens — never
 * the email, never the household id. Every failure path (unknown username,
 * wrong password, GM account, disabled account) is the same generic 401 so
 * nothing can be enumerated.
 */
export async function POST(request: Request) {
  const err = await withApiMiddleware(request, { rateLimit: { maxRequests: 30 }, csrf: false })
  if (err) return err

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: 'Invalid request body.' }, { status: 400 })
  }

  const record = body as Record<string, unknown>
  const username = typeof record.username === 'string' ? record.username.trim().toLowerCase() : null
  const password = typeof record.password === 'string' ? record.password : null

  if (!username || username.length < 1 || !password) {
    return NextResponse.json({ error: 'Invalid username or password.' }, { status: 401 })
  }

  let admin
  try {
    admin = getAdminClient()
  } catch (err) {
    logError(err instanceof Error ? err : new Error(String(err)), { context: 'login-player admin client init failed' })
    return NextResponse.json({ error: 'Invalid username or password.' }, { status: 401 })
  }

  const { data: profile, error: profileError } = await admin
    .from('profiles')
    .select('id, username, household_id, role')
    .eq('username', username)
    .eq('role', 'player')
    .single()

  if (profileError) {
    logError(new Error(profileError.message), { context: 'login-player profile query failed', code: profileError.code })
  }

  if (!profile) {
    return NextResponse.json({ error: 'Invalid username or password.' }, { status: 401 })
  }

  // The internal email used when the child account was created. Never sent
  // to the client — it encodes the household id.
  const email = `${profile.username}@${profile.household_id}.questforge.local`

  const { data, error: signInError } = await admin.auth.signInWithPassword({
    email,
    password,
  })

  if (signInError || !data?.session) {
    return NextResponse.json({ error: 'Invalid username or password.' }, { status: 401 })
  }

  // Tokens only. The auth user object carries the internal email, so it is
  // not forwarded.
  return NextResponse.json({
    session: {
      access_token: data.session.access_token,
      refresh_token: data.session.refresh_token,
      expires_in: data.session.expires_in,
      token_type: data.session.token_type,
    },
    user: { id: data.user?.id ?? profile.id },
  })
}
