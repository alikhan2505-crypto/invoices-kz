import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'

const h = vi.hoisted(() => ({ cfg: {} as object | null }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/freedomPay/client', () => ({ getFreedomPayConfig: () => h.cfg, FATAL_RECURRING_CODES: new Set() }))

import { makeSecDb } from '@/lib/kaspiShop/secDb.testkit'
import { PLAN_PRICES } from '@/lib/plans/pricing'
import { usersRenewedByCard } from './autoRenew'

const profile = { id: 'u1', plan: 'basic', plan_expires_at: '2027-01-14T07:56:00' }
const sub = { user_id: 'u1', status: 'active', plan: 'basic', billing_period: 'monthly', consented_amount: PLAN_PRICES.basic.monthly }
const run = async (s: object) => {
  const db = makeSecDb({ card_subscriptions: [{ ...sub, ...s }] })
  return [...await usersRenewedByCard(db.client as SupabaseClient, [profile])]
}
beforeEach(() => { h.cfg = {} })

describe('usersRenewedByCard', () => {
  it('действующая автооплата того же тарифа', async () => { expect(await run({})).toEqual(['u1']) })
  it('отменённая, на другой тариф или на старую цену: карта не спишет', async () => {
    expect(await run({ status: 'cancelled' })).toEqual([])
    expect(await run({ plan: 'pro' })).toEqual([])
    expect(await run({ consented_amount: 1 })).toEqual([])
  })
  it('карты выключены (нет ключей): автосписаний нет', async () => {
    h.cfg = null
    expect(await run({})).toEqual([])
  })
  it('таблица не читается: ошибка, а не «автооплаты нет»', async () => {
    const db = makeSecDb({})
    db.fail.add('card_subscriptions')
    await expect(usersRenewedByCard(db.client as SupabaseClient, [profile])).rejects.toThrow()
  })
})
