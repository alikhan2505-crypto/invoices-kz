import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { makeSecDb, type SecDb } from '@/lib/kaspiShop/secDb.testkit'
import { __resetPrefsColumnCacheForTests } from '@/lib/notificationPrefsServer'
import { parseDbTimestamp } from '@/lib/plan'
import { COUNTER_TABLE } from '@/lib/toolQuota'
import type { PlanExpiryMail, SendOutcome } from './email'
import { runPlanExpiry, type PlanExpiryDeps } from './run'

const owner = (id: string, extra: object = {}) => ({
  id, email: `${id}@profile.kz`, plan: 'basic', plan_expires_at: '2027-01-14T07:56:00', bonus_expires_at: null,
  trial_expires_at: null, is_admin: false, deleted_at: null, email_optout: false, ...extra,
})
const DAY3 = '2027-01-11T05:00:00Z', DAY2 = '2027-01-12T05:00:00Z', DAY1 = '2027-01-13T05:00:00Z', DAY0 = '2027-01-14T05:00:00Z'

let db: SecDb
let clock: string
const sendMail = vi.fn<(m: PlanExpiryMail) => Promise<SendOutcome>>()
let extra: Partial<PlanExpiryDeps>

// gte/lt в secDb.testkit ничего не отбирают. Здесь отбирают по-настоящему: иначе
// неверная граница выборки в run.ts осталась бы незамеченной.
const withDateFilters = (client: SecDb['client']) => ({
  from(table: string) {
    const b = client.from(table)
    const keep = (ok: (value: number, bound: number) => boolean) => (col: string, bound: string) =>
      b.in(col, db.tables[table].map(r => r[col]).filter(v => {
        const t = parseDbTimestamp(v)
        return !!t && ok(t.getTime(), new Date(bound).getTime())
      }))
    b.gte = keep((v, bound) => v >= bound)
    b.lt = keep((v, bound) => v < bound)
    return b
  },
})

const run = (at?: string) => {
  if (at) clock = at
  return runPlanExpiry({
    supabase: withDateFilters(db.client) as unknown as SupabaseClient,
    resolveIdentity: async id => ({ confirmed: true, email: `${id}@example.com` }),
    isSuppressed: async () => false,
    renewedByCard: async () => new Set(),
    sendMail,
    now: () => new Date(clock).getTime(),
    ...extra,
  })
}
const mails = () => sendMail.mock.calls.map(c => `${c[0].to}: ${c[0].subject}`)
const bells = () => (db.tables.app_notifications ?? []).map(n => n.title)
const setup = (...rows: object[]) => { db = makeSecDb({ profiles: rows as Record<string, unknown>[] }) }

beforeEach(() => {
  __resetPrefsColumnCacheForTests()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  sendMail.mockReset()
  sendMail.mockResolvedValue('sent')
  extra = {}
  setup(owner('u1'))
})
afterEach(() => { vi.restoreAllMocks() })

describe('runPlanExpiry: когда и сколько раз', () => {
  it('за 3 дня одно письмо и один колокольчик, в день окончания ещё по одному, потом тишина', async () => {
    for (const at of ['2027-01-10T05:00:00Z', DAY3, DAY2, DAY1, DAY0, DAY0, '2027-01-15T05:00:00Z']) await run(at)
    expect(mails()).toEqual(['u1@example.com: Базовый тариф заканчивается 14 января', 'u1@example.com: Базовый тариф заканчивается сегодня'])
    expect(bells()).toEqual(['Базовый тариф заканчивается 14 января', 'Базовый тариф заканчивается сегодня, 14 января'])
    expect(db.tables.app_notifications[0]).toMatchObject({ user_id: 'u1', link: '/upgrade' })
  })
  it('крон пропустил два дня: письмо за 1 день, дата верная', async () => {
    await run(DAY1)
    expect(mails()).toEqual(['u1@example.com: Базовый тариф заканчивается 14 января'])
  })
  it('два одновременных прогона: одно письмо и один колокольчик', async () => {
    await Promise.all([run(DAY3), run(DAY3), run(DAY3)])
    expect(mails()).toHaveLength(1)
    expect(bells()).toHaveLength(1)
  })
  it('продлил, подошла новая дата: напоминание снова', async () => {
    await run(DAY3)
    db.tables.profiles[0].plan_expires_at = '2027-02-13T07:56:00'
    await run(DAY1)
    expect(mails()).toHaveLength(1)
    await run('2027-02-10T05:00:00Z')
    expect(mails()[1]).toBe('u1@example.com: Базовый тариф заканчивается 13 февраля')
  })
  it('продлил, пока шёл прогон: не пишем', async () => {
    extra.renewedByCard = async () => { db.tables.profiles[0].plan_expires_at = '2027-02-13T07:56:00'; return new Set() }
    expect(await run(DAY3)).toMatchObject({ skippedRenewed: 1, emails: 0, bells: 0 })
    expect(sendMail).not.toHaveBeenCalled()
  })
})

