import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from './fakeDb'
import { signParams } from '@/lib/freedomPay/sign'

const h = vi.hoisted(() => ({ db: null as unknown as InstanceType<typeof FakeDb>, activate: vi.fn(), alerts: [] as string[], emails: [] as string[] }))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => h.db.from(t), rpc: async () => ({ data: null, error: null }), auth: { admin: { getUserById: async () => ({ data: { user: { email: 'u@example.com' } }, error: null }) } } }) }))
vi.mock('@/lib/kaspiPay/settlePlanPayment', () => ({ activatePaidPlan: (...a: unknown[]) => h.activate(...a) }))
vi.mock('./notify', () => ({
  alertFounder: async (t: string) => { h.alerts.push(t) },
  emailCardUser: async (_u: string, subject: string) => { h.emails.push(subject) },
  planLabel: (p: string) => p,
}))

import { handleFreedomPayResult } from './settle'

const cfg = { merchantId: '1', secret: 'sekret', apiBase: 'https://x', testing: false }
const ORDER = '11111111-1111-4111-8111-111111111111'

function callback(over: Record<string, string> = {}, key = cfg.secret): Record<string, string> {
  const p: Record<string, string> = {
    pg_order_id: ORDER, pg_payment_id: '555', pg_amount: '5990', pg_currency: 'KZT', pg_result: '1',
    pg_card_pan: '4400 44** **** 4444', pg_card_brand: 'VISA', pg_salt: 'abc', ...over,
  }
  p.pg_sig = signParams('result', p, key)
  return p
}

function seedRow(over: Record<string, unknown> = {}) {
  h.db.table('card_payments').push({
    id: ORDER, user_id: 'u1', plan: 'pro', billing_period: 'monthly', amount: 5990, kind: 'first',
    status: 'pending', auto_renew: false, consent_at: null, subscription_id: null, testing: false, ...over,
  })
  h.db.table('profiles').push({ id: 'u1', is_admin: false })
}

