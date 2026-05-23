/**
 * Error monitoring stub for Quest Forge.
 * Currently logs to console; replace with Sentry or Vercel Logs in production.
 *
 * @example
 * import { logError, logWarning } from '@/lib/errorMonitoring'
 * logWarning('[ai] rate limit reached', { remaining: 0, limit: 1400 })
 */

export function logError(error: Error, context?: Record<string, unknown>): void {
  console.error('[ErrorMonitor]', error.message, context)
  // TODO: Replace with Sentry or Vercel Logs integration
}

export function logWarning(message: string, context?: Record<string, unknown>): void {
  console.warn('[ErrorMonitor]', message, context)
}
