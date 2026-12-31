// @vitest-environment happy-dom
// Планировщик целиком: новые заявки и записи появляются сами и не мешают человеку (просьба основателя 29.12).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({ useParams: () => ({ slug: 'salon' }) }))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }))
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,AA==' } }))
vi.mock('@/app/planner/[slug]/planner-form.css', () => ({}))

import PlannerPage from '@/app/planner/[slug]/page'

const NOW = new Date('2026-12-29T10:00:00Z')
const draft = (id: string, name: string) => ({
  id, service_name: 'Маникюр', master_name: 'Лариса', starts_at: '2026-12-30T10:00:00+00:00', duration_minutes: 60,
  customer_name: name, customer_phone: null, notes: null, status: 'pending_approval', error_message: null, conversation_id: 'c', channel: 'whatsapp',
})
const booking = (id: string, name: string, startsAt: string) => ({
  id, master_name: 'Лариса', service_name: 'Маникюр', client_name: name, client_phone: null, starts_at: startsAt,
  duration_minutes: 60, status: 'confirmed', conversation_id: null, source: 'manual', amount: null,
})

type Reply = Response | Promise<Response>
let db: { drafts: ReturnType<typeof draft>[]; bookings: ReturnType<typeof booking>[]; session: number; status: number }
let override: ((url: string, method: string, signal?: AbortSignal | null) => Reply | undefined) | null
let calls: { url: string; method: string }[]
let root: Root
let host: HTMLDivElement
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const text = () => document.body.textContent || ''
const byText = (tag: string, t: string) => [...document.querySelectorAll(tag)].find(e => e.textContent?.trim() === t) as HTMLElement
async function click(el: Element) { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) }); await settle() }
async function type(el: HTMLInputElement | HTMLSelectElement, v: string) {
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
// Отклонение переспрашивает своим окном, первые мгновения оно нажатий не принимает.
async function reject() {
  await click(byText('button', 'Отклонить'))
  await settle(500)
  await click(byText('button', 'Да, отклонить'))
}
// Мастер в заявке есть: в окне он уже отмечен.
async function approve() {
  await click(byText('button', 'Подтвердить'))
  await settle(500)
  await click([...document.querySelectorAll('dialog button')].find(b => b.textContent?.trim() === 'Подтвердить')!)
}
const listCalls = () => calls.filter(c => c.method === 'GET' && /\/(bookings|booking-drafts)(\?|$)/.test(c.url)).length
const isLive = (url: string) => url.startsWith('/api/planner/bookings?view=live')

beforeEach(async () => {
  vi.useFakeTimers({ now: NOW })
  override = null; calls = []
  db = { drafts: [draft('d1', 'Алия')], bookings: [booking('b1', 'Салтанат', '2026-12-29T08:00:00+00:00')], session: 200, status: 200 }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method || 'GET'
    calls.push({ url, method })
    const special = override?.(url, method, init?.signal)
    if (special) return special
    if (url === '/api/planner/session') return json(db.session, { salonName: 'Красавицы' })
    if (url === '/api/planner/login/init') return json(200, { code: 'X', botUsername: 'bot' })
    if (url.startsWith('/api/planner/login/status')) return json(200, { status: 'pending' })
    if (isLive(url)) {
      const tag = String(JSON.stringify([db.drafts, db.bookings]).length) + db.drafts.map(d => d.id) + db.bookings.map(b => b.id + b.status)
      return json(db.status, new URLSearchParams(url.split('?')[1]).get('seen') === tag ? { unchanged: true } : { drafts: db.drafts, bookings: db.bookings, tag })
    }
    if (url === '/api/planner/booking-drafts' && method === 'GET') return json(db.status, { drafts: db.drafts })
    if (url === '/api/planner/bookings' && method === 'GET') {
      return json(db.status, { bookings: db.bookings, services: ['Маникюр', 'Окрашивание'], masters: ['Лариса'], masterCategories: [], serviceMinutes: {}, crmLinked: true, servicePrices: {}, nextStep: null })
    }
    return json(200, { ok: true })
  }))
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(PlannerPage)) })
  await settle()
})
afterEach(async () => {
  await act(async () => { root.unmount() })
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('планировщик обновляется сам', () => {
  it('новая заявка и запись с другого устройства появляются без перезагрузки', async () => {
    expect(text()).toContain('Алия')
    db.drafts = [draft('d2', 'Динара'), ...db.drafts]
    db.bookings = [...db.bookings, booking('b2', 'Жанна', '2026-12-29T12:00:00+00:00')]
    await settle(10_100)
    expect(text()).toContain('Динара')
    expect(text()).toContain('Жанна')
  })

  it('фоновый опрос это один вызов сервера; ответ «без изменений» ничего на экране не меняет', async () => {
    await settle(10_100)
    calls = []
    await settle(10_100)
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toMatch(/view=live&seen=./)
    expect(text()).toContain('Алия')
    expect(text()).toContain('Салтанат')
  })

  it('экран простоял, человек коснулся: свежая заявка появляется сразу', async () => {
    await settle(195_000)
    db.drafts = [draft('d2', 'Динара'), ...db.drafts]
    calls = []
    await act(async () => { document.body.dispatchEvent(new Event('pointerup', { bubbles: true })) })
    await settle()
    expect(calls).toHaveLength(1)
    expect(text()).toContain('Динара')
  })

  it('заявку подтвердили, потом список вернулся к прежнему: экран не застревает на «без изменений»', async () => {
    await settle(10_100)
    const before = db.drafts
    db.drafts = []
    await approve()
    await settle()
    expect(text()).not.toContain('Алия')
    db.drafts = before
    await settle(10_100)
    expect(text()).toContain('Алия')
  })

  it('открытая форма, введённая сумма, выбранный день и ошибка остаются', async () => {
    const amount = document.querySelector('input[inputmode="decimal"]') as HTMLInputElement
    await click(byText('button', 'Пришёл'))
    expect(text()).toContain('Укажите сумму визита')
    await type(amount, '7500')
    await click(byText('button', '30'))
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.startsWith('+ '))!)
    await type(document.querySelector('#add-service') as HTMLSelectElement, 'Окрашивание')
    await type(document.querySelector('#add-client') as HTMLInputElement, 'Гульнара')
    db.drafts = [draft('d2', 'Динара'), ...db.drafts]
    await settle(10_100)
    expect(text()).toContain('Динара')
    expect((document.querySelector('#add-service') as HTMLSelectElement).value).toBe('Окрашивание')
    expect((document.querySelector('#add-client') as HTMLInputElement).value).toBe('Гульнара')
    expect((document.querySelector('#add-date') as HTMLInputElement).value).toBe('2026-12-30')
    expect(document.querySelector('input[inputmode="decimal"]')).toBe(amount)
    expect(amount.value).toBe('7500')
    expect(text()).toContain('Укажите сумму визита')
    expect(text()).toContain('30 декабря')
  })

  it('поздний ответ старого опроса не возвращает подтверждённую заявку', async () => {
    let late: (r: Response) => void = () => {}
    override = url => (isLive(url) ? new Promise<Response>(r => { late = r }) : undefined)
    await settle(10_100)
    const old = late
    override = null
    const stale = db.drafts
    db.drafts = []
    await approve()
    await settle()
    expect(text()).not.toContain('Алия')
    old(json(200, { drafts: stale, bookings: db.bookings, tag: 'old' }))
    await settle()
    expect(text()).not.toContain('Алия')
  })

  it('пока сохраняется новая запись, фон не показывает её же как «занято»', async () => {
    await click([...document.querySelectorAll('button')].find(b => b.textContent?.startsWith('+ '))!)
    await type(document.querySelector('#add-service') as HTMLSelectElement, 'Маникюр')
    await type(document.querySelector('#add-date') as HTMLInputElement, '2026-12-31')
    await type(document.querySelector('#add-time') as HTMLInputElement, '15:00')
    let saved: (r: Response) => void = () => {}
    override = (url, method) => (url === '/api/planner/bookings' && method === 'POST' ? new Promise<Response>(r => { saved = r }) : undefined)
    await click(byText('button', 'Добавить'))
    db.bookings = [...db.bookings, booking('b9', 'Новая', '2026-12-31T10:00:00+00:00')]
    await settle(12_000)
    expect(document.querySelector('#add-time-busy')).toBeNull()
    saved(json(200, { ok: true }))
    await settle()
    expect(document.querySelector('#add-service')).toBeNull()
    await click(byText('button', '31'))
    expect(text()).toContain('Новая')
  })

  it('обрыв связи во время действия: понятная ошибка, кнопки живы, опрос идёт', async () => {
    override = () => { throw new TypeError('Failed to fetch') }
    await reject()
    await settle()
    expect(text()).toContain('Не удалось')
    expect((byText('button', 'Отклонить') as HTMLButtonElement).disabled).toBe(false)
    override = null
    db.drafts = [draft('d2', 'Динара')]
    await settle(3_100)
    expect(text()).toContain('Динара')
  })

  // Находка ревью: новая заявка встаёт первой, её кнопки оказываются под пальцем вместо кнопок прежней.
  it('нажатие сразу после фоновой вставки заявки не принимается, через полсекунды принимается', async () => {
    const posts = () => calls.filter(c => c.method === 'POST' && c.url === '/api/planner/booking-drafts').length
    await settle(10_000)
    db.drafts = [draft('d2', 'Динара'), ...db.drafts]
    await settle(10_000)
    expect(text()).toContain('Динара')
    await click(byText('button', 'Отклонить'))
    await click(byText('button', 'Пришёл'))
    expect(posts()).toBe(0)
    expect(document.querySelector('dialog')).toBeNull()
    expect(text()).not.toContain('Укажите сумму визита')
    await settle(500)
    await reject()
    expect(posts()).toBe(1)
  })

  it('опрос, который ничего не изменил, нажатию не мешает', async () => {
    await settle(10_000)
    await reject()
    expect(calls.filter(c => c.method === 'POST' && c.url === '/api/planner/booking-drafts')).toHaveLength(1)
  })

  it('действие без ответа сервера: через 30 секунд ошибка, кнопки живы, заявки приходят', async () => {
    override = (_url, method, signal) => (method === 'POST' ? new Promise<Response>((_, reject) => {
      signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    }) : undefined)
    await approve()
    db.drafts = [draft('d2', 'Динара'), ...db.drafts]
    await settle(30_100)
    expect(text()).toContain('Не удалось')
    expect(text()).toContain('Динара')
    expect([...document.querySelectorAll('button')].some(b => b.disabled)).toBe(false)
  })

  // NOW это 15:00 в Алматы, через 14 часов там раннее утро 30 декабря. В заявках тоже есть даты, поэтому заголовок таблицы.
  const dayHeading = () => document.querySelector('table')?.previousElementSibling?.textContent ?? text()

  it('наступил новый день: таблица сама переходит на него, даже если данные не изменились', async () => {
    db.bookings = [...db.bookings, booking('b2', 'Жанна', '2026-12-30T08:00:00+00:00')]
    await settle(10_000)
    expect(dayHeading()).toContain('29 декабря')
    await settle(14 * 3600_000)
    expect(dayHeading()).toContain('30 декабря')
    expect(text()).toContain('Жанна')
  })

  it('наступил новый месяц: календарь открывает его', async () => {
    await settle(10_000)
    expect(text().toLowerCase()).toContain('декабрь 2026')
    vi.setSystemTime(new Date('2027-01-01T03:00:00Z'))
    await settle(10_000)
    expect(text().toLowerCase()).toContain('январь 2027')
    expect(text()).toContain('1 января')
  })

  it('день, выбранный человеком, при смене даты не меняется', async () => {
    await click(byText('button', '28'))
    await settle(14 * 3600_000)
    expect(text()).toContain('28 декабря')
  })

  it('5xx: прежние данные на экране, потом свежие', async () => {
    db.status = 503
    await settle(10_100)
    expect(text()).toContain('Алия')
    expect(text()).toContain('Салтанат')
    db.status = 200
    db.drafts = []
    await settle(10_100)
    expect(text()).not.toContain('Алия')
  })

  it('401: экран входа с QR, списки больше не запрашиваются', async () => {
    db.status = 401
    db.session = 401
    await settle(10_100)
    await settle()
    expect(document.querySelector('img')?.getAttribute('src')).toContain('data:image/png')
    expect(text()).not.toContain('Алия')
    const before = listCalls()
    await settle(60_000)
    expect(listCalls()).toBe(before)
  })

  it('открытая карточка показывает, что запись отменили с другого устройства', async () => {
    await click([...document.querySelectorAll('table button')][0])
    expect(byText('button', 'Перенести')).toBeTruthy()
    db.bookings = [{ ...db.bookings[0], status: 'cancelled' }]
    await settle(10_100)
    expect(byText('button', 'Перенести')).toBeFalsy()
  })
})
