// Что считать новой заявкой или записью для звука (просьба основателя 29.12).
import { describe, it, expect } from 'vitest'
import { trackArrivals } from './newArrivals'
import type { AgendaResponse, Booking, Draft } from './agenda'

const T0 = Date.parse('2026-12-29T10:00:00Z')
const MIN = 60_000
const DAY = 24 * 60 * MIN
const iso = (ms: number) => new Date(ms).toISOString()

const draft = (id: string, createdAt: number, over: Partial<Draft> = {}): Draft => ({
  id, service_name: 'Маникюр', master_name: 'Лариса', starts_at: iso(T0 + DAY), duration_minutes: 60, customer_name: 'Алия',
  customer_phone: null, notes: null, status: 'pending_approval', error_message: null, conversation_id: `conv-${id}`, channel: 'whatsapp',
  created_at: iso(createdAt), ...over,
})
const booking = (id: string, createdAt: number, over: Partial<Booking> = {}): Booking => ({
  id, master_name: 'Лариса', service_name: 'Маникюр', client_name: 'Жанна', client_phone: null, starts_at: iso(T0 + 2 * DAY),
  duration_minutes: 60, status: 'confirmed', conversation_id: null, source: 'manual', amount: null, created_at: iso(createdAt), ...over,
})
// Ответ сервера в минуту m; null: половина не прочиталась.
const reply = (m: number, drafts: Draft[] | null, bookings: Booking[] | null, salonId = 's1'): AgendaResponse => ({
  drafts, schedule: bookings && { bookings }, at: iso(T0 + m * MIN), salonId,
})
const oldDraft = draft('d1', T0 - DAY)
const oldBooking = booking('b1', T0 - DAY)
// Экран открыт, первый ответ уже показан.
function opened(drafts: Draft[] | null = [oldDraft], bookings: Booking[] | null = [oldBooking]) {
  const arrivals = trackArrivals()
  expect(arrivals.hasNew(reply(0, drafts, bookings))).toBe(false)
  return arrivals
}

describe('звучит', () => {
  it('новая заявка, и только один раз', () => {
    const a = opened()
    const next = [draft('d2', T0 + 4 * MIN), oldDraft]
    expect(a.hasNew(reply(5, next, [oldBooking]))).toBe(true)
    expect(a.hasNew(reply(6, next, [oldBooking]))).toBe(false)
  })

  it('новая запись с другого устройства, даже если она на сегодня или на прошедшее время', () => {
    const a = opened()
    expect(a.hasNew(reply(5, [oldDraft], [oldBooking, booking('b2', T0 + 4 * MIN, { starts_at: iso(T0 - 60 * MIN) })]))).toBe(true)
  })

  it('экран открыли пустым, пришла первая заявка', () => {
    const a = opened([], [])
    expect(a.hasNew(reply(5, [draft('d2', T0 + 4 * MIN)], []))).toBe(true)
  })

  it('заявка пришла за ночь, пока телефон спал', () => {
    const a = opened()
    expect(a.hasNew(reply(600, [draft('d2', T0 + 30 * MIN), oldDraft], [oldBooking]))).toBe(true)
  })

  it('записана за миг до прошлого ответа, но в него не попала', () => {
    const a = opened()
    expect(a.hasNew(reply(1, [draft('d2', T0 - 500), oldDraft], [oldBooking]))).toBe(true)
  })

  it('заявку создали и подтвердили между двумя опросами: видна только запись', () => {
    const a = opened()
    expect(a.hasNew(reply(5, [oldDraft], [oldBooking, booking('b2', T0 + 4 * MIN, { source: 'ai_draft', conversation_id: 'conv-x' })]))).toBe(true)
  })

  // 31.12: подтвердить не вышло, клиент поменял заявку, и она снова ждёт ответа. Номер и время создания прежние.
  it('заявка с ошибкой снова ждёт ответа: каждый раз, но не на каждый опрос', () => {
    const failed = { ...oldDraft, status: 'error' }
    const a = opened([failed])
    expect(a.hasNew(reply(5, [oldDraft], [oldBooking]))).toBe(true)
    expect(a.hasNew(reply(6, [oldDraft], [oldBooking]))).toBe(false)
    expect(a.hasNew(reply(7, [failed], [oldBooking]))).toBe(false)
    expect(a.hasNew(reply(8, [oldDraft], [oldBooking]))).toBe(true)
  })

  it('чужая заявка в ответе сразу после своего действия', () => {
    const a = opened()
    a.ownBooking({ id: 'b2', service_name: 'Маникюр', starts_at: iso(T0 + 2 * DAY) })
    expect(a.hasNew(reply(5, [draft('d2', T0 + 4 * MIN), oldDraft], [oldBooking, booking('b2', T0 + 4 * MIN)]))).toBe(true)
  })
})

