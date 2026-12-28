import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import crypto from 'crypto'
import { getKey } from './connection'
import { createOAuthState, parseReturnTo, verifyOAuthState } from './oauthState'

describe('createOAuthState / verifyOAuthState', () => {
  beforeEach(() => {
    process.env.AI_AGENT_ENCRYPTION_KEY = 'a'.repeat(64) // 32 bytes hex, matches AES-256 key length used elsewhere in this codebase
  })
  afterEach(() => {
    delete process.env.AI_AGENT_ENCRYPTION_KEY
    vi.useRealTimers()
  })

  it('round-trips the user id through a created state', () => {
    const state = createOAuthState('user-123')
    expect(verifyOAuthState(state)).toEqual({ userId: 'user-123' })
  })

  it('round-trips an optional agent id alongside the user id (multi-agent)', () => {
    const state = createOAuthState('user-123', 'agent-456')
    expect(verifyOAuthState(state)).toEqual({ userId: 'user-123', agentId: 'agent-456' })
  })

  it('carries returnTo=setup for a connect started from the setup wizard', () => {
    const state = createOAuthState('user-123', 'agent-456', 'setup')
    expect(verifyOAuthState(state)).toEqual({ userId: 'user-123', agentId: 'agent-456', returnTo: 'setup' })
  })

  it('carries the salon choice of the wizard, and nothing outside the closed list', () => {
    const state = createOAuthState('user-123', 'agent-456', 'setup-salon')
    expect(verifyOAuthState(state)).toEqual({ userId: 'user-123', agentId: 'agent-456', returnTo: 'setup-salon' })
    for (const bad of ['https://evil.example', 'setup-shop', 'SETUP', '', null]) {
      expect(verifyOAuthState(createOAuthState('user-123', 'agent-456', bad as never))).toEqual({ userId: 'user-123', agentId: 'agent-456' })
      expect(parseReturnTo(bad)).toBeUndefined()
    }
    expect(parseReturnTo('setup')).toBe('setup')
    expect(parseReturnTo('setup-salon')).toBe('setup-salon')
  })

  it('drops an unknown returnTo even when the payload is correctly signed', () => {
    const b64 = Buffer.from(JSON.stringify({ userId: 'user-123', returnTo: 'https://evil.example', exp: Date.now() + 60_000 })).toString('base64url')
    const sig = crypto.createHmac('sha256', getKey()).update(b64).digest('base64url')
    expect(verifyOAuthState(`${b64}.${sig}`)).toEqual({ userId: 'user-123' })
  })

  it('rejects returnTo swapped without re-signing', () => {
    const [b64, sig] = createOAuthState('user-123', 'agent-456', 'setup').split('.')
    const payload = JSON.parse(Buffer.from(b64, 'base64url').toString())
    const forged = Buffer.from(JSON.stringify({ ...payload, returnTo: 'setup-salon' })).toString('base64url')
    expect(verifyOAuthState(`${forged}.${sig}`)).toBeNull()
  })

  it('rejects a tampered state', () => {
    const state = createOAuthState('user-123')
    const tampered = state.slice(0, -1) + (state.endsWith('a') ? 'b' : 'a')
    expect(verifyOAuthState(tampered)).toBeNull()
  })

  it('rejects a malformed state with no signature', () => {
    expect(verifyOAuthState('not-a-real-state')).toBeNull()
  })

  it('rejects an expired state', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-15T12:00:00.000Z'))
    const state = createOAuthState('user-123')
    vi.setSystemTime(new Date('2026-08-15T12:11:00.000Z')) // 11 minutes later, past the 10-minute window
    expect(verifyOAuthState(state)).toBeNull()
  })
})
