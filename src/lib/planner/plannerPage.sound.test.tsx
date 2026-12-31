// @vitest-environment happy-dom
// Планировщик целиком: когда звучит новая заявка и что показывает кнопка звука (просьба основателя 29.12).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({ rings: 0, enabled: [] as boolean[], started: 0, stopped: 0, polls: false, emit: (() => {}) as (s: string) => void }))
vi.mock('@/lib/planner/plannerSound', () => ({
  startPlannerSound: (onState: (s: string) => void) => {
    h.started++
    h.emit = onState
    onState('on')
    return { ring: () => { h.rings++ }, setEnabled: (v: boolean) => { h.enabled.push(v) }, pollsHidden: () => h.polls, stop: () => { h.stopped++ } }
  },
}))
vi.mock('next/navigation', () => ({ useParams: () => ({ slug: 'salon' }) }))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }))
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,AA==' } }))
vi.mock('@/app/planner/[slug]/planner-form.css', () => ({}))

import PlannerPage from '@/app/planner/[slug]/page'

const NOW = new Date('2026-12-29T10:00:00Z')
const now = () => new Date().toISOString()
const draft = (id: string) => ({
  id, service_name: 'Маникюр', master_name: 'Лариса', starts_at: '2026-12-30T10:00:00+00:00', duration_minutes: 60, customer_name: id,
  customer_phone: null, notes: null, status: 'pending_approval', error_message: null, conversation_id: `c-${id}`, channel: 'whatsapp', created_at: now(),
})
const booking = (id: string, over = {}) => ({
  id, master_name: 'Лариса', service_name: 'Маникюр', client_name: id, client_phone: null, starts_at: '2026-12-31T10:00:00+00:00',
  duration_minutes: 60, status: 'confirmed', conversation_id: null as string | null, source: 'manual', amount: null, created_at: now(), ...over,
})

