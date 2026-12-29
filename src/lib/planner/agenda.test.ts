// Данные планировщика: загрузка двух списков и слияние с тем, что уже на экране.
import { describe, it, expect, vi } from 'vitest'
import { EMPTY_AGENDA, fetchAgenda, mergeAgenda, type Agenda, type Booking, type Draft, type ScheduleData } from './agenda'
import { UnauthorizedError } from './autoRefresh'

const NOW = Date.parse('2026-12-29T10:00:00Z')

const draft = (id: string): Draft => ({
  id, service_name: 'Маникюр', master_name: 'Лариса', starts_at: '2026-12-30T10:00:00+00:00', duration_minutes: 60,
  customer_name: 'Алия', customer_phone: '+77010000000', notes: null, status: 'pending_approval', error_message: null,
  conversation_id: 'c1', channel: 'whatsapp',
})
const booking = (id: string, startsAt: string, status = 'confirmed'): Booking => ({
  id, master_name: 'Лариса', service_name: 'Маникюр', client_name: null, client_phone: null, starts_at: startsAt,
  duration_minutes: 60, status, conversation_id: null, source: 'manual', amount: null,
})
const schedule = (over: Partial<ScheduleData> = {}): ScheduleData => ({
  bookings: [booking('b1', '2026-12-30T08:00:00+00:00')],
  services: ['Маникюр'], masters: ['Лариса'], masterCategories: [{ name: 'Маникюр', masters: ['Лариса'] }],
  serviceMinutes: { маникюр: 90 }, crmLinked: true, servicePrices: { маникюр: 5000 }, nextStep: { key: 'agent', count: 3 },
  ...over,
})
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v))
const loaded = (): Agenda => mergeAgenda(EMPTY_AGENDA, { drafts: [draft('d1')], schedule: schedule() }, { background: false, nowMs: NOW })

describe('mergeAgenda', () => {
  it('те же данные: тот же объект, перерисовки не будет', () => {
    const prev = loaded()
    expect(mergeAgenda(prev, copy({ drafts: [draft('d1')], schedule: schedule() }), { background: true, nowMs: NOW + 10_000 })).toBe(prev)
  })

  it('новая заявка: меняется только список заявок', () => {
    const prev = loaded()
    const next = mergeAgenda(prev, copy({ drafts: [draft('d2'), draft('d1')], schedule: schedule() }), { background: true, nowMs: NOW })
    expect(next.drafts.map(d => d.id)).toEqual(['d2', 'd1'])
    expect(next.bookings).toBe(prev.bookings)
    expect(next.masters).toBe(prev.masters)
  })

  it('не пришёл один из двух ответов: его данные прежние', () => {
    const prev = loaded()
    expect(mergeAgenda(prev, { drafts: null, schedule: schedule({ bookings: [] }) }, { background: true, nowMs: NOW }).drafts).toBe(prev.drafts)
    expect(mergeAgenda(prev, { drafts: [], schedule: null }, { background: true, nowMs: NOW }).bookings).toBe(prev.bookings)
  })

  it('загрузка закончена только когда пришло расписание', () => {
    const only = mergeAgenda(EMPTY_AGENDA, { drafts: [draft('d1')], schedule: null }, { background: true, nowMs: NOW })
    expect(only.loaded).toBe(false)
    expect(loaded().loaded).toBe(true)
  })

  it('«сейчас» сверки двигается, только когда началась ещё одна запись', () => {
    const list = [booking('b1', '2026-12-29T09:00:00+00:00'), booking('b2', '2026-12-29T10:30:00+00:00')]
    const prev = mergeAgenda(EMPTY_AGENDA, { drafts: [], schedule: schedule({ bookings: list }) }, { background: true, nowMs: NOW })
    expect(prev.nowMs).toBe(NOW)
    const same = mergeAgenda(prev, copy({ drafts: [], schedule: schedule({ bookings: list }) }), { background: true, nowMs: NOW + 60_000 })
    expect(same).toBe(prev)
    const later = mergeAgenda(prev, copy({ drafts: [], schedule: schedule({ bookings: list }) }), { background: true, nowMs: NOW + 31 * 60_000 })
    expect(later.nowMs).toBe(NOW + 31 * 60_000)
    expect(later.bookings).toBe(prev.bookings)
  })

  // Сервер отвечает 200 с пустыми списками, когда не смог прочитать сам салон (loadAgentSalonInfo не бросает).
  it('фоном пустой салон не подменяет списки формы и сверку, после действия и при открытии подменяет', () => {
    const prev = loaded()
    const blank = schedule({ services: [], masters: [], masterCategories: [], serviceMinutes: {}, crmLinked: false, servicePrices: {} })
    expect(mergeAgenda(prev, { drafts: prev.drafts, schedule: blank }, { background: true, nowMs: NOW })).toBe(prev)
    const forced = mergeAgenda(prev, { drafts: prev.drafts, schedule: blank }, { background: false, nowMs: NOW })
    expect(forced.services).toEqual([])
    expect(forced.crmLinked).toBe(false)
  })
})

describe('fetchAgenda', () => {
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
  function server(drafts: () => Response | Promise<Response>, bookings: () => Response | Promise<Response>) {
    const f = vi.fn(async (url: string, init?: RequestInit) => { void init; return url.includes('booking-drafts') ? drafts() : bookings() })
    vi.stubGlobal('fetch', f)
    return f
  }
  const run = () => fetchAgenda(new AbortController().signal)

  it('оба списка, мимо кэша браузера', async () => {
    const f = server(() => json(200, { drafts: [draft('d1')] }), () => json(200, schedule()))
    const data = await run()
    expect(data.drafts).toHaveLength(1)
    expect(data.schedule?.masters).toEqual(['Лариса'])
    expect(f.mock.calls.every(c => c[1]?.cache === 'no-store' && c[1]?.signal)).toBe(true)
  })

  it('старый ответ без необязательных полей не роняет экран', async () => {
    server(() => json(200, { drafts: [] }), () => json(200, { bookings: [] }))
    expect((await run()).schedule).toEqual({
      bookings: [], services: [], masters: [], masterCategories: [], serviceMinutes: {}, crmLinked: false, servicePrices: {}, nextStep: null,
    })
  })

  it('одна половина с ошибкой: вторая доходит', async () => {
    server(() => json(502, { error: 'x' }), () => json(200, schedule()))
    const data = await run()
    expect(data.drafts).toBeNull()
    expect(data.schedule?.bookings).toHaveLength(1)
  })

  it.each([429, 500, 503])('%i на обоих: ошибка, а не пустой экран', async (status) => {
    server(() => json(status, {}), () => json(status, {}))
    await expect(run()).rejects.toThrow()
    await expect(run()).rejects.not.toBeInstanceOf(UnauthorizedError)
  })

  it('обрыв и страница вместо JSON: ошибка', async () => {
    server(() => { throw new TypeError('Failed to fetch') }, () => new Response('<html>', { status: 200 }))
    await expect(run()).rejects.toThrow()
  })

  it('401 хотя бы от одного: вход истёк', async () => {
    server(() => json(200, { drafts: [] }), () => json(401, { error: 'Unauthorized' }))
    await expect(run()).rejects.toBeInstanceOf(UnauthorizedError)
  })
})
