import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const h = vi.hoisted(() => ({ settle: vi.fn(), grant: vi.fn() }))
vi.mock('@/lib/kaspiPay/settlePlanPayment', () => ({ checkAndSettlePlanPayment: h.settle }))
vi.mock('@/lib/docCredits', () => ({ grantDocPack: h.grant }))

import { retryUngrantedDocPacks, settleUserDocPacks } from './docPackSettle'

function db(rows: Array<Record<string, unknown>>, error: { message: string } | null = null) {
  const q: Record<string, unknown> = {}
  Object.assign(q, {
    select: () => q, eq: () => q, or: () => q, is: () => q,
    then: (resolve: (v: unknown) => void) => resolve({ data: error ? null : rows, error }),
  })
  return { from: () => q } as unknown as SupabaseClient
}

beforeEach(() => { h.settle.mockReset(); h.grant.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('doc pack recovery', () => {
  it('pending pack rows are checked with Kaspi, paid-but-ungranted rows are granted', async () => {
    h.settle.mockResolvedValue('paid'); h.grant.mockResolvedValue({ granted: true, credits: 10, until: null })
    await settleUserDocPacks(db([{ id: 'a', status: 'pending' }, { id: 'b', status: 'paid', credits_granted_at: null }]), 'u1')
    expect(h.settle).toHaveBeenCalledTimes(1)
    expect(h.settle.mock.calls[0][0]).toMatchObject({ id: 'a' })
    expect(h.grant).toHaveBeenCalledWith(expect.anything(), 'b', 10, 90)
  })

  it('never throws: a Kaspi or database failure only logs', async () => {
    h.settle.mockRejectedValue(new Error('kaspi down')); h.grant.mockRejectedValue(new Error('db down'))
    await expect(settleUserDocPacks(db([{ id: 'a', status: 'pending' }, { id: 'b', status: 'paid' }]), 'u1')).resolves.toBeUndefined()
    await expect(settleUserDocPacks(db([], { message: 'boom' }), 'u1')).resolves.toBeUndefined()
  })

  it('cron sweep counts only successful grants', async () => {
    h.grant.mockResolvedValueOnce({ granted: true, credits: 10, until: null }).mockRejectedValueOnce(new Error('x'))
    expect(await retryUngrantedDocPacks(db([{ id: 'a', status: 'paid' }, { id: 'b', status: 'paid' }]))).toBe(1)
  })
})
