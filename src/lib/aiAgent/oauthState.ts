import crypto from 'crypto'
import { getKey } from './connection'

const STATE_TTL_MS = 10 * 60 * 1000 // 10 minutes -- generous for a user to complete Instagram's own consent screen

// The Instagram OAuth callback (Task 6) is a real browser redirect from
// Meta, not our own fetch -- there's no Authorization bearer header to
// identify the user from, unlike every other route in this codebase. This
// signed, self-contained state param carries the user id through the
// redirect instead, HMAC'd with the same AI_AGENT_ENCRYPTION_KEY so it
// can't be forged (a forged state could otherwise let one user attach
// their own Instagram OAuth grant to a DIFFERENT user's agent).
//
// Multi-agent (2026-08-20): the state optionally carries the agent id the
// connection should attach to, so the callback no longer has to guess "the
// user's single agent". agentId rides inside the same signed payload --
// the signature covers it, so a caller can't rewrite the state to target a
// different agent. Ownership (agent belongs to userId) is still verified
// server-side in the callback; the signature only proves WE issued the pair.
//
// returnTo (16.10.2026): 'setup' -- подключение начато из мастера
// /ai-agent/setup, и callback возвращает туда, а не на вкладку «Каналы».
// Тоже под подписью: подменить, куда вернуть, нельзя (а значения, кроме
// закрытого списка, и не принимаются). 'setup-salon' -- то же самое, но в
// мастере выбрана карточка «Салон», а планировщика ещё нет: по полям агента
// этот выбор не виден, поэтому callback возвращает его в адресе.
export type OAuthReturnTo = 'setup' | 'setup-salon'

export function parseReturnTo(value: unknown): OAuthReturnTo | undefined {
  return value === 'setup' || value === 'setup-salon' ? value : undefined
}

export function createOAuthState(userId: string, agentId?: string, returnTo?: OAuthReturnTo): string {
  const target = parseReturnTo(returnTo)
  const payload = JSON.stringify({ userId, ...(agentId ? { agentId } : {}), ...(target ? { returnTo: target } : {}), nonce: crypto.randomBytes(8).toString('hex'), exp: Date.now() + STATE_TTL_MS })
  const payloadB64 = Buffer.from(payload).toString('base64url')
  const sig = crypto.createHmac('sha256', getKey()).update(payloadB64).digest('base64url')
  return `${payloadB64}.${sig}`
}

export function verifyOAuthState(state: string): { userId: string; agentId?: string; returnTo?: OAuthReturnTo } | null {
  const parts = state.split('.')
  if (parts.length !== 2) return null
  const [payloadB64, sig] = parts
  const expectedSig = crypto.createHmac('sha256', getKey()).update(payloadB64).digest('base64url')
  const sigBuf = Buffer.from(sig)
  const expectedBuf = Buffer.from(expectedSig)
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) return null
  let payload: { userId: string; agentId?: string; returnTo?: string; exp: number }
  try {
    payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (Date.now() > payload.exp) return null
  const returnTo = parseReturnTo(payload.returnTo)
  return {
    userId: payload.userId,
    ...(payload.agentId ? { agentId: payload.agentId } : {}),
    ...(returnTo ? { returnTo } : {}),
  }
}