beforeEach(() => {
  h.db = new FakeDb()
  h.activate.mockReset().mockResolvedValue('paid')
  h.alerts = []
  h.emails = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('handleFreedomPayResult', () => {
  it('отвергает неверную подпись и ничего не трогает', async () => {
    seedRow()
    const out = await handleFreedomPayResult(callback({}, 'wrong-key'), cfg)
    expect(out.kind).toBe('bad_signature')
    expect(h.db.table('card_payments')[0].status).toBe('pending')
    expect(h.activate).not.toHaveBeenCalled()
  })

  it('оплата: строка paid, тариф включается один раз, карта сохраняется маской', async () => {
    seedRow()
    expect((await handleFreedomPayResult(callback(), cfg)).kind).toBe('ok')
    const row = h.db.table('card_payments')[0]
    expect(row.status).toBe('paid')
    expect(row.provider_payment_id).toBe('555')
    expect(row.card_pan).toBe('•••• 4444')
    expect(h.activate).toHaveBeenCalledTimes(1)
    expect(h.activate.mock.calls[0][0]).toMatchObject({ user_id: 'u1', plan: 'pro', amount: 5990, billing_period: 'monthly' })
    expect(h.activate.mock.calls[0][2]).toBe('card')
  })

  it('повторный колбэк тариф второй раз не продлевает', async () => {
    seedRow()
    await handleFreedomPayResult(callback(), cfg)
    expect((await handleFreedomPayResult(callback(), cfg)).kind).toBe('ok')
    expect(h.activate).toHaveBeenCalledTimes(1)
  })

  it('сумма не сошлась: отказ, тариф не включён, основатель предупреждён', async () => {
    seedRow()
    const out = await handleFreedomPayResult(callback({ pg_amount: '1' }), cfg)
    expect(out).toEqual({ kind: 'rejected', reason: 'amount_mismatch' })
    expect(h.db.table('card_payments')[0].status).toBe('pending')
    expect(h.activate).not.toHaveBeenCalled()
    expect(h.alerts.length).toBe(1)
  })

  it('чужая валюта не принимается', async () => {
    seedRow()
    expect((await handleFreedomPayResult(callback({ pg_currency: 'USD' }), cfg)).kind).toBe('rejected')
    expect(h.activate).not.toHaveBeenCalled()
  })

  it('неизвестный заказ и не-UUID отвергаются', async () => {
    expect((await handleFreedomPayResult(callback(), cfg)).kind).toBe('rejected')
    expect((await handleFreedomPayResult(callback({ pg_order_id: '1; drop table' }), cfg)).kind).toBe('rejected')
  })

  it('тестовый платёж не включает боевой тариф', async () => {
    seedRow()
    const out = await handleFreedomPayResult(callback({ pg_testing_mode: '1' }), cfg)
    expect(out).toEqual({ kind: 'rejected', reason: 'mode_mismatch' })
    expect(h.activate).not.toHaveBeenCalled()
  })

  it('тестовый режим: тариф включается только администратору', async () => {
    const testCfg = { ...cfg, testing: true }
    seedRow({ testing: true })
    await handleFreedomPayResult(callback({ pg_testing_mode: '1' }), testCfg)
    expect(h.db.table('card_payments')[0].status).toBe('paid')
    expect(h.activate).not.toHaveBeenCalled() // не админ

    h.db = new FakeDb()
    seedRow({ testing: true })
    h.db.table('profiles')[0].is_admin = true
    await handleFreedomPayResult(callback({ pg_testing_mode: '1' }), testCfg)
    expect(h.activate).toHaveBeenCalledTimes(1)
  })

  it('опоздавший успех по закрытой (expired) строке всё равно засчитывается', async () => {
    seedRow({ status: 'expired' })
    await handleFreedomPayResult(callback(), cfg)
    expect(h.db.table('card_payments')[0].status).toBe('paid')
    expect(h.activate).toHaveBeenCalledTimes(1)
  })

  it('успех после ранее записанного отказа (повтор на той же странице) засчитывается', async () => {
    seedRow({ status: 'failed' })
    await handleFreedomPayResult(callback(), cfg)
    expect(h.db.table('card_payments')[0].status).toBe('paid')
    expect(h.activate).toHaveBeenCalledTimes(1)
  })

  it('отказ банка: строка failed с кодом, тариф не включается', async () => {
    seedRow()
    await handleFreedomPayResult(callback({ pg_result: '0', pg_failure_code: '10009', pg_failure_description: 'Недостаточно средств' }), cfg)
    const row = h.db.table('card_payments')[0]
    expect(row.status).toBe('failed')
    expect(row.failure_code).toBe('10009')
    expect(h.activate).not.toHaveBeenCalled()
  })

  it('галочка автопродления + профиль: заводится подписка с согласованной ценой', async () => {
    seedRow({ auto_renew: true, consent_at: '2026-12-10T05:00:00.000Z' })
    await handleFreedomPayResult(callback({ pg_recurring_profile_id: 'prof-1', pg_recurring_profile_expiry_date: '20311210' }), cfg)
    const subs = h.db.table('card_subscriptions')
    expect(subs).toHaveLength(1)
    expect(subs[0]).toMatchObject({ user_id: 'u1', plan: 'pro', consented_amount: 5990, recurring_profile_id: 'prof-1', status: 'active', card_pan: '•••• 4444' })
    expect(subs[0].profile_expires_at).toBe('2031-12-10T00:00:00Z')
    expect(h.db.table('card_payments')[0].subscription_id).toBe(subs[0].id)
  })

  it('без галочки подписка не заводится, даже если профиль пришёл', async () => {
    seedRow({ auto_renew: false })
    await handleFreedomPayResult(callback({ pg_recurring_profile_id: 'prof-1' }), cfg)
    expect(h.db.table('card_subscriptions')).toHaveLength(0)
  })

  it('галочка есть, а профиля нет: тариф включён, основатель предупреждён', async () => {
    seedRow({ auto_renew: true, consent_at: '2026-12-10T05:00:00.000Z' })
    await handleFreedomPayResult(callback(), cfg)
    expect(h.activate).toHaveBeenCalledTimes(1)
    expect(h.db.table('card_subscriptions')).toHaveLength(0)
    expect(h.alerts.some(a => a.includes('рекуррентн'))).toBe(true)
  })

  it('новая подписка заменяет прежнюю действующую', async () => {
    seedRow({ auto_renew: true, consent_at: '2026-12-10T05:00:00.000Z' })
    h.db.table('card_subscriptions').push({ id: 'old', user_id: 'u1', status: 'active' })
    await handleFreedomPayResult(callback({ pg_recurring_profile_id: 'prof-2' }), cfg)
    const subs = h.db.table('card_subscriptions')
    expect(subs.find(s => s.id === 'old')?.status).toBe('cancelled')
    expect(subs.filter(s => s.status === 'active')).toHaveLength(1)
  })

  it('продление успешно: счётчик неудач сбрасывается, тариф включается как автопродление', async () => {
    seedRow({ kind: 'renewal', subscription_id: 'sub1' })
    h.db.table('card_subscriptions').push({ id: 'sub1', user_id: 'u1', status: 'active', fail_count: 2, last_error: 'x' })
    await handleFreedomPayResult(callback(), cfg)
    expect(h.db.table('card_subscriptions')[0]).toMatchObject({ fail_count: 0, last_error: null })
    expect(h.activate.mock.calls[0][2]).toBe('card_renewal')
    expect(h.emails).toContain('Подписка продлена')
  })

  it('отказ при продлении считается неудачей; третья подряд останавливает подписку', async () => {
    seedRow({ kind: 'renewal', subscription_id: 'sub1' })
    h.db.table('card_subscriptions').push({ id: 'sub1', user_id: 'u1', plan: 'pro', status: 'active', fail_count: 2 })
    await handleFreedomPayResult(callback({ pg_result: '0', pg_failure_code: '10009' }), cfg)
    expect(h.db.table('card_subscriptions')[0]).toMatchObject({ status: 'failed', fail_count: 3 })
    expect(h.activate).not.toHaveBeenCalled()
  })

  it('временный сбой чтения у нас: просим Freedom Pay повторить', async () => {
    h.db.failNext['card_payments'] = { message: 'db down' }
    expect((await handleFreedomPayResult(callback(), cfg)).kind).toBe('retry')
  })
})
