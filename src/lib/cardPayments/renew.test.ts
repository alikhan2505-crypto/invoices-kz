import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from './fakeDb'

const h = vi.hoisted(() => ({ db: null as unknown as InstanceType<typeof FakeDb>, charge: vi.fn(), alerts: [] as string[], emails: [] as string[] }))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => h.db.from(t), rpc: async () => ({ data: null, error: null }), auth: { admin: { getUserById: async () => ({ data: { user: { email: 'u@example.com' } }, error: null }) } } }) }))
vi.mock('@/lib/freedomPay/client', () => ({
  getFreedomPayConfig: () => ({ merchantId: '1', secret: 's', apiBase: 'https://x', testing: false }),
  makeRecurringPayment: (...a: unknown[]) => h.charge(...a),
  siteBaseUrl: () => 'https://invoices.kz',
  FATAL_RECURRING_CODES: new Set(['340', '91011', '9101', '94031']),
}))
vi.mock('./notify', () => ({
  alertFounder: async (t: string) => { h.alerts.push(t) },
  emailCardUser: async (_u: string, subject: string) => { h.emails.push(subject) },
  planLabel: (p: string) => p,
}))

import { decideRenewal, runCardRenewals } from './renew'
import { nextFailureState } from './subscriptions'

const NOW = new Date('2026-12-10T05:45:00.000Z')
const hours = (n: number) => new Date(NOW.getTime() + n * 3600_000).toISOString().replace('Z', '')
const isoAt = (n: number) => new Date(NOW.getTime() + n * 3600_000).toISOString()

type Res = { data: unknown; error: unknown }
type Row = Record<string, unknown>

// Чтение отдаёт копии строк, как настоящая база: второй запуск видит снимок до чужого захвата,
// а не ту же строку в памяти.
function copyRowsOnRead(db: InstanceType<typeof FakeDb>) {
  const orig = db.from.bind(db)
  db.from = (t: string) => {
    const q = orig(t)
    const origThen = q.then
    q.then = (resolve: (v: Res) => void, reject?: (e: unknown) => void) =>
      origThen((v: Res) => resolve(Array.isArray(v.data) ? { ...v, data: v.data.map((r: Row) => ({ ...r })) } : v), reject)
    return q
  }
}

// Захват подписки (update с last_charge_at) падает ошибкой базы.
function failClaims(db: InstanceType<typeof FakeDb>) {
  const orig = db.from.bind(db)
  db.from = (t: string) => {
    const q = orig(t)
    if (t !== 'card_subscriptions') return q
    const origUpdate = q.update
    q.update = (p: Row) => {
      if ('last_charge_at' in p) db.failNext[t] = { code: '42703', message: 'column does not exist' }
      return origUpdate(p)
    }
    return q
  }
}

// Вызвать действие при первом обращении к таблице (подменить состояние «между» шагами).
function onFirstFrom(db: InstanceType<typeof FakeDb>, table: string, act: () => void) {
  const orig = db.from.bind(db)
  let done = false
  db.from = (t: string) => {
    if (t === table && !done) { done = true; act() }
    return orig(t)
  }
}

describe('decideRenewal', () => {
  const sub = { plan: 'pro' as const, consented_amount: 5990, billing_period: 'monthly' as const }
  it('за сутки до конца срока: списываем', () => {
    expect(decideRenewal(sub, { plan: 'pro', plan_expires_at: hours(20) }, NOW).action).toBe('charge')
  })
  it('раньше чем за сутки: ждём', () => {
    expect(decideRenewal(sub, { plan: 'pro', plan_expires_at: hours(30) }, NOW)).toEqual({ action: 'skip', reason: 'not_due' })
  })
  it('срок уже вышел, но не больше недели: ещё пробуем', () => {
    expect(decideRenewal(sub, { plan: 'pro', plan_expires_at: hours(-48) }, NOW).action).toBe('charge')
  })
  it('больше недели после окончания: подписку закрываем', () => {
    expect(decideRenewal(sub, { plan: 'pro', plan_expires_at: hours(-24 * 8) }, NOW).action).toBe('lapse')
  })
  it('человек сменил тариф: не трогаем', () => {
    expect(decideRenewal(sub, { plan: 'basic', plan_expires_at: hours(10) }, NOW).action).toBe('skip')
  })
  it('цена выросла выше согласованной: не списываем', () => {
    expect(decideRenewal({ ...sub, consented_amount: 4990 }, { plan: 'pro', plan_expires_at: hours(10) }, NOW).action).toBe('price_changed')
  })
})

describe('nextFailureState', () => {
  it('третья неудача подряд останавливает, первая и вторая нет', () => {
    expect(nextFailureState(0, '10009')).toEqual({ failCount: 1, stop: false })
    expect(nextFailureState(1, '10009')).toEqual({ failCount: 2, stop: false })
    expect(nextFailureState(2, '10009')).toEqual({ failCount: 3, stop: true })
  })
  it('фатальный код останавливает сразу', () => {
    expect(nextFailureState(0, '91011').stop).toBe(true)
    expect(nextFailureState(0, '10000').stop).toBe(false)
  })
})

