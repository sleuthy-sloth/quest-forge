// T1/T2/T3/T4 from docs/reviews/development-plan/06-testing-and-ci.md
//
// Two-household isolation test: runs against a local Supabase stack
// (`supabase start` + `supabase db reset`), creates two complete households
// through the service role, then — as each household's real signed-in users —
// asserts that household A cannot read, insert, update or delete anything
// belonging to household B, that a player cannot change their own XP, gold,
// role or household (T2), that the purchase RPC refuses another player's id
// and deal_boss_damage is not directly callable (T3), and that the reward
// triggers derive rewards server-side (T4).
//
// Run: node supabase/tests/isolation.test.mjs
// Env: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
//      (defaults target a standard local stack)

import { createClient } from '@supabase/supabase-js'
import assert from 'node:assert/strict'

// Standard well-known local dev keys (supabase start defaults).
const LOCAL_ANON =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'
const LOCAL_SERVICE =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImV4cCI6MTk4MzgxMjk5OX0.EGIM96RAZx35lJzdJsyH-qQwv8Hdp7fsn3W0YpN81IU'

const URL = process.env.SUPABASE_URL ?? 'http://127.0.0.1:54321'
const ANON = process.env.SUPABASE_ANON_KEY ?? LOCAL_ANON
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY ?? LOCAL_SERVICE

const admin = createClient(URL, SERVICE, {
  auth: { autoRefreshToken: false, persistSession: false },
})

const runId = Date.now().toString(36)
const PASSWORD = 'isolation-test-pass-16'
let passed = 0
let failed = 0
const failures = []

async function t(name, fn) {
  try {
    await fn()
    passed++
    console.log(`  ok  ${name}`)
  } catch (e) {
    failed++
    failures.push(name)
    console.error(`  FAIL ${name}: ${e.message}`)
  }
}

// ── fixtures ─────────────────────────────────────────────────────────────────

async function makeUser(role, tag) {
  const email = `${role}_${tag}_${runId}@isolation.test`
  const { data, error } = await admin.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
  })
  assert.ifError(error)
  return data.user
}

async function makeHousehold(tag) {
  const gm = await makeUser('gm', tag)
  const player = await makeUser('player', tag)

  const { data: hh, error: hhErr } = await admin
    .from('households')
    .insert({ name: `Isolation ${tag}`, created_by: gm.id })
    .select('id')
    .single()
  assert.ifError(hhErr)

  for (const [user, role] of [
    [gm, 'gm'],
    [player, 'player'],
  ]) {
    const { error } = await admin.from('profiles').insert({
      id: user.id,
      household_id: hh.id,
      display_name: `${role} ${tag}`,
      username: `${role}_${tag}_${runId}`,
      role,
      age: role === 'player' ? 9 : null,
    })
    assert.ifError(error)
  }

  const { data: chore, error: choreErr } = await admin
    .from('chores')
    .insert({
      household_id: hh.id,
      title: `Chore ${tag}`,
      xp_reward: 7,
      gold_reward: 2,
      assigned_to: player.id,
      recurrence: 'daily',
      difficulty: 'easy',
      created_by: gm.id,
    })
    .select('id, xp_reward, gold_reward')
    .single()
  assert.ifError(choreErr)

  const { data: quest, error: questErr } = await admin
    .from('quests')
    .insert({
      household_id: hh.id,
      created_by: gm.id,
      title: `Quest ${tag}`,
      xp_reward: 5,
      is_boss: true,
      boss_hp: 200,
      boss_current_hp: 200,
      difficulty: 'medium',
    })
    .select('id')
    .single()
  assert.ifError(questErr)

  const { data: reward, error: rewardErr } = await admin
    .from('rewards')
    .insert({
      household_id: hh.id,
      title: `Reward ${tag}`,
      description: 'test reward',
      cost_gold: 1,
      cost_xp: 0,
      category: 'real_reward',
      created_by: gm.id,
    })
    .select('id')
    .single()
  assert.ifError(rewardErr)

  const { data: chapter, error: chapterErr } = await admin
    .from('story_chapters')
    .insert({
      household_id: hh.id,
      week_number: 0,
      chapter_number: 0,
      title: `Chapter ${tag}`,
      boss_name: 'Test Boss',
      boss_hp: 100,
      boss_current_hp: 100,
    })
    .select('id')
    .single()
  assert.ifError(chapterErr)

  const { error: progErr } = await admin.from('story_progress').insert({
    household_id: hh.id,
    player_id: player.id,
    chapter_id: chapter.id,
    contribution_xp: 0,
  })
  assert.ifError(progErr)

  const { data: invRow, error: invErr } = await admin
    .from('inventory')
    .insert({
      household_id: hh.id,
      player_id: player.id,
      item_name: `Item ${tag}`,
      item_type: 'cosmetic',
    })
    .select('id')
    .single()
  assert.ifError(invErr)

  const { error: redErr } = await admin.from('redemptions').insert({
    household_id: hh.id,
    player_id: player.id,
    reward_id: reward.id,
  })
  assert.ifError(redErr)

  const { data: compRow, error: compErr } = await admin
    .from('chore_completions')
    .insert({
      household_id: hh.id,
      chore_id: chore.id,
      player_id: player.id,
    })
    .select('id')
    .single()
  assert.ifError(compErr)

  return { hh, gm, player, chore, quest, reward, chapter, inventory: invRow, completion: compRow }
}

