import { redirect } from 'next/navigation'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/server'
import classesData from '@/lore/classes.json'
import { signOut } from '@/app/actions/auth'
import AvatarPreview from '@/components/avatar/AvatarPreview'
import NowDuelingCallout from '@/components/avatar/NowDuelingCallout'
import {
  XPBar,
  HPBar,
  XPIcon,
} from '@/components/qf'
import BossSprite, { BossSpriteConfig } from '@/components/boss/BossSprite'
import { BOSS_PALETTES } from '@/lib/sprites/palette'
import { embershardState, xpForLevel } from '@/lib/xp'
import { TEACHERS, SLUG_PRESET } from '@/lib/constants/academy'
import { ENEMY_PRESETS } from '@/lib/constants/enemies'

export const metadata = {
  title: 'Dashboard | Quest Forge',
  description: 'Track your progress, view active bosses, and complete your daily deeds in Embervale.',
}

export default async function PlayerHomePage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile } = await supabase
    .from('profiles')
    .select('display_name, avatar_class, avatar_config, level, xp_total, xp_available, gold, household_id')
    .eq('id', user.id)
    .single()

  if (!profile) {
    await signOut()
    redirect('/login')
  }
  if (!profile.avatar_class) redirect('/play/create-character')

  const classInfo = classesData.classes.find((c) => c.id === profile.avatar_class) ?? null

  // XP math — current level + progress + nextLevelXP
  const level       = profile.level ?? 1
  const xpTotal     = profile.xp_total ?? 0
  const curLevelXP  = xpForLevel(level)
  const nextLevelXP = xpForLevel(level + 1)
  const xpIntoLevel = xpTotal - curLevelXP
  const xpNeeded    = nextLevelXP - curLevelXP
  const xpPct       = xpNeeded > 0 ? Math.round((xpIntoLevel / xpNeeded) * 100) : 0
  const shard       = embershardState(level)

  // Determine the current active academy teacher
  const { data: eduCompletions } = await supabase
    .from('edu_completions')
    .select('challenge_id, score')
    .eq('player_id', user.id)
    .gt('score', 0)

  const { data: eduChallenges } = await supabase
    .from('edu_challenges')
    .select('id, subject')

  const subjectToSlug: Record<string, string> = {
    math:       'math-arena',
    word:       'word-forge',
    science:    'science-labyrinth',
    reading:    'reading-tome',
    history:    'history-scroll',
    vocabulary: 'vocab-duel',
    logic:      'logic-gate',
  }

  const completedSlugs = new Set<string>()
  if (eduCompletions && eduChallenges) {
    const challengeSubjectMap = new Map(eduChallenges.map(c => [c.id, c.subject]))
    const subjectScores = new Map<string, number>()
    for (const comp of eduCompletions) {
      const subject = challengeSubjectMap.get(comp.challenge_id)
      if (subject) subjectScores.set(subject, (subjectScores.get(subject) ?? 0) + 1)
    }
    for (const [subject, slug] of Object.entries(subjectToSlug)) {
      if ((subjectScores.get(subject) ?? 0) >= 3) completedSlugs.add(slug)
    }
  }

  const currentTeacher = TEACHERS.find(t => !completedSlugs.has(t.slug)) ?? null
  const currentEnemy = currentTeacher ? ENEMY_PRESETS[currentTeacher.slug] ?? null : null
  const currentPreset = currentTeacher ? (SLUG_PRESET[currentTeacher.slug] ?? 'warrior') : 'warrior'

  // Active boss
  const { data: boss } = await supabase
    .from('story_chapters')
    .select('boss_name, boss_description, boss_hp, boss_current_hp, week_number, boss_sprite_config')
    .eq('household_id', profile.household_id)
    .eq('is_unlocked', false)
    .gt('boss_current_hp', 0)
    .order('week_number', { ascending: true })
    .limit(1)
    .maybeSingle()

  const bossHpPct = boss
    ? Math.round((boss.boss_current_hp / (boss.boss_hp || 1)) * 100)
    : 0

  // Synthesize procedural config if missing
  const arcNum = boss ? (Math.floor((boss.week_number - 1) / 4) + 1) : 1
  const palettes = ['blight_hollow', 'frost_hollow', 'ember_corrupt', 'ash_gray', 'hollow_dark']
  const arcPalette = palettes[Math.min(arcNum - 1, palettes.length - 1)]

  let synthesizedConfig: BossSpriteConfig = {
    base_sprite: 'procedural_automaton',
    palette: arcPalette,
    scale: 1,
    particles: ['embers'],
    frame: 'frame_normal',
    glow_color: BOSS_PALETTES[arcPalette]?.glow || '#4a0080'
  }

  const bossNameLower = boss?.boss_name?.toLowerCase() ?? ''
  if (bossNameLower.includes('swarm') || bossNameLower.includes('bee') ||
      bossNameLower.includes('hive') || bossNameLower.includes('whispering')) {
    synthesizedConfig.base_sprite = 'procedural_whispering_swarm'
  } else if (bossNameLower.includes('tree') || bossNameLower.includes('root') ||
             bossNameLower.includes('thorn') || bossNameLower.includes('vine') ||
             bossNameLower.includes('maw')) {
    synthesizedConfig.base_sprite = 'procedural_treant'
  } else if (bossNameLower.includes('giant') || bossNameLower.includes('golem')) {
    synthesizedConfig.base_sprite = 'procedural_giant'
  } else if (bossNameLower.includes('flame') || bossNameLower.includes('ember')) {
    synthesizedConfig.base_sprite = 'procedural_flame'
  } else if (bossNameLower.includes('hollow') || bossNameLower.includes('king') ||
             bossNameLower.includes('wraith') || bossNameLower.includes('shade')) {
    synthesizedConfig.base_sprite = 'procedural_hollow_king'
  }

  const bossConfig: BossSpriteConfig = (boss?.boss_sprite_config as any) || synthesizedConfig

  // Today's chores
  const { data: chores } = await supabase
    .from('chores')
    .select('id, title, xp_reward, assigned_to')
    .eq('household_id', profile.household_id)
    .eq('is_active', true)
    .or(`assigned_to.eq.${user.id},assigned_to.is.null`)
    .order('created_at', { ascending: false })
    .limit(5)

  const startOfDay = new Date()
  startOfDay.setHours(0, 0, 0, 0)
  const { data: doneToday } = await supabase
    .from('chore_completions')
    .select('chore_id, rejected_at, reject_reason')
    .eq('player_id', user.id)
    .gte('completed_at', startOfDay.toISOString())
  // A rejected completion is not done — the deed needs redoing.
  const doneIds = new Set((doneToday ?? []).filter((r) => !r.rejected_at).map((r) => r.chore_id))
  const rejectedReasons = new Map(
    (doneToday ?? []).filter((r) => r.rejected_at).map((r) => [r.chore_id, r.reject_reason as string | null]),
  )

  const todaysQuests = (chores ?? []).map((q) => ({
    id: q.id,
    title: q.title,
    xp: q.xp_reward,
    done: doneIds.has(q.id),
  }))
  const doneCount = todaysQuests.filter((q) => q.done).length

  // ── Primary next action: one card, one job ───────────────────────────
  // Priority: a sent-back deed (redo it) → the next unfinished deed →
  // this week's boss → the next Academy duel → everything done.
  const rejectedQuest = todaysQuests.find((q) => rejectedReasons.has(q.id))
  const nextQuest = todaysQuests.find((q) => !q.done)
  const remainingCount = todaysQuests.filter((q) => !q.done).length
  const rejectedReason = rejectedQuest ? rejectedReasons.get(rejectedQuest.id) : null
  const nextAction = rejectedQuest
    ? {
        kind: 'redo' as const,
        kicker: 'SENT BACK — TRY AGAIN',
        title: rejectedQuest.title,
        sub: rejectedReason
          ? `The Game Master sent this back: “${rejectedReason}”`
          : 'The Game Master sent this one back. Give it another go.',
        cta: 'Go to the Quest Board',
        href: '/play/quests',
      }
    : nextQuest
      ? {
          kind: 'deed' as const,
          kicker: 'NEXT DEED',
          title: nextQuest.title,
          sub: `${remainingCount} ${remainingCount === 1 ? 'deed' : 'deeds'} left today · +${nextQuest.xp} XP when the Game Master approves it`,
          cta: 'Go to the Quest Board',
          href: '/play/quests',
        }
      : boss && boss.boss_name
        ? {
            kind: 'boss' as const,
            kicker: 'THE REALM NEEDS YOU',
            title: `Face ${boss.boss_name}`,
            sub: `Week ${boss.week_number ?? 1} · ${bossHpPct}% of its health left`,
            cta: 'Enter the Boss Arena',
            href: '/play/boss',
          }
        : currentTeacher
          ? {
              kind: 'duel' as const,
              kicker: 'ACADEMY DUEL',
              title: `Duel ${currentTeacher.name}`,
              sub: `${currentTeacher.subject} · three wins to move on`,
              cta: 'Duel now',
              href: `/play/academy/${currentTeacher.slug}`,
            }
          : todaysQuests.length === 0
            ? {
                kind: 'empty' as const,
                kicker: 'NO DEEDS TODAY',
                title: 'Nothing posted yet.',
                sub: 'The Game Master hasn’t posted any deeds today. Check back later — or practice in the Academy.',
                cta: 'Practice in the Academy',
                href: '/play/academy',
              }
            : {
                kind: 'clear' as const,
                kicker: 'ALL CLEAR',
                title: 'Every deed is done. The realm is at peace.',
                sub: 'New deeds arrive when the Game Master posts them.',
                cta: 'Practice in the Academy',
                href: '/play/academy',
              }

  return (
    <>
      <style>{`
        @media (min-width: 900px) {
          .dashboard-grid {
            display: grid !important;
            grid-template-columns: 340px 1fr !important;
            gap: 20px !important;
            align-items: start !important;
          }
          .dashboard-left { display: flex; flex-direction: column; gap: 16px; }
          .dashboard-right { display: flex; flex-direction: column; gap: 16px; }
          .hero-avatar-wrap { width: 96px !important; height: 96px !important; }
        }
        .boss-card-body {
          display: flex;
          flex-direction: row;
          align-items: center;
          gap: 16px;
          margin-top: 10px;
        }
        @media (max-width: 540px) {
          .boss-card-body {
            flex-direction: column;
            align-items: center;
            text-align: center;
          }
        }
      `}</style>
      <div style={{ padding: '12px 18px 24px' }}>
        {/* ── Primary next action: one card, one job ── */}
        <div
          className="qf-ornate-panel"
          style={{
            padding: '18px 20px',
            marginBottom: 16,
            background:
              nextAction.kind === 'redo'
                ? 'linear-gradient(180deg, rgba(196,58,0,0.12) 0%, rgba(15,17,24,0.8) 100%), var(--qf-bg-card-alt)'
                : 'linear-gradient(180deg, rgba(232,160,32,0.10) 0%, rgba(15,17,24,0.8) 100%), var(--qf-bg-card-alt)',
            border: `1px solid ${nextAction.kind === 'redo' ? 'var(--qf-ember-deep)' : 'var(--qf-rule-strong)'}`,
          }}
        >
          <span className="qf-corner-tl" /><span className="qf-corner-tr" />
          <span className="qf-corner-bl" /><span className="qf-corner-br" />
          <div
            className="font-pixel"
            style={{ fontSize: 9, color: 'var(--qf-ember-bright)', letterSpacing: '0.18em' }}
          >
            {nextAction.kicker}
          </div>
          <div
            className="font-heading"
            style={{ fontSize: 22, color: 'var(--qf-parchment)', fontWeight: 700, lineHeight: 1.2, marginTop: 6 }}
          >
            {nextAction.title}
          </div>
          <div
            style={{ fontSize: 13, color: 'var(--qf-parchment-dim)', fontStyle: 'italic', margin: '6px 0 14px', lineHeight: 1.5 }}
          >
            {nextAction.sub}
          </div>
          <Link
            href={nextAction.href}
            className="px-btn"
            style={{ minHeight: 48, padding: '0.7rem 1.2rem', textDecoration: 'none' }}
          >
            {nextAction.cta} →
          </Link>
        </div>

        <div className="dashboard-grid">

          {/* ── Left column (hero + boss + purse) ── */}
          <div className="dashboard-left">

            {/* Hero card */}
            <div className="qf-ornate-panel" style={{ padding: 20, position: 'relative' }}>
              <span className="qf-corner-tl" /><span className="qf-corner-tr" />
              <span className="qf-corner-bl" /><span className="qf-corner-br" />
              <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                <div
                  className="hero-avatar-wrap"
                  style={{
                    width: 72,
                    height: 72,
                    padding: 6,
                    flexShrink: 0,
                    background: 'radial-gradient(circle, rgba(232,160,32,0.18), transparent 70%)',
                    border: '1px solid var(--qf-rule-strong)',
                  }}
                >
                  <AvatarPreview avatarConfig={profile.avatar_config as Record<string, unknown> | null} size={60} />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    className="font-pixel"
                    style={{
                      fontSize: 9,
                      color: 'var(--qf-ember-bright)',
                      letterSpacing: '0.16em',
                    }}
                  >
                    {(classInfo?.name ?? profile.avatar_class).toUpperCase()}
                  </div>
                  <div
                    className="font-heading qf-shimmer"
                    style={{
                      fontSize: 24,
                      fontWeight: 700,
                      marginTop: 2,
                      letterSpacing: '0.02em',
                      lineHeight: 1.1,
                    }}
                  >
                    {profile.display_name}
                  </div>
                  <div
                    style={{
                      fontSize: 13,
                      color: 'var(--qf-parchment-dim)',
                      fontStyle: 'italic',
                      marginTop: 2,
                    }}
                  >
                    Embershard · {shard}
                  </div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <div
                    className="font-heading"
                    style={{ fontSize: 26, color: 'var(--qf-gold-300)', fontWeight: 700 }}
                  >
                    {level}
                  </div>
                  <div
                    className="font-pixel"
                    style={{
                      fontSize: 8,
                      color: 'var(--qf-parchment-muted)',
                      letterSpacing: '0.12em',
                    }}
                  >
                    LEVEL
                  </div>
                </div>
              </div>
              <div style={{ marginTop: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 5 }}>
                  <span
                    className="font-pixel"
                    style={{ fontSize: 8, color: 'var(--qf-parchment-muted)', letterSpacing: '0.12em' }}
                  >
                    XP TO LV {level + 1}
                  </span>
                  <span
                    className="font-pixel"
                    style={{ fontSize: 8, color: 'var(--qf-gold-300)' }}
                  >
                    {xpIntoLevel.toLocaleString()} / {xpNeeded.toLocaleString()}
                  </span>
                </div>
                <XPBar pct={xpPct} />
              </div>
            </div>

            {/* Boss banner */}
            {boss && boss.boss_name ? (
              <div
                style={{
                  position: 'relative',
                  padding: '18px 20px 20px',
                  background:
                    'linear-gradient(180deg, rgba(196,58,0,0.15) 0%, rgba(15,17,24,0.8) 100%), var(--qf-bg-card-alt)',
                  border: '1px solid var(--qf-ember-deep)',
                }}
              >
                <span className="qf-corner-tl" /><span className="qf-corner-tr" />
                <span className="qf-corner-bl" /><span className="qf-corner-br" />
                <div
                  className="font-pixel"
                  style={{ fontSize: 9, color: 'var(--qf-ember-bright)', letterSpacing: '0.18em' }}
                >
                  WEEK {boss.week_number ?? 1} · BOSS
                </div>
                <div className="boss-card-body">
                  <div
                    style={{ flexShrink: 0, display: 'flex', justifyContent: 'center', alignItems: 'center' }}
                    className="qf-boss-bob"
                    aria-hidden="true"
                  >
                    <BossSprite config={{ ...bossConfig, scale: bossConfig.base_sprite.startsWith('procedural_') ? 0.5 : 2 }} />
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      className="font-heading qf-flicker"
                      style={{ fontSize: 22, color: 'var(--qf-parchment)', fontWeight: 700, lineHeight: 1.2 }}
                    >
                      {boss.boss_name}
                    </div>
                    {boss.boss_description && (
                      <div
                        style={{
                          fontSize: 13,
                          color: 'var(--qf-parchment-dim)',
                          fontStyle: 'italic',
                          margin: '6px 0 14px',
                          lineHeight: 1.5,
                        }}
                      >
                        &ldquo;{boss.boss_description}&rdquo;
                      </div>
                    )}
                    <HPBar
                      pct={bossHpPct}
                      label="HP"
                      value={`${boss.boss_current_hp.toLocaleString()} / ${boss.boss_hp.toLocaleString()}`}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div
                style={{
                  padding: '16px 18px',
                  background: 'rgba(255,255,255,0.02)',
                  border: '1px dashed rgba(255,255,255,0.08)',
                  textAlign: 'center',
                }}
              >
                <span
                  className="font-pixel"
                  style={{ fontSize: 8, color: 'var(--qf-parchment-muted)', letterSpacing: '0.16em' }}
                >
                  NO ACTIVE THREAT — THE REALM IS AT PEACE
                </span>
              </div>
            )}

            {/* Purse */}
            <div className="qf-ornate-panel" style={{ padding: 16 }}>
              <div
                className="font-pixel"
                style={{ fontSize: 9, color: 'var(--qf-ember-bright)', letterSpacing: '0.18em', marginBottom: 10 }}
              >
                PURSE
              </div>
              <div style={{ display: 'flex', gap: 20, alignItems: 'center' }}>
                <div>
                  <div
                    className="font-heading"
                    style={{ fontSize: 22, color: 'var(--qf-gold-300)', fontWeight: 700 }}
                  >
                    {(profile.xp_available ?? 0).toLocaleString()}
                  </div>
                  <div
                    className="font-pixel"
                    style={{ fontSize: 8, color: 'var(--qf-parchment-muted)', letterSpacing: '0.1em' }}
                  >
                    SPENDABLE XP
                  </div>
                </div>
                <div>
                  <div
                    className="font-heading"
                    style={{ fontSize: 22, color: 'var(--qf-gold-200)', fontWeight: 700 }}
                  >
                    {(profile.gold ?? 0).toLocaleString()}
                  </div>
                  <div
                    className="font-pixel"
                    style={{ fontSize: 8, color: 'var(--qf-parchment-muted)', letterSpacing: '0.1em' }}
                  >
                    GOLD
                  </div>
                </div>
              </div>
            </div>

          </div>

          {/* ── Right column (dueling callout + quests) ── */}
          <div className="dashboard-right">

            {/* Now Dueling callout */}
            {currentTeacher && currentEnemy && (
              <NowDuelingCallout
                teacher={currentTeacher}
                enemy={currentEnemy}
                animationPreset={currentPreset}
              />
            )}

            {/* Today's chores */}
            <div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'baseline',
                  justifyContent: 'space-between',
                  marginBottom: 10,
                }}
              >
                <div className="qf-scribed" style={{ fontSize: 13 }}>
                  Today&rsquo;s Chores
                </div>
                {todaysQuests.length > 0 && (
                  <span
                    className="font-pixel"
                    style={{ fontSize: 9, color: 'var(--qf-gold-400)' }}
                  >
                    {doneCount} OF {todaysQuests.length}
                  </span>
                )}
              </div>
              {todaysQuests.length === 0 ? (
                <div
                  style={{
                    padding: '20px 16px',
                    textAlign: 'center',
                    background: 'rgba(255,255,255,0.015)',
                    border: '1px dashed rgba(201,168,76,0.10)',
                    fontSize: 14,
                    color: 'var(--qf-parchment-muted)',
                    fontStyle: 'italic',
                  }}
                >
                  No quests today. The Game Master must post deeds.
                </div>
              ) : (
                todaysQuests.map((q) => (
                  <div
                    key={q.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '12px 14px',
                      background: q.done ? 'rgba(90,171,110,0.06)' : 'var(--qf-bg-card)',
                      border: '1px solid ' + (q.done ? 'rgba(90,171,110,0.3)' : 'var(--qf-rule)'),
                      marginBottom: 8,
                      opacity: q.done ? 0.7 : 1,
                    }}
                  >
                    <div
                      role="checkbox"
                      aria-checked={q.done}
                      aria-label={`${q.title}: ${q.done ? 'Completed' : 'Not completed'}`}
                      aria-disabled="true"
                      style={{
                        width: 22,
                        height: 22,
                        border: '2px solid ' + (q.done ? 'var(--qf-success)' : 'var(--qf-gold-500)'),
                        background: q.done ? 'var(--qf-success)' : 'transparent',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: 'var(--qf-bg-void)',
                        fontSize: 13,
                        fontWeight: 700,
                        flexShrink: 0,
                      }}
                    >
                      {q.done && '✓'}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        className="font-heading"
                        style={{
                          fontSize: 15,
                          color: 'var(--qf-parchment)',
                          textDecoration: q.done ? 'line-through' : 'none',
                          textDecorationColor: 'var(--qf-parchment-muted)',
                        }}
                      >
                        {q.title}
                      </div>
                    </div>
                    <span
                      className="font-pixel"
                      style={{
                        fontSize: 9,
                        color: 'var(--qf-gold-300)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 4,
                        flexShrink: 0,
                      }}
                    >
                      <XPIcon size={11} />+{q.xp}
                    </span>
                  </div>
                ))
              )}
            </div>

          </div>
        </div>
      </div>
    </>
  )
}