// Крон Vercel Hobby срабатывает в любую минуту часа 05:00-05:59 UTC (10:00-10:59 Алматы).
describe('runPlanExpiry: два напоминания при любом времени окончания', () => {
  const EVE = 'Базовый тариф заканчивается завтра, 14 января', TODAY = 'Базовый тариф заканчивается сегодня'
  for (const minute of ['00', '59']) for (const [almaty, endsUtc, day, last] of [
    ['00:30', '2027-01-13T19:30:00', '13', EVE],
    ['08:30', '2027-01-14T03:30:00', '13', EVE],
    ['10:30', '2027-01-14T05:30:00', '13', EVE],
    ['11:00', '2027-01-14T06:00:00', '14', TODAY],
    ['23:30', '2027-01-14T18:30:00', '14', TODAY],
  ]) {
    it(`кончается 14 января в ${almaty}, крон в 05:${minute} UTC`, async () => {
      setup(owner('u1', { plan_expires_at: endsUtc }))
      const log: string[] = []
      for (const d of ['09', '10', '11', '12', '13', '14', '15']) {
        sendMail.mockClear()
        await run(`2027-01-${d}T05:${minute}:00Z`)
        log.push(...sendMail.mock.calls.map(c => `${d}: ${c[0].subject}`))
      }
      expect(log).toEqual(['11: Базовый тариф заканчивается 14 января', `${day}: ${last}`])
      expect(bells()).toHaveLength(2)
    })
  }
  it('первый прогон только накануне раннего окончания: одно письмо, про завтра', async () => {
    setup(owner('u1', { plan_expires_at: '2027-01-14T03:30:00' }))
    await run(DAY1)
    await run(DAY1)
    expect(mails()).toEqual([`u1@example.com: ${EVE}`])
  })
  it('после письма накануне ручной запуск в день окончания второго не даёт', async () => {
    setup(owner('u1', { plan_expires_at: '2027-01-14T03:30:00' }))
    await run(DAY1)
    await run('2027-01-13T19:10:00Z')
    expect(mails()).toHaveLength(1)
    expect(bells()).toHaveLength(1)
  })
})

describe('runPlanExpiry: письмо владельцу Про', () => {
  const PRO_KEEPS = 'Счета останутся в кабинете, даже если вы не продлите. КП, АВР и накладные тоже сохранятся, открыть их можно будет после продления.'
  const BASIC_KEEPS = 'Счета и документы останутся в кабинете, даже если вы не продлите.'
  it('уходит вместе с Базовым, у каждого свой абзац о документах', async () => {
    setup(owner('pro', { plan: 'pro' }), owner('basic'))
    expect(await run(DAY3)).toMatchObject({ emails: 2, emailSkipped: 0, bells: 2, failed: 0 })
    expect(mails()).toEqual(['pro@example.com: Тариф Про заканчивается 14 января', 'basic@example.com: Базовый тариф заканчивается 14 января'])
    const [pro, basic] = sendMail.mock.calls.map(c => c[0].html)
    expect(pro).toContain(PRO_KEEPS)
    expect(pro).not.toContain(BASIC_KEEPS)
    expect(basic).toContain(BASIC_KEEPS)
    expect(basic).not.toContain(PRO_KEEPS)
  })
  for (const [name, endsUtc, at, last] of [
    ['в день окончания', '2027-01-14T07:56:00', DAY0, 'Тариф Про заканчивается сегодня'],
    ['накануне', '2027-01-14T03:30:00', DAY1, 'Тариф Про заканчивается завтра, 14 января'],
  ]) {
    it(`за 3 дня и ${name}: два письма, в обоих абзац для Про`, async () => {
      setup(owner('pro', { plan: 'pro', plan_expires_at: endsUtc }))
      await run(DAY3)
      await run(at)
      expect(mails()).toEqual(['pro@example.com: Тариф Про заканчивается 14 января', `pro@example.com: ${last}`])
      for (const [mail] of sendMail.mock.calls) expect(mail.html).toContain(PRO_KEEPS)
    })
  }
})