// Global edu challenges, shared by both households. Migration 034: the
// answer key lives in the server-only correct_answer COLUMN, not in the
// public content jsonb — so the fixtures write it there too.
async function makeChallenge(tag) {
  const { data, error } = await admin
    .from('edu_challenges')
    .insert({
      title: `Challenge ${tag} ${runId}`,
      subject: 'math',
      age_tier: 'junior',
      difficulty: 1,
      xp_reward: 5,
      challenge_type: 'quiz',
      correct_answer: '2',
      content: { question: '1+1?', explanation: 'one plus one is two' },
    })
    .select('id, xp_reward')
    .single()
  assert.ifError(error)
  return data
}

async function signIn(user) {
  const client = createClient(URL, ANON)
  const { data, error } = await client.auth.signInWithPassword({
    email: user.email,
    password: PASSWORD,
  })
  assert.ifError(error)
  // supabase-js stores the session on the client and sends it as the user.
  return client
}

// ── main ─────────────────────────────────────────────────────────────────────

const A = await makeHousehold('a')
const B = await makeHousehold('b')
const challenge = await makeChallenge('c1') // used by the T4/new cases below
const challenge2 = await makeChallenge('c2') // spare, keeps 031 unique-index cases independent

const playerA = await signIn(A.player)
const gmA = await signIn(A.gm)

const B_TABLES = [
  'chores',
  'quests',
  'rewards',
  'redemptions',
  'inventory',
  'story_chapters',
  'story_progress',
  'chore_completions',
  'edu_completions',
]

console.log(`\nIsolation test — household A users vs household B (run ${runId})`)

// T1: cross-household reads return zero rows.
for (const table of B_TABLES) {
  await t(`T1 read ${table} (B rows invisible)`, async () => {
    const { data, error } = await playerA
      .from(table)
      .select('id')
      .eq('household_id', B.hh.id)
    assert.ifError(error)
    assert.equal(data.length, 0, `expected 0 rows, got ${JSON.stringify(data)}`)
  })
}

await t('T1 read profiles (B profiles invisible)', async () => {
  const { data, error } = await playerA.from('profiles').select('id').eq('id', B.player.id)
  assert.ifError(error)
  assert.equal(data.length, 0)
})

await t('T1 read households (B household invisible)', async () => {
  const { data, error } = await playerA.from('households').select('id').eq('id', B.hh.id)
  assert.ifError(error)
  assert.equal(data.length, 0)
})

