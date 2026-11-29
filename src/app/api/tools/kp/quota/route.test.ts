import { describe, it, expect, vi, beforeEach } from 'vitest'

// Пакет документов (29.11.2026): после 3 бесплатных КП вошедший тратит документ из пакета.
const h = vi.hoisted(() => ({ used: 0, user: null as string | null, spent: null as { credits: number; until: string | null } | null, pack: null as { credits: number; until: string | null } | null }))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/toolQuota', () => ({
  almatyQuarter: () => '2026Q4', clientIp: () => '1.2.3.4', kpClaimKey: () => 'k', KP_QUARTER_LIMIT: 3,
  nextQuarterStart: () => '2027-01-01', readCounter: async () => ({ ok: true, used: h.used }),
  remainingOf: (used: number, limit: number) => Math.max(0, limit - used), writeCounter: async () => true,
}))
vi.mock('@/lib/docPackSettle', () => ({ settleUserDocPacks: vi.fn(async () => undefined) }))
vi.mock('@/lib/docCredits', () => ({
  userIdFromRequest: vi.fn(async () => h.user),
  consumeDocCredit: vi.fn(async () => h.spent),
  readDocCredits: vi.fn(async () => h.pack),
}))

import { NextRequest } from 'next/server'
import { GET, POST } from './route'
import { consumeDocCredit } from '@/lib/docCredits'

const post = () => POST(new NextRequest('http://localhost/api/tools/kp/quota', { method: 'POST' }))
const get = () => GET(new NextRequest('http://localhost/api/tools/kp/quota'))

beforeEach(() => { h.used = 0; h.user = null; h.spent = null; h.pack = null; vi.mocked(consumeDocCredit).mockClear() })

describe('/api/tools/kp/quota with a doc pack', () => {
  it('free slots are used first, the pack is not touched', async () => {
    h.user = 'u1'; h.spent = { credits: 9, until: null }
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, remaining: 2 })
    expect(vi.mocked(consumeDocCredit)).not.toHaveBeenCalled()
  })

  it('free slots gone + signed in with a pack: spends one document from the pack', async () => {
    h.used = 3; h.user = 'u1'; h.spent = { credits: 9, until: '2027-02-27T00:00:00.000Z' }
    const res = await post()
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({ ok: true, remaining: 0, credits: 9, creditsUntil: '2027-02-27T00:00:00.000Z' })
  })

  it('free slots gone + no pack (or anonymous): 429 limit as before', async () => {
    h.used = 3; h.user = 'u1'; h.spent = null
    let res = await post()
    expect(res.status).toBe(429)
    expect(await res.json()).toMatchObject({ error: 'limit', credits: 0 })
    h.user = null
    res = await post()
    expect(res.status).toBe(429)
    expect(await res.json()).not.toHaveProperty('credits')
    // вошедший: списание, добор висящих пакетов, ещё одна попытка; аноним пакет не трогает
    expect(vi.mocked(consumeDocCredit)).toHaveBeenCalledTimes(2)
  })

  it('GET adds the pack only for a signed-in visitor', async () => {
    h.used = 3
    expect(await (await get()).json()).toEqual({ remaining: 0, limit: 3, resetsAt: '2027-01-01' })
    h.user = 'u1'; h.pack = { credits: 4, until: '2027-02-27T00:00:00.000Z' }
    expect(await (await get()).json()).toMatchObject({ credits: 4, creditsUntil: '2027-02-27T00:00:00.000Z' })
  })
})