let db: { drafts: ReturnType<typeof draft>[]; bookings: ReturnType<typeof booking>[]; sound: boolean | undefined; salonId: string; status: number; session: number }
let onPost: (url: string, method: string) => unknown
let urls: string[]
let hidden: boolean
let root: Root
let host: HTMLDivElement

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const button = () => document.querySelector('[data-planner-sound]') as HTMLButtonElement | null
const byText = (t: string) => [...document.querySelectorAll('button')].find(e => e.textContent?.trim() === t)!
async function click(el: Element) { await act(async () => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) }); await settle() }
async function type(selector: string, v: string) {
  const el = document.querySelector(selector) as HTMLInputElement
  const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
async function setHidden(v: boolean) { hidden = v; await act(async () => { document.dispatchEvent(new Event('visibilitychange')) }); await settle() }

async function open() {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(PlannerPage)) })
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  Object.assign(h, { rings: 0, enabled: [], started: 0, stopped: 0, polls: false })
  db = { drafts: [{ ...draft('d1'), created_at: '2026-12-28T10:00:00Z' }], bookings: [booking('b1')], sound: true, salonId: 's1', status: 200, session: 200 }
  onPost = () => ({ ok: true })
  urls = []; hidden = false
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    urls.push(url)
    const meta = { at: now(), salonId: db.salonId }
    if (init?.method && init.method !== 'GET' && !url.includes('login')) return json(200, onPost(url, init.method))
    if (url === '/api/planner/session') return json(db.session, { salonName: 'Красавицы' })
    if (url === '/api/planner/login/init') return json(200, { code: 'X', botUsername: 'bot' })
    if (url.includes('view=live')) return json(db.status, { drafts: db.drafts, bookings: db.bookings, tag: '', ...meta })
    if (url === '/api/planner/booking-drafts') return json(db.status, { drafts: db.drafts })
    if (url === '/api/planner/bookings') {
      return json(db.status, {
        bookings: db.bookings, services: ['Маникюр'], masters: ['Лариса'], masterCategories: [], serviceMinutes: {}, crmLinked: false,
        servicePrices: {}, nextStep: null, soundAvailable: db.sound, ...meta,
      })
    }
    return json(200, { status: 'pending' })
  }))
})
afterEach(async () => {
  await act(async () => { root.unmount() })
  host.remove()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('когда звучит', () => {
  it('первая загрузка молчит; несколько новых в одном ответе дают один звук', async () => {
    await open()
    expect(h.rings).toBe(0)
    await settle(5_000)
    db.drafts = [draft('d2'), draft('d3'), ...db.drafts]
    db.bookings = [...db.bookings, booking('b2')]
    await settle(5_100)
    expect(h.rings).toBe(1)
    await settle(30_000)
    expect(h.rings).toBe(1)
  })

  // Сбой 31.12: Safari выгрузил вкладку, заявка пришла, страница открылась заново.
  it('открыли страницу, а свежая заявка уже в списке: один звонок, хотя звук запускается позже списка', async () => {
    db.drafts = [draft('d2'), ...db.drafts]
    await open()
    expect(document.body.textContent).toContain('d2')
    expect(h.rings).toBe(1)
    await settle(30_000)
    expect(h.rings).toBe(1)
  })

  it('свежая заявка в первом списке, но звук салону не открыт: потом, когда откроют, старое не звенит', async () => {
    db.sound = false
    db.drafts = [draft('d2'), ...db.drafts]
    await open()
    await settle(60_000)
    db.sound = true
    await settle(6 * 60_000)
    expect(h.started).toBe(1)
    expect(h.rings).toBe(0)
  })

  it('своя запись молчит, а чужая заявка в том же ответе звучит', async () => {
    await open()
    const add = async (id: string) => {
      await settle(61_000)
      await click([...document.querySelectorAll('button')].find(b => b.textContent?.startsWith('+ '))!)
      await type('#add-service', 'Маникюр')
      await type('#add-date', '2027-01-05')
      await type('#add-time', id === 'own1' ? '15:00' : '17:00')
      onPost = () => {
        db.bookings = [...db.bookings, booking(id, { starts_at: `2027-01-05T${id === 'own1' ? '10' : '12'}:00:00+00:00` })]
        return { ok: true, id }
      }
      await click(byText('Добавить'))
      await settle()
      expect(document.querySelector('#add-service')).toBeNull()
    }
    await add('own1')
    await settle(10_100)
    expect(h.rings).toBe(0)
    db.drafts = [draft('d2'), ...db.drafts]
    const before = h.rings
    await add('own2')
    expect(h.rings).toBe(before + 1)
  })

  it('подтверждение своей рукой молчит: заявка стала записью', async () => {
    await open()
    await settle(61_000)
    onPost = () => {
      const d = db.drafts[0]
      db.drafts = []
      db.bookings = [...db.bookings, booking('b2', { starts_at: d.starts_at, conversation_id: d.conversation_id, source: 'ai_draft' })]
      return { ok: true }
    }
    await click(byText('Подтвердить'))
    await settle(500)
    await click([...document.querySelectorAll('dialog button')].find(b => b.textContent?.trim() === 'Подтвердить')!)
    await settle(10_100)
    expect(h.rings).toBe(0)
  })

  it('пришла, пока экран был скрыт: один звук при возврате', async () => {
    await open()
    await setHidden(true)
    await settle(120_000)
    db.drafts = [draft('d2'), ...db.drafts]
    await settle(60_000)
    expect(h.rings).toBe(0)
    await setHidden(false)
    expect(h.rings).toBe(1)
    await settle(30_000)
    expect(h.rings).toBe(1)
  })

  it('скрытая вкладка со звуком: заявка звучит без возврата, запрос лёгкий', async () => {
    await open()
    h.polls = true
    await settle(400_000)
    await setHidden(true)
    urls = []
    db.drafts = [draft('d2'), ...db.drafts]
    await settle(60_100)
    expect(h.rings).toBe(1)
    expect(urls).toHaveLength(1)
    expect(urls[0]).toContain('view=live')
  })

  it('вход истёк: звук остановлен', async () => {
    await open()
    db.status = 401
    db.session = 401
    await settle(10_100)
    await settle()
    expect(h.stopped).toBe(1)
    expect(h.rings).toBe(0)
  })
})

describe('кнопка звука', () => {
  it('видна только при открытом доступе; без поля звука нет вовсе', async () => {
    db.sound = undefined
    await open()
    expect(button()).toBeNull()
    expect(h.started).toBe(0)
    await settle(5_000)
    db.drafts = [draft('d2'), ...db.drafts]
    await settle(5_100)
    expect(document.body.textContent).toContain('d2')
    expect(h.rings).toBe(0)
  })

  it('вошли в другой салон, где звук не открыт: кнопка и звук уходят', async () => {
    await open()
    expect(button()).not.toBeNull()
    db.salonId = 's2'
    db.sound = false
    await settle(6 * 60_000)
    expect(button()).toBeNull()
    expect(h.stopped).toBe(1)
  })

  it('проверка звука: кнопка не выглядит включённой, нажатие включает, а не выключает', async () => {
    await open()
    await act(async () => { h.emit('checking') })
    expect(button()!.getAttribute('aria-pressed')).toBe('false')
    expect(button()!.title).toBe('Проверяем звук')
    await click(button()!)
    expect(h.enabled).toEqual([true])
  })

  it('три вида кнопки различаются значком', async () => {
    await open()
    const icons = []
    for (const s of ['on', 'off', 'blocked']) {
      await act(async () => { h.emit(s) })
      icons.push(button()!.querySelector('svg')!.innerHTML)
    }
    expect(new Set(icons).size).toBe(3)
  })

  it('включён, выключен, ждёт касания: состояние и подпись на обоих языках', async () => {
    await open()
    expect(button()!.getAttribute('aria-pressed')).toBe('true')
    expect(button()!.getAttribute('aria-label')).toBe('Звук новых заявок')
    await click(button()!)
    expect(h.enabled).toEqual([false])
    await act(async () => { h.emit('off') })
    expect(button()!.getAttribute('aria-pressed')).toBe('false')
    await click(button()!)
    expect(h.enabled).toEqual([false, true])
    await act(async () => { h.emit('blocked') })
    expect(button()!.textContent).toContain('Коснитесь, чтобы включить звук')
    expect(button()!.getAttribute('aria-pressed')).toBe('false')
    await click(button()!)
    expect(h.enabled).toEqual([false, true, true])
    await click(byText('ҚАЗ'))
    expect(button()!.textContent).toContain('Дыбысты қосу үшін түртіңіз')
    await act(async () => { h.emit('on') })
    expect(button()!.getAttribute('aria-label')).toBe('Жаңа өтінімдердің дыбысы')
  })
})
