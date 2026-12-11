'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { createClient } from '@/lib/supabase/client'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PendingCompletion {
  completionId: string
  choreId: string
  playerId: string
  playerName: string
  choreTitle: string
  choreDescription: string
  questFlavorText: string | null
  xpReward: number
  goldReward: number
  difficulty: string
  completedAt: string
}

interface SubmitChoreResult {
  id: string
  chore_id: string
  player_id: string
  household_id: string
  completed_at: string
  verified: boolean
  xp_awarded: number
  gold_awarded: number
}

export interface UseChoresResult {
  /** All pending (unverified) chore completions with joined chore + player data. */
  pendingCompletions: PendingCompletion[]
  /** True during the initial fetch. */
  loading: boolean
  /** Human-readable error, or null when OK. */
  error: string | null
  /** IDs of completions currently being approved or rejected. */
  processingIds: Set<string>
  /** Refresh the pending list from the database. */
  refresh: () => Promise<void>
  /** Player-facing: mark a chore as completed. */
  submitChore: (
    choreId: string,
    householdId: string,
    playerId: string,
    xpReward: number,
    goldReward: number,
  ) => Promise<{ data: SubmitChoreResult | null; error: string | null }>
  /**
   * GM-facing: approve (verified=true) or reject (rejected_at + reason) a completion.
   *
   * - Approve sets verified=true, xp_awarded, gold_awarded.
   *   The DB trigger `handle_chore_verified` fires on the UPDATE and
   *   awards XP + gold to the player, deals boss damage, and records
   *   story contribution.
   * - Reject deletes the completion row — the player can resubmit.
   *
   * Returns the outcome so the caller can display feedback (xpAwarded
   * is only meaningful on approve).
   */
  verifyChore: (
    completionId: string,
    approved: boolean,
  ) => Promise<{ error: string | null; xpAwarded: number; goldAwarded: number }>
}

// ---------------------------------------------------------------------------
// Hook
// ---------------------------------------------------------------------------

