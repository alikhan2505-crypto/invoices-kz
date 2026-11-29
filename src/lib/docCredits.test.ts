import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { consumeDocCredit, effectiveCredits, grantDocPack, isDocCreditTool, userIdFromRequest } from './docCredits'

const NOW = new Date('2026-12-01T00:00:00Z').getTime()

describe('doc pack credits', () => {
  it('only КП, АВР and накладная spend the pack (not invoices)', () => {
    expect(['kp', 'avr', 'nakladnaya'].every(isDocCreditTool)).toBe(true)
    expect(['schet', 'kontragent', '', null].some(isDocCreditTool)).toBe(false)
  })

  it('an expired, empty or missing pack counts as zero', () => {
    expect(effectiveCredits({ doc_credits: 7, doc_credits_expires_at: '2027-01-01T00:00:00+00:00' }, NOW)).toEqual({ credits: 7, until: '2027-01-01T00:00:00.000Z' })
    expect(effectiveCredits({ doc_credits: 7, doc_credits_expires_at: '2026-11-30T00:00:00+00:00' }, NOW)).toEqual({ credits: 0, until: null })
    expect(effectiveCredits({ doc_credits: 0, doc_credits_expires_at: '2027-01-01T00:00:00+00:00' }, NOW)).toEqual({ credits: 0, until: null })
    expect(effectiveCredits(null, NOW)).toEqual({ credits: 0, until: null })
  })

  it('consume: -1 from the database means no pack; a number is what is left', async () => {
    const rpc = vi.fn()
    const db = {
      rpc,
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { doc_credits: 4, doc_credits_expires_at: '2099-01-01T00:00:00Z' }, error: null }) }) }) }),
    } as unknown as SupabaseClient
    rpc.mockResolvedValueOnce({ data: -1, error: null })
    expect(await consumeDocCredit(db, 'u1')).toBeNull()
    rpc.mockResolvedValueOnce({ data: 4, error: null })
    expect(await consumeDocCredit(db, 'u1')).toEqual({ credits: 4, until: '2099-01-01T00:00:00.000Z' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } })
    expect(await consumeDocCredit(db, 'u1')).toBeNull()
    expect(rpc).toHaveBeenCalledWith('consume_doc_credit', { p_user: 'u1' })
  })

  it('grant: tied to the payment row (idempotent in the database), throws on failure', async () => {
    const rpc = vi.fn().mockResolvedValueOnce({ data: [{ granted: true, credits: 13, expires_at: '2027-03-01T00:00:00+00:00' }], error: null })
    const db = { rpc } as unknown as SupabaseClient
    expect(await grantDocPack(db, 'pr1', 10, 90)).toEqual({ granted: true, credits: 13, until: '2027-03-01T00:00:00.000Z' })
    expect(rpc).toHaveBeenCalledWith('grant_doc_pack', { p_payment_id: 'pr1', p_count: 10, p_days: 90 })
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'down' } })
    await expect(grantDocPack(db, 'pr1', 10, 90)).rejects.toThrow(/grant_doc_pack failed/)
    rpc.mockResolvedValueOnce({ data: [], error: null })
    await expect(grantDocPack(db, 'pr1', 10, 90)).rejects.toThrow(/not found/)
  })

  it('user id comes only from a valid bearer token', async () => {
    const auth = { auth: { getUser: vi.fn(async (tok: string) => (tok === 'good' ? { data: { user: { id: 'u1' } }, error: null } : { data: { user: null }, error: { message: 'bad' } })) } } as unknown as SupabaseClient
    expect(await userIdFromRequest(auth, new Headers({ authorization: 'Bearer good' }))).toBe('u1')
    expect(await userIdFromRequest(auth, new Headers({ authorization: 'Bearer bad' }))).toBeNull()
    expect(await userIdFromRequest(auth, new Headers())).toBeNull()
  })
})
