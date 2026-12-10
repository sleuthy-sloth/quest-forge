'use client'

import { useState, useEffect, useMemo } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { PageHeader, PageDivider } from '@/components/qf'

type ChildRow = {
  id: string
  display_name: string
  username: string
  age: number | null
  level: number
  xp_total: number
  xp_available: number
  gold: number
  created_at: string
}

type DeletedCounts = Record<string, number>

const DATA_KEPT = [
  { label: 'Name & username', detail: 'First name, username, and age — the only identity the app holds. Kids never give an email address.' },
  { label: 'Hero sheet', detail: 'Level, XP, gold, chosen class, and avatar choices.' },
  { label: 'Chores & deeds', detail: 'Every chore completed, whether it was approved, and — when a deed was turned down — the reason why.' },
  { label: 'Academy work', detail: 'Every learning challenge finished, with the score and XP earned.' },
  { label: 'Loot', detail: 'Rewards claimed, purchases made, and items in the child\u2019s pack.' },
  { label: 'Story progress', detail: 'Which chapters the child helped unlock and the milestones they earned along the way.' },
]

export default function PrivacyPage() {
  const supabase = useMemo(() => createClient(), [])
  const [profile, setProfile] = useState<any>(null)
  const [children, setChildren] = useState<ChildRow[]>([])
  const [loading, setLoading] = useState(true)

  const [exportingId, setExportingId] = useState<string | null>(null)
  const [exportStatus, setExportStatus] = useState<Record<string, string>>({})

  const [deleteTarget, setDeleteTarget] = useState<ChildRow | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [deleteResult, setDeleteResult] = useState<{ name: string; deleted: DeletedCounts; warnings: string[] } | null>(null)

  useEffect(() => {
    async function loadData() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        window.location.href = '/login'
        return
      }

      const { data: profile } = await supabase
        .from('profiles')
        .select('display_name, role, household_id')
        .eq('id', user.id)
        .single()

      if (!profile || profile.role !== 'gm') {
        window.location.href = '/play'
        return
      }
      setProfile(profile)

      const { data: kids } = await supabase
        .from('profiles')
        .select('id, display_name, username, age, level, xp_total, xp_available, gold, created_at')
        .eq('household_id', profile.household_id)
        .eq('role', 'player')
        .order('created_at', { ascending: true })

      setChildren((kids ?? []) as ChildRow[])
      setLoading(false)
    }
    loadData()
  }, [supabase])

  async function handleExport(child: ChildRow) {
    setExportingId(child.id)
    setExportStatus((s) => ({ ...s, [child.id]: '' }))
    try {
      const res = await fetch(`/api/gm/children/${child.id}/export`)
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        throw new Error(data.error ?? 'Export failed.')
      }
      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `quest-forge-${child.username}-export-${new Date().toISOString().slice(0, 10)}.json`
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      setExportStatus((s) => ({ ...s, [child.id]: 'Export downloaded.' }))
    } catch (e: any) {
      setExportStatus((s) => ({ ...s, [child.id]: e.message ?? 'Export failed.' }))
    } finally {
      setExportingId(null)
    }
  }

  async function handleDelete() {
    if (!deleteTarget) return
    setDeleting(true)
    setDeleteError(null)
    try {
      const res = await fetch(`/api/gm/children/${deleteTarget.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ confirmUsername: confirmText.trim() }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error ?? 'Delete failed.')
      setDeleteResult({
        name: data.display_name ?? deleteTarget.display_name,
        deleted: data.deleted ?? {},
        warnings: data.warnings ?? [],
      })
      setChildren((prev) => prev.filter((c) => c.id !== deleteTarget.id))
      setDeleteTarget(null)
      setConfirmText('')
    } catch (e: any) {
      setDeleteError(e.message ?? 'Delete failed.')
    } finally {
      setDeleting(false)
    }
  }

  if (loading || !profile) {
    return <div style={{ padding: 40, color: 'var(--qf-parchment-dim)' }}>Consulting the chronicles…</div>
  }

  const confirmMatches =
    deleteTarget !== null && confirmText.trim().toLowerCase() === deleteTarget.username.toLowerCase()

  return (
    <div style={{ maxWidth: 720 }}>
      <PageHeader
        kicker="FOR PARENTS"
        title="Privacy & Your Children’s Data"
        sub="What Quest Forge keeps for each child, what the storyteller sees, and how to take a child’s data home — or erase it for good."
      />

      {/* What we keep */}
      <PageDivider>What We Keep For Each Child</PageDivider>
      <div className="qf-ornate-panel" style={{ padding: 18, marginBottom: 18 }}>
        <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'var(--qf-parchment-dim)', fontStyle: 'italic', marginBottom: 14 }}>
          Everything below lives in your household only. No other family ever sees it, there are no ads, and kids sign in with a username — no email is ever collected from them.
        </p>
        {DATA_KEPT.map((row, i) => (
          <div
            key={row.label}
            style={{
              padding: '0.6rem 0',
              borderBottom: i < DATA_KEPT.length - 1 ? '1px solid var(--qf-rule)' : 'none',
            }}
          >
            <div style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 13, color: 'var(--qf-parchment)' }}>
              {row.label}
            </div>
            <div style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'var(--qf-parchment-dim)', marginTop: 2 }}>
              {row.detail}
            </div>
          </div>
        ))}
      </div>

      {/* AI storyteller */}
      <PageDivider>What The AI Storyteller Sees</PageDivider>
      <div className="qf-ornate-panel" style={{ padding: 18, marginBottom: 18 }}>
        <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'var(--qf-parchment-dim)', fontStyle: 'italic', marginBottom: 14 }}>
          Each week&rsquo;s chapter is written by an AI storyteller. It sees your children&rsquo;s first names, their classes, and what they accomplished that week — and nothing else leaves the household. You can turn the storyteller off in Settings; chapters then use the written fallback text instead.
        </p>
        <Link
          href="/dashboard/settings"
          style={{
            display: 'inline-block',
            fontFamily: 'var(--font-heading), Cinzel, serif',
            fontSize: 13,
            color: 'var(--qf-gold-300)',
            textDecoration: 'none',
          }}
        >
          ◆ Change the storyteller setting in Settings ›
        </Link>
      </div>

      {/* Per-child export & delete */}
      <PageDivider>Each Adventurer’s Data</PageDivider>
      {children.length === 0 && (
        <div className="qf-ornate-panel" style={{ padding: 18, marginBottom: 18 }}>
          <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 13, color: 'var(--qf-parchment-dim)' }}>
            No adventurers yet. Add a child on the Emberbearers page and they will appear here.
          </p>
        </div>
      )}
      {children.map((child) => (
        <div key={child.id} className="qf-ornate-panel" style={{ padding: 18, marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
            <div>
              <div style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 15, color: 'var(--qf-parchment)', fontWeight: 700 }}>
                {child.display_name}
              </div>
              <div style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'var(--qf-parchment-dim)', marginTop: 2 }}>
                @{child.username}
                {child.age !== null && ` · Age ${child.age}`}
                {` · Level ${child.level} · ${child.xp_total} XP · ${child.gold} gold`}
              </div>
              <div style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 11, color: 'var(--qf-parchment-muted)', marginTop: 2 }}>
                Adventuring since {new Date(child.created_at).toLocaleDateString()}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => handleExport(child)}
                disabled={exportingId === child.id}
                className="font-pixel"
                style={{
                  background: 'rgba(201,168,76,0.08)',
                  border: '1px solid rgba(201,168,76,0.35)',
                  borderRadius: 2,
                  color: 'var(--qf-gold-300)',
                  fontSize: 7,
                  padding: '0.6rem 0.9rem',
                  cursor: exportingId === child.id ? 'not-allowed' : 'pointer',
                  minHeight: 40,
                }}
              >
                {exportingId === child.id ? 'EXPORTING…' : '⬇ EXPORT DATA'}
              </button>
              <button
                onClick={() => { setDeleteTarget(child); setConfirmText(''); setDeleteError(null); setDeleteResult(null) }}
                className="font-pixel"
                style={{
                  background: 'rgba(220,60,60,0.05)',
                  border: '1px solid rgba(220,80,80,0.3)',
                  borderRadius: 2,
                  color: 'rgba(220,100,100,0.8)',
                  fontSize: 7,
                  padding: '0.6rem 0.9rem',
                  cursor: 'pointer',
                  minHeight: 40,
                }}
              >
                DELETE…
              </button>
            </div>
          </div>
          {exportStatus[child.id] && (
            <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'var(--qf-parchment-dim)', marginTop: 10, marginBottom: 0 }}>
              {exportStatus[child.id]}
            </p>
          )}
        </div>
      ))}

      {/* Typed-confirmation delete panel */}
      {deleteTarget && (
        <div
          className="qf-ornate-panel"
          style={{ padding: 18, border: '1px solid rgba(220,80,80,0.4)', background: 'rgba(220,60,60,0.04)', marginBottom: 18 }}
        >
          <div className="font-pixel" style={{ fontSize: 7, color: 'rgba(220,100,100,0.85)', letterSpacing: '0.14em', marginBottom: 12 }}>
            DELETE {deleteTarget.display_name.toUpperCase()} — PERMANENT
          </div>
          <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 13, color: 'var(--qf-parchment)', marginBottom: 10 }}>
            This erases <strong>{deleteTarget.display_name}</strong> completely: their profile and login, every chore and Academy completion (including rejection reasons), loot and pack items, and all story progress. Chores they created or were assigned to stay on the board, but will no longer name them.
          </p>
          <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 13, color: 'rgba(220,100,100,0.9)', marginBottom: 14 }}>
            This cannot be undone. The only way back is to re-create {deleteTarget.display_name} as a new adventurer — their XP, gold, and history will not come back.
          </p>
          <label style={{ display: 'block', fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'var(--qf-parchment-dim)', marginBottom: 6 }}>
            To confirm, type their username: <span style={{ color: 'var(--qf-gold-300)', fontFamily: 'monospace' }}>{deleteTarget.username}</span>
          </label>
          <input
            value={confirmText}
            onChange={(e) => { setConfirmText(e.target.value); setDeleteError(null) }}
            placeholder={deleteTarget.username}
            autoFocus
            style={{
              width: '100%',
              background: 'rgba(0,0,0,0.3)',
              border: '1px solid rgba(220,80,80,0.35)',
              borderRadius: 2,
              color: '#e8f0ff',
              fontFamily: 'monospace',
              fontSize: 14,
              padding: '0.6rem 0.8rem',
              outline: 'none',
              marginBottom: 12,
            }}
          />
          {deleteError && (
            <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'rgba(220,100,100,0.9)', marginBottom: 12 }}>
              {deleteError}
            </p>
          )}
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              onClick={handleDelete}
              disabled={!confirmMatches || deleting}
              className="font-pixel"
              style={{
                background: confirmMatches ? 'rgba(220,60,60,0.15)' : 'rgba(220,60,60,0.04)',
                border: '1px solid rgba(220,80,80,0.4)',
                borderRadius: 2,
                color: confirmMatches ? 'rgba(220,100,100,0.95)' : 'rgba(220,100,100,0.4)',
                fontSize: 7,
                padding: '0.6rem 1rem',
                cursor: confirmMatches && !deleting ? 'pointer' : 'not-allowed',
                minHeight: 44,
              }}
            >
              {deleting ? 'DELETING…' : 'DELETE FOREVER'}
            </button>
            <button
              onClick={() => { setDeleteTarget(null); setConfirmText(''); setDeleteError(null) }}
              disabled={deleting}
              className="font-pixel"
              style={{
                background: 'transparent',
                border: '1px solid rgba(255,255,255,0.15)',
                borderRadius: 2,
                color: 'var(--qf-parchment-dim)',
                fontSize: 7,
                padding: '0.6rem 1rem',
                cursor: 'pointer',
                minHeight: 44,
              }}
            >
              KEEP {deleteTarget.display_name.toUpperCase()}
            </button>
          </div>
        </div>
      )}

      {/* Delete result — what was actually removed */}
      {deleteResult && (
        <div
          className="qf-ornate-panel"
          style={{ padding: 18, border: '1px solid rgba(201,168,76,0.3)', background: 'rgba(201,168,76,0.04)', marginBottom: 40 }}
        >
          <div className="font-pixel" style={{ fontSize: 7, color: 'var(--qf-gold-300)', letterSpacing: '0.14em', marginBottom: 12 }}>
            {deleteResult.name.toUpperCase()} — DELETED
          </div>
          <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 13, color: 'var(--qf-parchment)', marginBottom: 10 }}>
            Everything below is gone for good. To bring {deleteResult.name} back, create them again as a new adventurer.
          </p>
          {Object.entries(deleteResult.deleted).map(([table, count]) => (
            <div
              key={table}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                padding: '0.4rem 0',
                borderBottom: '1px solid var(--qf-rule)',
                fontFamily: 'var(--font-heading), Cinzel, serif',
                fontSize: 13,
                color: 'var(--qf-parchment)',
              }}
            >
              <span>{table.replace(/_/g, ' ')}</span>
              <span style={{ color: 'var(--qf-parchment-dim)' }}>{count} removed</span>
            </div>
          ))}
          {deleteResult.warnings.length > 0 && (
            <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'rgba(220,150,80,0.9)', marginTop: 12, marginBottom: 0 }}>
              Note: {deleteResult.warnings.join(' ')}
            </p>
          )}
        </div>
      )}

      {/* Whole-household wipe pointer */}
      <PageDivider>Leaving Quest Forge Entirely?</PageDivider>
      <div className="qf-ornate-panel" style={{ padding: 18, marginBottom: 40 }}>
        <p style={{ fontFamily: 'var(--font-heading), Cinzel, serif', fontSize: 12, color: 'var(--qf-parchment-dim)', fontStyle: 'italic', marginBottom: 0 }}>
          To erase every adventurer at once, use the Full Household Wipe in Settings &gt; Danger Zone. To remove the whole household account, contact the developer — there is no self-serve household delete yet.
        </p>
      </div>
    </div>
  )
}