describe('runPlanExpiry: кому не пишем', () => {
  it('админ, удалённый, бессрочный, бесплатный', async () => {
    setup(owner('admin', { is_admin: true }), owner('gone', { deleted_at: '2027-01-01T00:00:00Z' }), owner('forever', { plan_expires_at: null }), owner('free', { plan: 'free' }))
    expect(await run(DAY3)).toMatchObject({ due: 0, emails: 0, bells: 0 })
  })
  it('автооплата картой: ни письма, ни колокольчика', async () => {
    extra.renewedByCard = async () => new Set(['u1'])
    expect(await run(DAY3)).toMatchObject({ skippedRenewed: 1, emails: 0, bells: 0 })
  })
  it('про автооплату узнать не удалось: не пишем никому', async () => {
    extra.renewedByCard = async () => { throw new Error('x') }
    expect(await run(DAY3)).toMatchObject({ ok: false, reason: 'card_subscriptions_failed' })
    expect(sendMail).not.toHaveBeenCalled()
  })
  it('.invalid, неподтверждённый и подавленный адрес: только колокольчик, адрес из профиля не берём', async () => {
    setup(owner('inv'), owner('unconf'), owner('supp'), owner('none'))
    extra.resolveIdentity = async id => ({ confirmed: id !== 'unconf', email: id === 'none' ? null : id === 'inv' ? 'wa7@wa.invalid' : `${id}@example.com` })
    extra.isSuppressed = async e => e.startsWith('supp')
    expect(await run(DAY3)).toMatchObject({ emails: 0, emailSkipped: 4, bells: 4 })
    expect(sendMail).not.toHaveBeenCalled()
  })
  it('письмо выключено в настройках: остаётся колокольчик; отписка от советов не мешает', async () => {
    setup(owner('off', { notification_prefs: { plan_expiring: { email: false } } }), owner('optout', { email_optout: true }))
    await run(DAY3)
    expect(mails()).toEqual(['optout@example.com: Базовый тариф заканчивается 14 января'])
    expect(bells()).toHaveLength(2)
  })
})

describe('runPlanExpiry: сбои', () => {
  it('сбой одного человека остальных не останавливает', async () => {
    setup(owner('u1'), owner('u2'), owner('u3'))
    extra.resolveIdentity = async id => { if (id === 'u1') throw new Error('auth'); return { confirmed: true, email: `${id}@example.com` } }
    sendMail.mockRejectedValueOnce(new Error('boom'))
    expect(await run(DAY3)).toMatchObject({ failed: 2, emails: 1 })
    expect(mails()).toHaveLength(2)
  })
  it('Resend точно отказал: завтра пробуем снова', async () => {
    sendMail.mockResolvedValueOnce('rejected')
    await run(DAY3)
    await run(DAY2)
    await run(DAY1)
    expect(sendMail).toHaveBeenCalledTimes(2)
    expect(bells()).toHaveLength(1)
  })
  it('неясно, ушло ли: второй раз то же письмо не шлём', async () => {
    sendMail.mockResolvedValueOnce('unknown')
    await run(DAY3)
    await run(DAY2)
    expect(sendMail).toHaveBeenCalledTimes(1)
  })
  it('отметку поставить нельзя: не шлём', async () => {
    db.fail.add(COUNTER_TABLE)
    expect(await run(DAY3)).toMatchObject({ emails: 0, bells: 0, failed: 2 })
    expect(sendMail).not.toHaveBeenCalled()
  })
  it('колокольчик не записался: письмо всё равно уходит, завтра колокольчик снова', async () => {
    db.fail.add('app_notifications')
    expect(await run(DAY3)).toMatchObject({ emails: 1, bells: 0, failed: 1 })
    db.fail.clear()
    expect(await run(DAY2)).toMatchObject({ emails: 0, bells: 1 })
  })
  it('профили не читаются: ok false', async () => {
    db.fail.add('profiles')
    expect(await run(DAY3)).toMatchObject({ ok: false, reason: 'read_failed' })
  })
})

it('Про с бонусом дальше: в письме сказано, что останется Базовый', async () => {
  setup(owner('u1', { plan: 'pro', bonus_expires_at: '2027-01-20T07:00:00' }))
  await run(DAY3)
  expect(sendMail.mock.calls[0][0].html).toContain('до 20 января у вас будет Базовый за счёт бонусных дней')
})
