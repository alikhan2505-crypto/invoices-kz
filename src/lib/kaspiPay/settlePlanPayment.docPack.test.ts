import { describe, it, expect, vi, beforeEach } from 'vitest'

// Пакет документов (plan 'docs10'): оплаченная строка начисляет документы, а не тариф.
const h = vi.hoisted(() => ({
  kaspi: 'paid' as string,
  claimed: [{ id: 'pr1', wallet_amount: 0 }] as Array<Record<string, unknown>>,
  profileUpdates: [] as unknown[],
  grant: vi.fn(),
}))

vi.mock('@supabase/supabase-js', () => {
  const chain = (table: string) => {
    const q: Record<string, unknown> = {
      update: (patch: unknown) => { if (table === 'profiles') h.profileUpdates.push(patch); return q },
      eq: () => q, is: () => q, select: () => q, single: async () => ({ data: { company_name: 'ТОО Тест' } }),
      then: (resolve: (v: unknown) => void) => resolve({ data: table === 'payment_requests' ? h.claimed : [], error: null }),
    }
    return q
  }
  return { createClient: () => ({ from: (t: string) => chain(t), rpc: async () => ({ data: null, error: null }) }) }
})
vi.mock('./connection', () => ({ loadPlatformConnection: async () => ({ id: 'conn' }) }))
vi.mock('./client', () => ({ checkStatus: async () => ({ status: h.kaspi }) }))
vi.mock('@/lib/docCredits', () => ({ grantDocPack: h.grant }))

import { checkAndSettlePlanPayment } from './settlePlanPayment'

const row = { id: 'pr1', user_id: 'u1', plan: 'docs10', amount: 990, qr_operation_id: 'op-1', created_at: new Date().toISOString() }

beforeEach(() => {
  h.kaspi = 'paid'
  h.claimed = [{ id: 'pr1', wallet_amount: 0 }]
  h.profileUpdates = []
  h.grant.mockReset()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('checkAndSettlePlanPayment: doc pack', () => {
  it('grants 10 documents for 90 days and never writes a plan into the profile', async () => {
    h.grant.mockResolvedValue({ credits: 10, until: '2027-03-01T00:00:00.000Z' })
    expect(await checkAndSettlePlanPayment(row)).toBe('paid')
    expect(h.grant).toHaveBeenCalledWith(expect.anything(), 'pr1', 10, 90)
    expect(h.profileUpdates).toEqual([])
  })

  it('retries a failed grant and still reports paid (the row is already claimed)', async () => {
    h.grant.mockRejectedValueOnce(new Error('db down')).mockResolvedValueOnce({ credits: 10, until: null })
    expect(await checkAndSettlePlanPayment(row)).toBe('paid')
    expect(h.grant).toHaveBeenCalledTimes(2)
  })

  it('logs CRITICAL when every grant attempt fails', async () => {
    h.grant.mockRejectedValue(new Error('db down'))
    expect(await checkAndSettlePlanPayment(row)).toBe('paid')
    expect(h.grant).toHaveBeenCalledTimes(3)
    expect(vi.mocked(console.error).mock.calls.some(c => String(c[0]).startsWith('CRITICAL: doc pack payment'))).toBe(true)
  })

  it('a row already settled by another caller is not granted twice', async () => {
    h.claimed = []
    expect(await checkAndSettlePlanPayment(row)).toBe('paid')
    expect(h.grant).not.toHaveBeenCalled()
  })

  it('an unpaid QR grants nothing', async () => {
    h.kaspi = 'pending'
    expect(await checkAndSettlePlanPayment(row)).toBe('not_paid')
    expect(h.grant).not.toHaveBeenCalled()
  })
})