// Сбой 31.12 на iPhone: Safari выгрузил вкладку, после перезагрузки свежая заявка была уже в первом списке.
describe('первый список после открытия или перезагрузки', () => {
  const first = (...drafts: Draft[]) => trackArrivals().hasNew(reply(0, drafts, [oldBooking]))

  it('заявка ждёт ответа и создана за последние 5 минут: звучит, и только один раз', () => {
    const a = trackArrivals()
    const list = [draft('d2', T0 - 23_000), oldDraft]
    expect(a.hasNew(reply(0, list, [oldBooking]))).toBe(true)
    expect(a.hasNew(reply(1, list, [oldBooking]))).toBe(false)
    expect(first(draft('d2', T0 - 5 * MIN + 1))).toBe(true)
  })

  it('старше 5 минут или уже не ждёт ответа: молчит', () => {
    expect(first(draft('d2', T0 - 5 * MIN))).toBe(false)
    expect(first(draft('d2', T0 - MIN, { status: 'error' }))).toBe(false)
  })

  it('свежая запись, а не заявка: молчит', () => {
    expect(trackArrivals().hasNew(reply(0, [], [booking('b2', T0 - MIN)]))).toBe(false)
  })
})

describe('не звучит', () => {
  it('своя запись: по номеру из ответа сервера', () => {
    const a = opened()
    a.ownBooking({ id: 'b2', service_name: 'Маникюр', starts_at: iso(T0 + 2 * DAY) })
    expect(a.hasNew(reply(5, [oldDraft], [oldBooking, booking('b2', T0 + 4 * MIN)]))).toBe(false)
  })

  it('своя запись, ответ о которой потерялся по дороге: по услуге и времени, но следующая такая же уже новая', () => {
    const a = opened()
    a.ownBooking({ service_name: 'Маникюр', starts_at: '2026-12-31T15:00:00+05:00' })
    const mine = booking('b2', T0 + 4 * MIN, { starts_at: '2026-12-31T10:00:00+00:00' })
    expect(a.hasNew(reply(5, [oldDraft], [oldBooking, mine]))).toBe(false)
    expect(a.hasNew(reply(6, [oldDraft], [oldBooking, mine, { ...mine, id: 'b3', created_at: iso(T0 + 5.5 * MIN) }]))).toBe(true)
  })

  it('виденная заявка стала записью', () => {
    const a = opened()
    const confirmed = booking('b2', T0 + 4 * MIN, { source: 'ai_draft', conversation_id: 'conv-d1', starts_at: oldDraft.starts_at })
    expect(a.hasNew(reply(5, [], [oldBooking, confirmed]))).toBe(false)
  })

  it('новая заявка прозвучала, её подтвердили: второй раз не звучит', () => {
    const a = opened()
    const d2 = draft('d2', T0 + 4 * MIN)
    expect(a.hasNew(reply(5, [d2, oldDraft], [oldBooking]))).toBe(true)
    expect(a.hasNew(reply(6, [oldDraft], [oldBooking, booking('b2', T0 + 5.5 * MIN, { source: 'ai_draft', conversation_id: 'conv-d2', starts_at: d2.starts_at })]))).toBe(false)
  })

  it('перенос, отмена, визит и ошибка подтверждения', () => {
    const a = opened()
    expect(a.hasNew(reply(5, [{ ...oldDraft, status: 'error' }], [{ ...oldBooking, starts_at: iso(T0 + 3 * DAY) }]))).toBe(false)
    expect(a.hasNew(reply(6, [], [{ ...oldBooking, status: 'cancelled' }]))).toBe(false)
    expect(a.hasNew(reply(7, [oldDraft], [{ ...oldBooking, status: 'completed' }]))).toBe(false)
  })

  it('запись отменили раньше, чем экран её увидел', () => {
    const a = opened()
    expect(a.hasNew(reply(5, [oldDraft], [oldBooking, booking('b2', T0 + 4 * MIN, { status: 'cancelled' })]))).toBe(false)
  })

  it('старая запись вошла в окно выборки или её перенесли в него', () => {
    const a = opened()
    expect(a.hasNew(reply(5, [oldDraft], [oldBooking, booking('far', T0 - 30 * DAY)]))).toBe(false)
  })

  it('запись за пределами окна создали при открытом экране, в окно она вошла через неделю', () => {
    const a = opened()
    a.hasNew({ drafts: null, schedule: null, at: iso(T0 + 6 * DAY), salonId: 's1' })
    expect(a.hasNew(reply(7 * 24 * 60, [oldDraft], [oldBooking, booking('far', T0 + DAY)]))).toBe(false)
  })

  it('старая заявка вернулась в список с ошибкой', () => {
    const a = opened([])
    expect(a.hasNew(reply(5, [draft('d0', T0 - DAY, { status: 'error' })], [oldBooking]))).toBe(false)
  })
})

