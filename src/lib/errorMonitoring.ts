/**
 * Error monitoring for Quest Forge.
 *
 * Production implementation: structured JSON logging to stdout/stderr.
 * Vercel captures stdout/stderr automatically as Vercel Logs, so every
 * line emitted here is queryable in the Vercel dashboard (filter by
 * `service: "quest-forge"` or `level: "error"`) with no extra integration,
 * no third-party account, and no new dependency.
 *
 * If alerting (paging someone when errors spike) is ever needed, Sentry
 * is the next step — it would plug in behind `logError` here without
 * changing any call site.
 *
 * @example
 * import { logError, logWarning } from '@/lib/errorMonitoring'
 * logWarning('[ai] rate limit reached', { remaining: 0, limit: 1400 })
 */

type LogContext = Record<string, unknown>

const SERVICE = 'quest-forge'

function environment(): string {
  try {
    return (
      (typeof process !== 'undefined' && process.env?.NODE_ENV) ||
      'development'
    )
  } catch {
    return 'development'
  }
}

/**
 * JSON.stringify that never throws: Error objects become
 * { name, message, stack } and circular references become '[Circular]'.
 */
function safeStringify(value: unknown): string {
  const seen = new Set<object>()
  return JSON.stringify(value, (_key, val: unknown) => {
    if (val instanceof Error) {
      return { name: val.name, message: val.message, stack: val.stack }
    }
    if (val !== null && typeof val === 'object') {
      if (seen.has(val)) return '[Circular]'
      seen.add(val)
    }
    return val
  })
}

/** Emit one structured log line (one JSON object per line, Vercel-parseable).
 *  Caller context is spread first so the base fields (timestamp, level,
 *  service, environment, message) always win on a key collision. */
function emit(
  level: 'error' | 'warning',
  message: string,
  context?: LogContext,
): void {
  try {
    const record: Record<string, unknown> = {
      ...(context ?? {}),
      timestamp: new Date().toISOString(),
      level,
      service: SERVICE,
      environment: environment(),
      message,
    }
    const line = safeStringify(record)
    if (level === 'error') console.error(line)
    else console.warn(line)
  } catch {
    // Logging must never throw — callers are already in error paths.
    try {
      console.error(`[${SERVICE}] ${message}`)
    } catch {
      /* ignore */
    }
  }
}

export function logError(error: Error, context?: LogContext): void {
  const err = error instanceof Error ? error : new Error(String(error))
  emit('error', err.message, {
    ...(context ?? {}),
    error: { name: err.name, message: err.message, stack: err.stack },
  })
}

export function logWarning(message: string, context?: LogContext): void {
  emit('warning', message, context)
}
