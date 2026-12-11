import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

const mockGetUser = vi.fn()
const mockProfileSingle = vi.fn()
const mockChallengeSingle = vi.fn()
const mockInsert = vi.fn()

function makeChain(singleFn: () => unknown) {
  const chain: Record<string, unknown> = {}
  chain.select = vi.fn(() => chain)
  chain.eq = vi.fn(() => chain)
  chain.single = singleFn
  return chain
}

vi.mock('@/lib/supabase/server', () => ({
  createClient: vi.fn(() => ({
    auth: { getUser: mockGetUser },
    from: (table: string) => {
      if (table === 'profiles') return makeChain(mockProfileSingle)
      throw new Error(`unexpected table ${table}`)
    },
  })),
}))

// Migration 034: the challenge read (with the server-only correct_answer
// column) and the completion insert both go through the admin client.
vi.mock('@/lib/supabase/admin', () => ({
  getAdminClient: vi.fn(() => ({
    from: (table: string) => {
      if (table === 'edu_challenges') return makeChain(mockChallengeSingle)
      if (table === 'edu_completions') return { insert: mockInsert }
      throw new Error(`unexpected table ${table}`)
    },
  })),
}))

// Import is hoisted below vi.mock by vitest, so the mock is active.
import { POST } from '@/app/api/edu/submit/route'

const CHALLENGE_ID = '550e8400-e29b-41d4-a716-446655440000'
const PLAYER_ID = 'player-abc-123'
const HOUSEHOLD_ID = 'household-xyz-789'

function createRequest(body: unknown): NextRequest {
  return {
    json: vi.fn().mockResolvedValue(body),
    headers: new Headers({ 'content-type': 'application/json' }),
  } as unknown as NextRequest
}

function createInvalidRequest(): NextRequest {
  return {
    json: vi.fn().mockRejectedValue(new Error('Bad JSON')),
    headers: new Headers({ 'content-type': 'application/json' }),
  } as unknown as NextRequest
}

beforeEach(() => {
  mockGetUser.mockReset()
  mockProfileSingle.mockReset()
  mockChallengeSingle.mockReset()
  mockInsert.mockReset()

  mockGetUser.mockResolvedValue({
    data: { user: { id: PLAYER_ID } },
  })
  mockProfileSingle.mockResolvedValue({
    data: { id: PLAYER_ID, role: 'player', household_id: HOUSEHOLD_ID },
    error: null,
  })
  mockChallengeSingle.mockResolvedValue({
    data: {
      id: CHALLENGE_ID,
      xp_reward: 20,
      correct_answer: '21',
    },
    error: null,
  })
  mockInsert.mockResolvedValue({ error: null })
})

// ── Auth guards ─────────────────────────────────────────────────────────────

describe('POST /api/edu/submit — auth', () => {
  it('returns 401 when user is not authenticated', async () => {
    mockGetUser.mockResolvedValue({ data: { user: null } })

    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(401)
    expect(json.error).toBe('Unauthorized.')
  })

  it('returns 403 when the caller is not a player', async () => {
    mockProfileSingle.mockResolvedValue({
      data: { id: PLAYER_ID, role: 'gm', household_id: HOUSEHOLD_ID },
      error: null,
    })

    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(403)
    expect(json.error).toContain('Only players')
  })
})

// ── Input validation ────────────────────────────────────────────────────────

describe('POST /api/edu/submit — validation', () => {
  it('returns 400 for invalid JSON body', async () => {
    const req = createInvalidRequest()
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toBe('Invalid request body.')
  })

  it('returns 400 when challengeId is missing', async () => {
    const req = createRequest({ selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toBeDefined()
  })

  it('returns 400 for non-UUID challengeId', async () => {
    const req = createRequest({ challengeId: 'not-a-uuid', selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toContain('challengeId')
  })

  it('returns 400 when selectedAnswer is missing', async () => {
    const req = createRequest({ challengeId: CHALLENGE_ID })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(400)
    expect(json.error).toBeDefined()
  })
})

// ── Server-side answer checking (§1.1) ─────────────────────────────────────

describe('POST /api/edu/submit — server-side checking', () => {
  it('returns 404 when the challenge is not found', async () => {
    mockChallengeSingle.mockResolvedValue({ data: null, error: { message: 'not found' } })

    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(404)
    expect(json.error).toBe('Challenge not found.')
  })

  it('awards the challenge xp_reward when the answer matches the stored key', async () => {
    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.correct).toBe(true)
    expect(json.xpAwarded).toBe(20)
    // The key is revealed only AFTER grading (034).
    expect(json.correctAnswer).toBe('21')

    // Server-derived values only: score + XP come from the challenge row,
    // player + household from the authenticated session — never the client.
    expect(mockInsert).toHaveBeenCalledWith({
      household_id: HOUSEHOLD_ID,
      challenge_id: CHALLENGE_ID,
      player_id: PLAYER_ID,
      score: 1,
      completed_at: expect.any(String),
      xp_awarded: 20,
    })
  })

  it('awards 0 XP when the answer does not match the stored key', async () => {
    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '18' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.success).toBe(true)
    expect(json.correct).toBe(false)
    expect(json.xpAwarded).toBe(0)

    expect(mockInsert).toHaveBeenCalledWith({
      household_id: HOUSEHOLD_ID,
      challenge_id: CHALLENGE_ID,
      player_id: PLAYER_ID,
      score: 0,
      completed_at: expect.any(String),
      xp_awarded: 0,
    })
  })

  it('returns 500 when the challenge has no answer key', async () => {
    mockChallengeSingle.mockResolvedValue({
      data: { id: CHALLENGE_ID, xp_reward: 20, correct_answer: null },
      error: null,
    })

    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(500)
    expect(json.error).toBe('Challenge has no answer key.')
    expect(mockInsert).not.toHaveBeenCalled()
  })

  it('returns 500 when the insert fails', async () => {
    mockInsert.mockResolvedValue({ error: { message: 'DB connection failed', code: '08006' } })

    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(500)
    expect(json.error).toBe('Failed to save answer.')
  })
})


// ── One XP per question (migration 031) ────────────────────────────────────

describe('POST /api/edu/submit — repeat answers', () => {
  it('accepts a repeat correct answer but awards no XP again', async () => {
    mockInsert.mockResolvedValue({ error: { message: 'duplicate key value', code: '23505' } })

    const req = createRequest({ challengeId: CHALLENGE_ID, selectedAnswer: '21' })
    const res = await POST(req)
    const json = await res.json()

    expect(res.status).toBe(200)
    expect(json.correct).toBe(true)
    expect(json.xpAwarded).toBe(0)
  })
})