describe('половина ответа не прочиталась', () => {
  it('следующий полный ответ ложного звука не даёт', () => {
    const a = opened()
    expect(a.hasNew(reply(5, null, [oldBooking]))).toBe(false)
    expect(a.hasNew(reply(6, [oldDraft], null))).toBe(false)
    expect(a.hasNew(reply(7, [oldDraft], [oldBooking]))).toBe(false)
  })

  it('пропала на первой загрузке: первый прочитанный список старое не озвучивает, свежую заявку да', () => {
    const a = opened(null, [oldBooking])
    expect(a.hasNew(reply(1, [oldDraft], [oldBooking]))).toBe(false)
    expect(opened(null, [oldBooking]).hasNew(reply(1, [oldDraft, draft('d3', T0 + 0.5 * MIN)], [oldBooking]))).toBe(true)
    expect(a.hasNew(reply(5, [draft('d2', T0 + 4 * MIN), oldDraft], [oldBooking]))).toBe(true)
  })

  it('новое, пришедшее за время сбоя, звучит, когда список прочитался', () => {
    const a = opened()
    a.hasNew(reply(5, null, [oldBooking]))
    expect(a.hasNew(reply(9, [draft('d2', T0 + 2 * MIN), oldDraft], [oldBooking]))).toBe(true)
  })

  it('старый сервер без времени и салона: не звучит и не сбивает отсчёт', () => {
    const a = trackArrivals()
    expect(a.hasNew({ drafts: [oldDraft], schedule: null })).toBe(false)
    expect(a.hasNew(reply(1, [oldDraft], [oldBooking]))).toBe(false)
  })
})

it('в этом браузере вошли в другой салон: его списки это точка отсчёта, а не новые заявки', () => {
  const a = opened()
  expect(a.hasNew(reply(5, [draft('x1', T0 - MIN)], [booking('y1', T0 + 4.5 * MIN)], 's2'))).toBe(false)
  expect(a.hasNew(reply(9, [draft('x2', T0 + 8 * MIN), draft('x1', T0 - MIN)], [booking('y1', T0 + 4.5 * MIN)], 's2'))).toBe(true)
})
