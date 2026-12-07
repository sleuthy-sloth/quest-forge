import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { logError, logWarning } from '../errorMonitoring'

type LogRecord = {
  timestamp?: string
  level?: string
  service?: string
  environment?: string
  message?: string
  context?: unknown
  error?: { name?: string; message?: string; stack?: string }
  // Caller context is spread onto the record as top-level fields.
  [key: string]: unknown
}

describe('errorMonitoring', () => {
  let errorSpy: ReturnType<typeof vi.spyOn>
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    errorSpy.mockRestore()
    warnSpy.mockRestore()
  })

  function parseLine(
    spy: ReturnType<typeof vi.spyOn>,
  ): LogRecord {
    expect(spy).toHaveBeenCalledTimes(1)
    return JSON.parse(String(spy.mock.calls[0][0])) as LogRecord
  }

  it('logWarning writes one JSON line with level, service and message', () => {
    logWarning('[ai] rate limit reached', { remaining: 0, limit: 1400 })
    const record = parseLine(warnSpy)
    expect(record.level).toBe('warning')
    expect(record.service).toBe('quest-forge')
    expect(record.message).toBe('[ai] rate limit reached')
    // Caller context is spread onto the record as top-level fields.
    expect(record.remaining).toBe(0)
    expect(record.limit).toBe(1400)
    expect(typeof record.timestamp).toBe('string')
    expect(errorSpy).not.toHaveBeenCalled()
  })

  it('logError writes one JSON line with the error name, message and stack', () => {
    const err = new Error('boom')
    err.name = 'TestError'
    logError(err, { context: 'story opening usage counter' })
    const record = parseLine(errorSpy)
    expect(record.level).toBe('error')
    expect(record.message).toBe('boom')
    expect(record.error?.name).toBe('TestError')
    expect(record.error?.message).toBe('boom')
    expect(typeof record.error?.stack).toBe('string')
    expect(record.context).toBe('story opening usage counter')
    expect(warnSpy).not.toHaveBeenCalled()
  })

  it('logError accepts a non-Error without throwing', () => {
    logError('plain string' as unknown as Error)
    const record = parseLine(errorSpy)
    expect(record.message).toBe('plain string')
  })

  it('never throws on circular context', () => {
    const circular: Record<string, unknown> = {}
    circular.self = circular
    expect(() => logWarning('circular', circular)).not.toThrow()
    expect(() => logError(new Error('x'), circular)).not.toThrow()
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(errorSpy).toHaveBeenCalledTimes(1)
  })

  it('logWarning works without context', () => {
    logWarning('[ai] OPENROUTER_API_KEY not set — cannot generate')
    const record = parseLine(warnSpy)
    expect(record.message).toBe(
      '[ai] OPENROUTER_API_KEY not set — cannot generate',
    )
  })
})