export function useChores(householdId: string | null): UseChoresResult {
  const supabase = createClient()

  const [pendingCompletions, setPendingCompletions] = useState<PendingCompletion[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [processingIds, setProcessingIds] = useState<Set<string>>(new Set())

  const mountedRef = useRef(true)
  useEffect(() => { return () => { mountedRef.current = false } }, [])

  // ── Fetch pending completions ────────────────────────────────────────────

  const fetchPending = useCallback(async () => {
    if (!householdId) return

    setError(null)
    // Only show loading on initial fetch — refreshes are silent
    if (pendingCompletions.length === 0) setLoading(true)

    try {
      const { data, error: fetchError } = await supabase
        .from('chore_completions')
        .select(
          'id, chore_id, player_id, completed_at, ' +
          'xp_awarded, gold_awarded, difficulty, ' +
          'chores (title, description, quest_flavor_text, xp_reward, gold_reward, difficulty), ' +
          'profiles (display_name)',
        )
        .eq('household_id', householdId)
        .eq('verified', false)
        .is('rejected_at', null)
        .order('completed_at', { ascending: false })

      if (fetchError) {
        if (mountedRef.current) setError('Failed to load pending completions')
        return
      }

      const mapped: PendingCompletion[] = (data ?? []).map((row: any) => ({
        completionId: row.id,
        choreId: row.chore_id,
        playerId: row.player_id,
        playerName: row.profiles?.display_name ?? 'Unknown',
        choreTitle: row.chores?.title ?? 'Unknown',
        choreDescription: row.chores?.description ?? '',
        questFlavorText: row.chores?.quest_flavor_text ?? null,
        xpReward: row.xp_awarded || row.chores?.xp_reward || 0,
        goldReward: row.gold_awarded || row.chores?.gold_reward || 0,
        difficulty: row.chores?.difficulty ?? 'easy',
        completedAt: row.completed_at,
      }))

      if (mountedRef.current) {
        setPendingCompletions(mapped)
      }
    } finally {
      if (mountedRef.current) setLoading(false)
    }
    // pendingCompletions.length is intentionally omitted — including it
    // would recreate the Realtime channel on every list change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [householdId, supabase])

  // ── Initial load ─────────────────────────────────────────────────────────

  useEffect(() => {
    if (!householdId) {
      setPendingCompletions([])
      setLoading(false)
      return
    }
    fetchPending()
  }, [householdId, fetchPending])

  // ── Realtime subscription ────────────────────────────────────────────────

  useEffect(() => {
    if (!householdId) return

    const channel = supabase
      .channel(`chore-completions-${householdId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chore_completions',
          filter: `household_id=eq.${householdId}`,
        },
        () => { if (mountedRef.current) fetchPending() },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'chore_completions',
          filter: `household_id=eq.${householdId}`,
        },
        (payload) => {
          if (!mountedRef.current) return
          // Optimistically remove verified completions — and rejected ones,
          // which are now kept as rows (rejected_at set) instead of deleted.
          if (((payload.new as any).verified && !(payload.old as any).verified) ||
            (payload.new as any).rejected_at) {
            setPendingCompletions(prev =>
              prev.filter(c => c.completionId !== (payload.new as any).id),
            )
          }
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'DELETE',
          schema: 'public',
          table: 'chore_completions',
          filter: `household_id=eq.${householdId}`,
        },
        (payload) => {
          if (!mountedRef.current) return
          setPendingCompletions(prev =>
            prev.filter(c => c.completionId !== (payload.old as any).id),
          )
        },
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [householdId, supabase, fetchPending])

  // ── Submit chore (player-facing) ─────────────────────────────────────────

  const submitChore = useCallback(
    async (
      choreId: string,
      hhId: string,
      playerId: string,
      xpReward: number,
      goldReward: number,
    ): Promise<{ data: SubmitChoreResult | null; error: string | null }> => {
      // Migration 034 revoked client INSERT on chore_completions — the
      // server route is the only writer and derives the rewards from the
      // chore row itself. (hhId / playerId / the reward args stay in the
      // signature for compatibility; the server ignores client values.)
      try {
        const res = await fetch('/api/chores/complete', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ choreId }),
        })
        if (!res.ok) {
          let message = `Request failed (${res.status}).`
          try {
            const data = await res.json() as { error?: string }
            if (data.error) message = data.error
          } catch {
            // Keep the status-based message
          }
          return { data: null, error: message }
        }
        const data = (await res.json()) as SubmitChoreResult
        return { data, error: null }
      } catch (err) {
        return { data: null, error: err instanceof Error ? err.message : 'Network error.' }
      }
    },
    [],
  )

  // ── Verify / reject chore (GM-facing) ────────────────────────────────────

  const verifyChore = useCallback(
    async (
      completionId: string,
      approved: boolean,
      reason?: string | null,
    ): Promise<{ error: string | null; xpAwarded: number; goldAwarded: number }> => {
      // Prevent double-click on this specific row
      setProcessingIds(prev => {
        const next = new Set(prev)
        next.add(completionId)
        return next
      })

      // Optimistic removal — the row disappears instantly
      setPendingCompletions(prev =>
        prev.filter(c => c.completionId !== completionId),
      )

      // Single approval path: delegate to the hardened API routes
      // (/api/chores/approve + /api/chores/reject), which enforce the GM-role
      // check, household scoping, Zod validation, and the TOCTOU-safe
      // affected-row check server-side. This hook no longer writes to
      // chore_completions directly — the routes are the only writers.
      // (Improvement plan §1.4 — the client-direct verify path was removed.)
      try {
        const endpoint = approved ? '/api/chores/approve' : '/api/chores/reject'
        let res: Response
        try {
          res = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(
              approved
                ? { completionId }
                : { completionId, reason: reason?.trim() || null },
            ),
          })
        } catch (err) {
          // Network failure — re-insert into pending on failure
          if (mountedRef.current) fetchPending()
          return { error: err instanceof Error ? err.message : 'Network error.', xpAwarded: 0, goldAwarded: 0 }
        }

        if (!res.ok) {
          if (mountedRef.current) fetchPending()
          let message = `Request failed (${res.status}).`
          try {
            const data = await res.json() as { error?: string }
            if (data.error) message = data.error
          } catch {
            // Keep the status-based message
          }
          return { error: message, xpAwarded: 0, goldAwarded: 0 }
        }

        if (approved) {
          const data = await res.json() as { xpAwarded?: number; goldAwarded?: number }
          return { error: null, xpAwarded: data.xpAwarded ?? 0, goldAwarded: data.goldAwarded ?? 0 }
        }

        return { error: null, xpAwarded: 0, goldAwarded: 0 }
      } finally {
        setProcessingIds(prev => {
          const next = new Set(prev)
          next.delete(completionId)
          return next
        })
      }
    },
    [fetchPending],
  )

  return {
    pendingCompletions,
    loading,
    error,
    processingIds,
    refresh: fetchPending,
    submitChore,
    verifyChore,
  }
}