describe('runCardRenewals', () => {
  beforeEach(() => {
    h.db = new FakeDb()
    h.charge.mockReset().mockResolvedValue({ ok: true, paymentId: 'p-1' })
    h.alerts = []
    h.emails = []
    vi.spyOn(console, 'error').mockImplementation(() => {})
    // last_charge_at ставится при создании подписки (settle.ts): месяц назад.
    h.db.table('card_subscriptions').push({ id: 'sub1', user_id: 'u1', plan: 'pro', billing_period: 'monthly', consented_amount: 5990, recurring_profile_id: 'prof-1', status: 'active', fail_count: 0, last_charge_at: isoAt(-24 * 30) })
    h.db.table('profiles').push({ id: 'u1', plan: 'pro', plan_expires_at: hours(10) })
  })

  it('списывает по профилю на ту сумму, что видел человек, и создаёт строку renewal', async () => {
    const s = await runCardRenewals(NOW)
    expect(s.charged).toBe(1)
    expect(h.charge).toHaveBeenCalledTimes(1)
    expect(h.charge.mock.calls[0][1]).toMatchObject({ profileId: 'prof-1', amount: 5990 })
    const rows = h.db.table('card_payments')
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ kind: 'renewal', status: 'pending', amount: 5990, subscription_id: 'sub1', provider_payment_id: 'p-1' })
    expect(h.charge.mock.calls[0][1].orderId).toBe(rows[0].id)
  })

  it('второй запуск в те же сутки не списывает повторно', async () => {
    await runCardRenewals(NOW)
    const s = await runCardRenewals(NOW)
    expect(s.charged).toBe(0)
    expect(h.charge).toHaveBeenCalledTimes(1)
  })

  it('до срока далеко: ничего не списывается', async () => {
    h.db.table('profiles')[0].plan_expires_at = hours(24 * 10)
    const s = await runCardRenewals(NOW)
    expect(s.charged).toBe(0)
    expect(h.charge).not.toHaveBeenCalled()
  })

  it('отказ Freedom Pay: строка failed, неудача записана, подписка пока активна', async () => {
    h.charge.mockResolvedValue({ ok: false, code: '10000', description: 'temp' })
    const s = await runCardRenewals(NOW)
    expect(s.failed).toBe(1)
    expect(h.db.table('card_payments')[0].status).toBe('failed')
    expect(h.db.table('card_subscriptions')[0]).toMatchObject({ status: 'active', fail_count: 1 })
    expect(h.emails).toContain('Не удалось продлить подписку')
  })

  it('фатальный код останавливает подписку сразу', async () => {
    h.charge.mockResolvedValue({ ok: false, code: '91011', description: 'refunded' })
    await runCardRenewals(NOW)
    expect(h.db.table('card_subscriptions')[0].status).toBe('failed')
    expect(h.emails).toContain('Автопродление остановлено')
  })

  it('зависшее списание не повторяется: подписка останавливается и основатель зовётся проверить', async () => {
    h.db.table('card_payments').push({ id: 'stale1', user_id: 'u1', subscription_id: 'sub1', kind: 'renewal', status: 'pending', amount: 5990, created_at: hours(-5) })
    const s = await runCardRenewals(NOW)
    expect(s.stale).toBe(1)
    expect(h.db.table('card_payments').find(r => r.id === 'stale1')?.status).toBe('expired')
    expect(h.db.table('card_subscriptions')[0].status).toBe('failed')
    expect(h.charge).not.toHaveBeenCalled()
    expect(h.alerts).toHaveLength(1)
  })

  it('отменённая подписка не списывается', async () => {
    h.db.table('card_subscriptions')[0].status = 'cancelled'
    await runCardRenewals(NOW)
    expect(h.charge).not.toHaveBeenCalled()
  })

  it('захват подписки отмечает время попытки', async () => {
    await runCardRenewals(NOW)
    expect(h.db.table('card_subscriptions')[0].last_charge_at).toBe(NOW.toISOString())
  })

  it('два одновременных запуска по одной подписке: списание ровно одно', async () => {
    copyRowsOnRead(h.db)
    const [a, b] = await Promise.all([runCardRenewals(NOW), runCardRenewals(NOW)])
    expect(h.charge).toHaveBeenCalledTimes(1)
    expect(a.charged + b.charged).toBe(1)
    expect(h.db.table('card_payments')).toHaveLength(1)
  })

  it('два одновременных запуска, у подписки ещё нет отметки времени: списание ровно одно', async () => {
    h.db.table('card_subscriptions')[0].last_charge_at = null
    copyRowsOnRead(h.db)
    const [a, b] = await Promise.all([runCardRenewals(NOW), runCardRenewals(NOW)])
    expect(h.charge).toHaveBeenCalledTimes(1)
    expect(a.charged + b.charged).toBe(1)
    expect(h.db.table('card_payments')).toHaveLength(1)
  })

  it('ошибка захвата (например, нет колонки): не списываем и строку не создаём', async () => {
    failClaims(h.db)
    const s = await runCardRenewals(NOW)
    expect(h.charge).not.toHaveBeenCalled()
    expect(h.db.table('card_payments')).toHaveLength(0)
    expect(s.charged).toBe(0)
    expect(s.failed).toBe(1)
  })

  it('подписку отменили между чтением и захватом: не списываем', async () => {
    copyRowsOnRead(h.db)
    onFirstFrom(h.db, 'profiles', () => { h.db.table('card_subscriptions')[0].status = 'cancelled' })
    await runCardRenewals(NOW)
    expect(h.charge).not.toHaveBeenCalled()
    expect(h.db.table('card_payments')).toHaveLength(0)
  })

  it('попытка была меньше 20 часов назад: повторно не списываем, даже если прошлая отклонена', async () => {
    h.charge.mockResolvedValue({ ok: false, code: '10000', description: 'temp' })
    await runCardRenewals(NOW)
    h.charge.mockReset().mockResolvedValue({ ok: true, paymentId: 'p-2' })
    const s = await runCardRenewals(new Date(NOW.getTime() + 2 * 3600_000))
    expect(h.charge).not.toHaveBeenCalled()
    expect(s.charged).toBe(0)
  })
})