// T1: cross-household inserts are refused.
await t('T1 insert chore into B refused (player)', async () => {
  const { error } = await playerA.from('chore_completions').insert({
    household_id: B.hh.id,
    chore_id: B.chore.id,
    player_id: B.player.id,
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert edu completion into B refused (player)', async () => {
  const { error } = await playerA.from('edu_completions').insert({
    household_id: B.hh.id,
    challenge_id: challenge.id,
    player_id: B.player.id,
    score: 1,
    xp_awarded: B.chore.xp_reward,
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert chore into B refused (GM of A)', async () => {
  const { error } = await gmA.from('chores').insert({
    household_id: B.hh.id,
    title: 'forged',
    xp_reward: 1,
    recurrence: 'daily',
    difficulty: 'easy',
    created_by: A.gm.id,
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert quest into B refused (GM of A)', async () => {
  const { error } = await gmA.from('quests').insert({
    household_id: B.hh.id,
    created_by: A.gm.id,
    title: 'forged',
    xp_reward: 1,
    difficulty: 'medium',
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert reward into B refused (GM of A)', async () => {
  const { error } = await gmA.from('rewards').insert({
    household_id: B.hh.id,
    title: 'forged',
    cost_gold: 1,
    created_by: A.gm.id,
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert story chapter into B refused (GM of A)', async () => {
  const { error } = await gmA.from('story_chapters').insert({
    household_id: B.hh.id,
    week_number: 9,
    chapter_number: 9,
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert story progress into B refused (player)', async () => {
  const { error } = await playerA.from('story_progress').insert({
    household_id: B.hh.id,
    player_id: B.player.id,
    chapter_id: B.chapter.id,
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert inventory into B refused (player)', async () => {
  const { error } = await playerA.from('inventory').insert({
    household_id: B.hh.id,
    player_id: B.player.id,
    item_name: 'forged',
    item_type: 'cosmetic',
  })
  assert.ok(error, 'insert should be refused')
})

await t('T1 insert redemption into B refused (player)', async () => {
  const { error } = await playerA.from('redemptions').insert({
    household_id: B.hh.id,
    player_id: B.player.id,
    reward_id: B.reward.id,
  })
  assert.ok(error, 'insert should be refused')
})

// T1: cross-household updates affect zero rows.
for (const [table, target] of [
  ['chores', B.chore],
  ['quests', B.quest],
  ['rewards', B.reward],
  ['story_chapters', B.chapter],
]) {
  await t(`T1 update ${table} in B affects 0 rows (GM of A)`, async () => {
    const { data, error } = await gmA
      .from(table)
      .update({ title: 'forged' })
      .eq('id', target.id)
      .select('id')
    assert.ifError(error)
    assert.equal(data.length, 0)
  })
}

await t('T1 update B profile affects 0 rows (player)', async () => {
  const { data, error } = await playerA
    .from('profiles')
    .update({ display_name: 'forged' })
    .eq('id', B.player.id)
    .select('id')
  assert.ifError(error)
  assert.equal(data.length, 0)
})

await t('T1 verify B completion affects 0 rows (GM of A)', async () => {
  const { data, error } = await gmA
    .from('chore_completions')
    .update({ verified: true })
    .eq('id', B.completion.id)
    .select('id')
  assert.ifError(error)
  assert.equal(data.length, 0)
})

// T1: cross-household deletes affect zero rows.
await t('T1 delete B chore affects 0 rows (GM of A)', async () => {
  const { data, error } = await gmA.from('chores').delete().eq('id', B.chore.id).select('id')
  assert.ifError(error)
  assert.equal(data.length, 0)
})

await t('T1 delete B inventory affects 0 rows (player)', async () => {
  const { data, error } = await playerA
    .from('inventory')
    .delete()
    .eq('id', B.inventory.id)
    .select('id')
  assert.ifError(error)
  assert.equal(data.length, 0)
})

// T2: a player cannot change their own privileged columns (028 column grants).
for (const [column, value] of [
  ['xp_total', 99999],
  ['xp_available', 99999],
  ['gold', 99999],
  ['level', 99],
  ['role', 'gm'],
  ['household_id', B.hh.id],
  ['story_chapter', 99],
]) {
  await t(`T2 player cannot set own ${column}`, async () => {
    const { data, error } = await playerA
      .from('profiles')
      .update({ [column]: value })
      .eq('id', A.player.id)
      .select('id')
    assert.ok(error, `update of ${column} should fail`)
  })
}

await t('T2 player can still update own display_name', async () => {
  const { error } = await playerA
    .from('profiles')
    .update({ display_name: 'player a' })
    .eq('id', A.player.id)
  assert.ifError(error)
})

await t('T2 GM can still update own-household player display_name', async () => {
  const { data, error } = await gmA
    .from('profiles')
    .update({ display_name: 'player a (renamed)' })
    .eq('id', A.player.id)
    .select('id')
  assert.ifError(error)
  assert.equal(data.length, 1)
})

// T3: RPC identity and revocation.
await t('T3 purchase_reward with another player id refused', async () => {
  const { data, error } = await playerA.rpc('purchase_reward', {
    p_player_id: B.player.id,
    p_reward_id: B.reward.id,
  })
  assert.ok(error ?? data?.error, 'rpc should refuse another player id')
  if (data?.error) assert.match(data.error, /Not your profile/)
})

await t('T3 purchase_reward with own id still works (insufficient funds path)', async () => {
  const { data, error } = await playerA.rpc('purchase_reward', {
    p_player_id: A.player.id,
    p_reward_id: A.reward.id,
  })
  assert.ifError(error)
  assert.equal(data?.error, 'Insufficient funds')
})

await t('T3 deal_boss_damage not callable by a player', async () => {
  const { error } = await playerA.rpc('deal_boss_damage', {
    p_chapter_id: B.chapter.id,
    p_damage: 10,
  })
  assert.ok(error, 'rpc should be permission denied')
})

// T4: reward integrity — migration 034 revoked client INSERT on the
// completion tables, so the server routes (admin client) are the only
// writers. A direct insert is now a permission error, not a capped one.
await t('T4 direct chore completion insert is refused (034)', async () => {
  const { error } = await playerA
    .from('chore_completions')
    .insert({
      household_id: A.hh.id,
      chore_id: A.chore.id,
      player_id: A.player.id,
      xp_awarded: 9999,
      gold_awarded: 9999,
    })
  assert.ok(error, 'direct chore insert should be refused (permission denied)')
})

await t('T4 GM approval awards the stored (derived) XP', async () => {
  // The fixture chore completion (unverified, rewards derived by 026) is
  // the one being approved — via the user client, as the GM.
  const { data: before } = await admin.from('profiles').select('xp_total').eq('id', A.player.id).single()
  const { data, error } = await gmA
    .from('chore_completions')
    .update({ verified: true, verified_at: new Date().toISOString() })
    .eq('id', A.completion.id)
    .eq('verified', false)
    .select('id')
  assert.ifError(error)
  assert.equal(data.length, 1)
  const { data: after } = await admin.from('profiles').select('xp_total').eq('id', A.player.id).single()
  assert.equal(after.xp_total - before.xp_total, A.chore.xp_reward)
})

await t('T4 direct edu completion insert is refused (034)', async () => {
  const { error } = await playerA
    .from('edu_completions')
    .insert({
      household_id: A.hh.id,
      challenge_id: challenge.id,
      player_id: A.player.id,
      score: 1,
      xp_awarded: 9999,
    })
  assert.ok(error, 'direct edu insert should be refused (permission denied)')
})

// ── migration 034 cases ──────────────────────────────────────────────────────

// (a) C1: the self branch is gone from profiles_insert. A player trying to
// make themselves GM of another household is refused outright.
await t('034a player cannot self-insert a GM profile into another household', async () => {
  const { error } = await playerA
    .from('profiles')
    .insert({
      id: A.player.id,
      household_id: B.hh.id,
      display_name: 'Evil GM',
      username: `evil_gm_${runId}`,
      role: 'gm',
    })
  assert.ok(error, 'self-insert into a foreign household must be refused')
})

// (b) H2: the answer key is unreadable and absent from content.
await t('034b authenticated cannot SELECT correct_answer', async () => {
  const { error } = await playerA.from('edu_challenges').select('correct_answer').limit(1)
  assert.ok(error, 'SELECT correct_answer should be permission denied')
})

await t('034b content no longer carries the answer key (explanation kept)', async () => {
  const { data, error } = await playerA
    .from('edu_challenges')
    .select('id, content')
    .eq('id', challenge.id)
    .single()
  assert.ifError(error)
  const content = data?.content ?? {}
  assert.equal('correct_answer' in content, false, 'content must not expose the key')
  assert.equal(typeof content.explanation, 'string', 'explanation must survive the strip')
})

// (c) H3: free/pending redemptions can no longer be inserted client-side.
await t('034c direct redemption insert is refused (034)', async () => {
  const { error } = await playerA
    .from('redemptions')
    .insert({
      household_id: A.hh.id,
      player_id: A.player.id,
      reward_id: A.reward.id,
    })
  assert.ok(error, 'direct redemption insert should be refused (permission denied)')
})

// (d) M1: a player cannot repoint their inventory row to another household.
await t('034d inventory household repoint is refused (034)', async () => {
  const { error, data } = await playerA
    .from('inventory')
    .update({ household_id: B.hh.id })
    .eq('id', A.inventory.id)
    .select('id')
  assert.ok(error || (data ?? []).length === 0, 'repoint must violate WITH CHECK')
})

// (e) M2: a second purchase of the same reward succeeds — no unique
// violation, two redemptions, two ledger spends.
await t('034e second purchase of the same reward succeeds (034)', async () => {
  // Fund the player so both purchases clear the balance check.
  const { error: fundErr } = await admin
    .from('profiles')
    .update({ gold: 100, xp_available: 100 })
    .eq('id', A.player.id)
  assert.ifError(fundErr)

  const first = await playerA.rpc('purchase_reward', {
    p_player_id: A.player.id,
    p_reward_id: A.reward.id,
  })
  assert.ifError(first.error)
  assert.equal(first.data?.error, undefined)

  const second = await playerA.rpc('purchase_reward', {
    p_player_id: A.player.id,
    p_reward_id: A.reward.id,
  })
  assert.ifError(second.error)
  assert.equal(second.data?.error, undefined, 'second purchase must not 23505')

  assert.notEqual(first.data?.redemptionId, second.data?.redemptionId)

  const { data: rows } = await admin
    .from('redemptions')
    .select('id')
    .eq('player_id', A.player.id)
    .eq('reward_id', A.reward.id)
  assert.ok((rows ?? []).length >= 3, `expected the fixture + 2 purchases, got ${(rows ?? []).length}`)
})

// (f) the server path still works end to end: the grading logic the route
// uses (admin-client insert of a server-derived completion) still pays XP
// through the trigger and writes its ledger row.
await t('034f server grading path awards XP and writes a ledger row', async () => {
  const { data: before } = await admin.from('profiles').select('xp_total').eq('id', A.player.id).single()

  const { data: row, error } = await admin
    .from('edu_completions')
    .insert({
      household_id: A.hh.id,
      challenge_id: challenge2.id,
      player_id: A.player.id,
      score: 1,
      completed_at: new Date().toISOString(),
      xp_awarded: challenge2.xp_reward,
    })
    .select('id')
    .single()
  assert.ifError(error)

  const { data: after } = await admin.from('profiles').select('xp_total').eq('id', A.player.id).single()
  assert.equal(after.xp_total - before.xp_total, challenge2.xp_reward)

  const { data: ledger } = await admin
    .from('xp_ledger')
    .select('id, xp')
    .eq('source_type', 'academy')
    .eq('source_id', row.id)
    .maybeSingle()
  assert.ok(ledger, 'xp_ledger row must exist for the academy award')
  assert.equal(ledger.xp, challenge2.xp_reward)
})

console.log(`\n${passed} passed, ${failed} failed`)
if (failed > 0) {
  console.error('Failed:', failures.join(', '))
  process.exit(1)
}
