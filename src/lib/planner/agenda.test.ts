// Данные планировщика: загрузка двух списков и слияние с тем, что уже на экране.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { agendaSource, EMPTY_AGENDA, fetchAgenda, mergeAgenda, type Agenda, type Booking, type Draft, type ScheduleData } from './agenda'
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
  soundAvailable: false,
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

  it('звук открыт: сбой проверки доступа до перезагрузки его не прячет', () => {
    const prev = mergeAgenda(EMPTY_AGENDA, { drafts: [], schedule: schedule({ soundAvailable: true }) }, { background: true, nowMs: NOW })
    expect(prev.soundAvailable).toBe(true)
    expect(mergeAgenda(prev, { drafts: [], schedule: schedule({ soundAvailable: false }) }, { background: false, nowMs: NOW }).soundAvailable).toBe(true)
  })

  it('в браузере вошли в другой салон: его доступ решает его ответ, а не прежний салон', () => {
    const full = (salonId: string, soundAvailable: boolean) => ({ drafts: [], schedule: schedule({ soundAvailable }), salonId })
    const merge = (prev: Agenda, data: Parameters<typeof mergeAgenda>[1]) => mergeAgenda(prev, data, { background: true, nowMs: NOW })
    const first = merge(EMPTY_AGENDA, full('s1', true))
    expect(merge(first, full('s1', false)).soundAvailable).toBe(true)
    expect(merge(first, full('s2', false)).soundAvailable).toBe(false)
    // Первым от другого салона приходит лёгкий ответ, о доступе в нём ничего нет.
    const live = merge(first, { drafts: [], schedule: { bookings: [] }, salonId: 's2' })
    expect(merge(live, full('s2', false)).soundAvailable).toBe(false)
    expect(merge(live, full('s2', true)).soundAvailable).toBe(true)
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

describe('mergeAgenda: лёгкий ответ опроса', () => {
  it('меняет записи, справочники, цены и подсказку не трогает', () => {
    const prev = loaded()
    const next = mergeAgenda(prev, { drafts: [], schedule: { bookings: [] } }, { background: true, nowMs: NOW })
    expect(next).toEqual({ ...prev, drafts: [], bookings: [] })
    expect(next.services).toBe(prev.services)
  })

  it('«без изменений»: тот же объект, но «сейчас» сверки идёт', () => {
    const prev = mergeAgenda(EMPTY_AGENDA, { drafts: [], schedule: schedule({ bookings: [booking('b1', '2026-12-29T10:30:00+00:00')] }) }, { background: true, nowMs: NOW })
    const unchanged = { drafts: null, schedule: null }
    expect(mergeAgenda(prev, unchanged, { background: true, nowMs: NOW + 60_000 })).toBe(prev)
    expect(mergeAgenda(prev, unchanged, { background: true, nowMs: NOW + 31 * 60_000 }).nowMs).toBe(NOW + 31 * 60_000)
  })
})

describe('agendaSource: когда полный ответ, когда лёгкий', () => {
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })
  const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

  function setup() {
    vi.useFakeTimers({ now: NOW })
    const srv = { tag: 't1', status: 200, fullStatus: 200, live: null as unknown }
    const urls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      urls.push(url)
      if (url.includes('view=live')) {
        if (srv.live) return json(srv.status, srv.live)
        return json(srv.status, url.endsWith(`seen=${srv.tag}`) ? { unchanged: true } : { bookings: [], drafts: [draft('d1')], tag: srv.tag })
      }
      return url.includes('booking-drafts') ? json(srv.status, { drafts: [] }) : json(srv.fullStatus, schedule())
    }))
    const source = agendaSource()
    // Один опрос: что ушло на сервер и что пришло.
    async function poll(background = true, apply = true, hidden = false) {
      urls.length = 0
      const data = await source.load(new AbortController().signal, { background, hidden })
      if (apply) source.applied(data)
      return { urls: [...urls], data }
    }
    return { srv, poll }
  }
  const FULL = ['/api/planner/booking-drafts', '/api/planner/bookings']
  const LIVE = '/api/planner/bookings?view=live'

  it('открытие: полный; дальше один лёгкий запрос, потом с отпечатком последнего ответа', async () => {
    const { poll } = setup()
    expect((await poll()).urls).toEqual(FULL)
    expect((await poll()).urls).toEqual([LIVE])
    const third = await poll()
    expect(third.urls).toEqual([`${LIVE}&seen=t1`])
    expect(third.data).toEqual({ drafts: null, schedule: null, tag: 't1' })
    expect((await poll()).urls).toEqual([`${LIVE}&seen=t1`])
  })

  it('после действия человека полный, старый отпечаток забыт', async () => {
    const { poll } = setup()
    await poll(); await poll()
    expect((await poll(false)).urls).toEqual(FULL)
    // Иначе список, вернувшийся к прежнему виду, пришёл бы как «без изменений», а на экране другой.
    expect((await poll()).urls).toEqual([LIVE])
  })

  it('ответ, не попавший на экран, отпечатка не оставляет', async () => {
    const { poll } = setup()
    await poll()
    await poll(true, false)
    expect((await poll()).urls).toEqual([LIVE])
  })

  it('раз в пять минут полный', async () => {
    const { poll } = setup()
    await poll()
    vi.setSystemTime(NOW + 299_000)
    expect((await poll()).urls).toEqual([LIVE])
    vi.setSystemTime(NOW + 300_000)
    expect((await poll()).urls).toEqual(FULL)
    expect((await poll()).urls).toEqual([LIVE])
  })

  it('в скрытой вкладке только лёгкий, даже когда пора за полным; полный при возврате', async () => {
    const { poll } = setup()
    await poll()
    vi.setSystemTime(NOW + 3600_000)
    expect((await poll(true, true, true)).urls).toEqual([LIVE])
    expect((await poll()).urls).toEqual(FULL)
  })

  it('время ответа и салон доходят из полного, лёгкого и короткого ответа', async () => {
    const meta = { at: '2026-12-29T10:00:00.000Z', salonId: 's1' }
    const { srv, poll } = setup()
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
      url.includes('booking-drafts') ? { drafts: [] } : url.includes('view=live') ? srv.live : { ...schedule(), ...meta },
    ))))
    expect((await poll()).data).toMatchObject(meta)
    srv.live = { bookings: [], drafts: [], tag: 't1', ...meta }
    expect((await poll()).data).toMatchObject(meta)
    srv.live = { unchanged: true, ...meta }
    expect((await poll()).data).toMatchObject({ drafts: null, schedule: null, ...meta })
  })

  it('пока расписание не пришло ни разу, каждый запрос полный', async () => {
    const { srv, poll } = setup()
    srv.fullStatus = 502
    await poll()
    expect((await poll()).urls).toEqual(FULL)
    srv.fullStatus = 200
    await poll()
    expect((await poll()).urls).toEqual([LIVE])
  })

  it('плановый полный не удался: новые заявки идут лёгкими ответами, полный повторяется через минуту', async () => {
    const { srv, poll } = setup()
    await poll()
    vi.setSystemTime(NOW + 300_000)
    srv.fullStatus = 502
    expect((await poll()).urls).toEqual(FULL)
    expect((await poll()).urls).toEqual([LIVE])
    vi.setSystemTime(NOW + 360_000)
    expect((await poll()).urls).toEqual(FULL)
  })

  it('лёгкий ответ с одной половиной: вторая на экране остаётся, отпечатка нет', async () => {
    const { srv, poll } = setup()
    await poll()
    srv.live = { bookings: null, drafts: [draft('d9')] }
    expect((await poll()).data).toEqual({ drafts: [draft('d9')], schedule: null, tag: null })
    expect((await poll()).urls).toEqual([LIVE])
  })

  it('лёгкий ответ: 401 это истёкший вход, 5xx и пустое тело это сбой', async () => {
    const { srv, poll } = setup()
    await poll()
    srv.status = 401
    await expect(poll()).rejects.toBeInstanceOf(UnauthorizedError)
    srv.status = 503
    await expect(poll()).rejects.toThrow('planner refresh failed')
    srv.status = 200
    srv.live = {}
    await expect(poll()).rejects.toThrow('planner refresh failed')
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
      soundAvailable: false,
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
