// @vitest-environment happy-dom
// Заявка ИИ-агента в планировщике: выбор мастера перед подтверждением (№ 63) и переспрос перед отклонением (№ 61).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('next/navigation', () => ({ useParams: () => ({ slug: 'salon' }) }))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: null } }) } } }))
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,AA==' } }))
vi.mock('@/app/planner/[slug]/planner-form.css', () => ({}))

import PlannerPage from '@/app/planner/[slug]/page'

const draft = (over: object = {}) => ({
  id: 'd1', service_name: 'Маникюр', master_name: null as string | null, starts_at: '2026-12-30T10:00:00+00:00', duration_minutes: 60,
  customer_name: 'Алия', customer_phone: '+77010000000', notes: 'О мастере клиент написал: «к другому»' as string | null, status: 'pending_approval',
  error_message: null as string | null, conversation_id: 'c1', channel: 'whatsapp', ...over,
})
const booking = (over: object = {}) => ({
  id: 'b1', master_name: 'Лариса', service_name: 'Маникюр', client_name: 'Салтанат', client_phone: null, starts_at: '2026-12-29T08:00:00+00:00',
  duration_minutes: 60, status: 'confirmed', conversation_id: null, source: 'manual', amount: null, ...over,
})
const BUSY = {
  code: 'master_busy', error: 'Мастер в это время занят',
  conflict: { masterName: 'Лариса', clientName: 'Жанна', startsAt: '2026-12-30T10:00:00Z', endsAt: '2026-12-30T11:00:00Z' },
}

let db: { drafts: ReturnType<typeof draft>[]; bookings: ReturnType<typeof booking>[]; masters: string[] }
let sent: { url: string; body: Record<string, unknown> }[]
let reply: (body: Record<string, unknown>) => Response | Promise<Response>
let root: Root
let host: HTMLDivElement
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })

const settle = (ms = 0) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
const text = () => document.body.textContent || ''
const dialog = () => document.querySelector('dialog') as HTMLDialogElement | null
const button = (t: string, inside: ParentNode = document) => [...inside.querySelectorAll('button')].find(b => b.textContent?.trim() === t)!
const card = () => [...document.querySelectorAll('[data-scroll-anchor]')].find(e => e.textContent?.includes('Алия'))!
const radio = (name: string) => [...dialog()!.querySelectorAll('label')].find(l => l.textContent?.includes(name))!.querySelector('input')!
async function click(el: Element) { await act(async () => { (el as HTMLElement).click() }); await settle() }
// Окно первые мгновения нажатий не принимает: ждём, как человек.
async function openBy(el: Element) { await click(el); await settle(500) }
const posts = () => sent.filter(s => s.url === '/api/planner/booking-drafts')

async function open() {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(PlannerPage)) })
  await settle()
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-29T10:00:00Z') })
  db = { drafts: [draft()], bookings: [], masters: ['Лариса', 'Татьяна'] }
  sent = []
  reply = () => { db.drafts = []; return json(200, { ok: true }) }
  vi.stubGlobal('confirm', () => { throw new Error('системного окна быть не должно') })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method && init.method !== 'GET') {
      const body = JSON.parse(String(init.body))
      sent.push({ url, body })
      return reply(body)
    }
    if (url === '/api/planner/session') return json(200, { salonName: 'Красавицы' })
    if (url.includes('view=live')) return json(200, { drafts: db.drafts, bookings: db.bookings, tag: '' })
    if (url === '/api/planner/booking-drafts') return json(200, { drafts: db.drafts })
    return json(200, {
      bookings: db.bookings, services: ['Маникюр'], masters: db.masters, masterCategories: [], serviceMinutes: {}, crmLinked: true,
      servicePrices: {}, nextStep: null,
    })
  }))
})
afterEach(async () => {
  await act(async () => { root.unmount() })
  host.remove()
  localStorage.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('заметка заявки', () => {
  const notes = 'Аллергия на акрил; Агент предлагал: Динара; Клиент писал: «Запишите / не к Татьяне / Алия / 87010000000»'
  it('карточка и окно: сообщения строками, без имени и телефона; на сервер уходит нетронутая строка (№ 71)', async () => {
    db.drafts = [draft({ notes })]
    await open()
    const shown = (el: Element) => [...el.querySelectorAll('.plnr-said')].map(e => e.textContent)
    expect(shown(card())).toEqual(['Запишите', 'не к Татьяне'])
    for (const part of ['Аллергия на акрил', 'Агент предлагал: Динара', 'Клиент писал']) expect(card().textContent).toContain(part)
    expect(card().textContent).not.toContain('«')
    await openBy(button('Подтвердить'))
    expect(shown(dialog()!)).toEqual(['Запишите', 'не к Татьяне'])
    await click(radio('Лариса'))
    await click(button('Подтвердить', dialog()!))
    expect(posts()[0].body.seen).toEqual({ masterName: null, notes })
  })
  it('другая заметка показана как есть', async () => {
    await open()
    expect(card().textContent).toContain('О мастере клиент написал: «к другому»')
  })
})

describe('мастер в заявке', () => {
  it('мастер есть: виден в карточке, в окне отмечен заранее, подтвердить можно сразу', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    await open()
    expect(card().textContent).toContain('Маникюр — Лариса')
    await openBy(button('Подтвердить'))
    expect(posts()).toHaveLength(0)
    expect(dialog()!.textContent).toContain('к другому')
    expect(radio('Лариса').checked).toBe(true)
    await click(button('Подтвердить', dialog()!))
    expect(posts()).toEqual([{ url: '/api/planner/booking-drafts', body: { draftId: 'd1', action: 'approve', masterName: 'Лариса', seen: { masterName: 'Лариса', notes: draft().notes } } }])
    expect(dialog()).toBeNull()
  })

  it('сервер понял клиента неверно: сотрудник выбирает другого, опрос его выбор не меняет', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    await open()
    await openBy(button('Подтвердить'))
    await click(radio('Татьяна'))
    db.bookings = [booking()]
    await settle(10_100)
    expect(radio('Татьяна').checked).toBe(true)
    await click(button('Подтвердить', dialog()!))
    expect(posts()[0].body).toMatchObject({ masterName: 'Татьяна', seen: { masterName: 'Лариса' } })
  })

  it('мастер заявки занят или его нет в списке: не отмечен никто', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    db.bookings = [booking({ starts_at: '2026-12-30T10:30:00+00:00' })]
    await open()
    await openBy(button('Подтвердить'))
    expect(radio('Лариса').closest('label')!.textContent).toContain('Это время занято')
    expect(dialog()!.querySelector('input:checked')).toBeNull()
    db.bookings = []
    db.drafts = [draft({ master_name: 'Уволенная' })]
    await settle(10_100)
    expect(dialog()!.textContent).toContain('Маникюр — Уволенная')
    expect(dialog()!.querySelector('input:checked')).toBeNull()
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
  })

  it('мастер заявки занят другой записью, пока окно открыто: отметка снята', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    await open()
    await openBy(button('Подтвердить'))
    expect(radio('Лариса').checked).toBe(true)
    db.bookings = [booking({ starts_at: '2026-12-30T10:30:00+00:00' })]
    await settle(10_100)
    expect(dialog()!.querySelector('input:checked')).toBeNull()
  })

  it('расписание не загрузилось: мастеров ещё не знаем, подтвердить нельзя, отклонить можно', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    const old = fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => (url.startsWith('/api/planner/bookings') ? json(502, {}) : old(url, init)))
    await open()
    expect(button('Подтвердить').disabled).toBe(true)
    expect(button('Отклонить').disabled).toBe(false)
  })

  it('seen: заявка, какой она пришла из списка и показана, пустое остаётся null', async () => {
    db.drafts = [draft({ notes: null })]
    await open()
    await openBy(button('Подтвердить'))
    await click(radio('Татьяна'))
    await click(button('Подтвердить', dialog()!))
    expect(posts()[0].body.seen).toStrictEqual({ masterName: null, notes: null })
  })

  it('клиент дописал заявку при открытом выборе: в seen новые слова, а не те, с которыми окно открыли', async () => {
    await open()
    await openBy(button('Подтвердить'))
    const notes = ' Клиент писал: «лучше к Татьяне»\n'
    db.drafts = [draft({ notes })]
    await settle(10_100)
    await click(radio('Татьяна'))
    await click(button('Подтвердить', dialog()!))
    expect(posts()[0].body.seen).toStrictEqual({ masterName: null, notes })
  })

  it('мастер в салоне один: выбор из одного, заранее не отмечен', async () => {
    db.masters = ['Лариса']
    await open()
    await openBy(button('Подтвердить'))
    expect(dialog()!.querySelectorAll('input')).toHaveLength(1)
    expect(radio('Лариса').checked).toBe(false)
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
    await click(radio('Лариса'))
    await click(button('Подтвердить', dialog()!))
    expect(posts()[0].body.masterName).toBe('Лариса')
    expect(dialog()).toBeNull()
  })

  it('мастера нет: это видно, подтвердить можно только после выбора, пожелание клиента рядом', async () => {
    await open()
    expect(card().textContent).toContain('Без мастера')
    await openBy(button('Подтвердить'))
    expect(posts()).toHaveLength(0)
    expect(dialog()!.open).toBe(true)
    expect(dialog()!.textContent).toContain('Выберите мастера')
    expect(dialog()!.textContent).toContain('к другому')
    expect(dialog()!.querySelectorAll('input')).toHaveLength(2)
    expect(dialog()!.querySelector('input:checked')).toBeNull()
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
    await click(button('Подтвердить', dialog()!))
    expect(posts()).toHaveLength(0)
    await click(radio('Татьяна'))
    await click(button('Подтвердить', dialog()!))
    expect(posts()[0].body).toEqual({ draftId: 'd1', action: 'approve', masterName: 'Татьяна', seen: { masterName: null, notes: draft().notes } })
    expect(dialog()).toBeNull()
    expect(text()).not.toContain('Алия')
  })

  it('в списке только те, кто делает услугу', async () => {
    const old = fetch
    vi.stubGlobal('fetch', async (url: string, init?: RequestInit) => {
      const res = await old(url, init)
      return url === '/api/planner/bookings' ? json(200, { ...(await res.json()), masterCategories: [{ name: 'Маникюр', masters: ['Татьяна'] }] }) : res
    })
    await open()
    await openBy(button('Подтвердить'))
    expect([...dialog()!.querySelectorAll('label')].map(l => l.textContent)).toEqual(['Татьяна'])
    expect(radio('Татьяна').checked).toBe(false)
  })

  it('в салоне нет мастеров: подтверждается без выбора', async () => {
    db.masters = []
    await open()
    await click(button('Подтвердить'))
    expect(posts()).toHaveLength(1)
  })

  it('«Назад», Escape и нажатие мимо закрывают без запроса, выбор не запоминается', async () => {
    await open()
    const ways = [
      () => click(button('Назад', dialog()!)),
      () => act(async () => { dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })) }),
      () => click(dialog()!),
    ]
    for (const close of ways) {
      await openBy(button('Подтвердить'))
      expect(dialog()!.querySelector('input:checked')).toBeNull()
      await click(radio('Татьяна'))
      await close()
      expect(dialog()).toBeNull()
    }
    expect(posts()).toHaveLength(0)
    expect(card().textContent).toContain('Без мастера')
  })

  it('двойное нажатие: один запрос', async () => {
    let done: (r: Response) => void = () => {}
    reply = () => new Promise<Response>(r => { done = r })
    await open()
    await openBy(button('Подтвердить'))
    await click(radio('Татьяна'))
    const b = button('Подтвердить', dialog()!)
    b.focus()
    await act(async () => { b.click(); b.click() })
    // Погасшая кнопка теряет фокус, и он ушёл бы из окна.
    expect(document.activeElement).toBe(dialog())
    await click(b)
    expect(posts()).toHaveLength(1)
    db.drafts = []
    done(json(200, { ok: true }))
    await settle()
    expect(dialog()).toBeNull()
  })
})

describe('ответ сервера', () => {
  const choose = async (name: string) => {
    await openBy(button('Подтвердить'))
    await click(radio(name))
    await click(button('Подтвердить', dialog()!))
  }

  it('master_required, а на экране мастеров ещё нет: открыт выбор из мастеров ответа', async () => {
    db.masters = []
    reply = () => json(409, { code: 'master_required', error: 'Выберите мастера', masters: ['Ольга', 'Мадина'] })
    await open()
    await click(button('Подтвердить'))
    expect([...dialog()!.querySelectorAll('label')].map(l => l.textContent)).toEqual(['Ольга', 'Мадина'])
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
  })

  it.each(['unknown_master', 'master_not_for_service'])('%s: выбор заново из мастеров ответа', async code => {
    reply = () => json(400, { code, error: 'серверный текст', masters: ['Ольга'] })
    await open()
    await choose('Татьяна')
    expect([...dialog()!.querySelectorAll('label')].map(l => l.textContent)).toEqual(['Ольга'])
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe('Этот мастер не подходит. Выберите другого.')
    expect(dialog()!.querySelector('input:checked')).toBeNull()
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
    await click(radio('Ольга'))
    expect(dialog()!.querySelector('[role="alert"]')).toBeNull()
    await click(button('Подтвердить', dialog()!))
    expect(posts()[1].body.masterName).toBe('Ольга')
  })

  it('master_required при выборе: список из ответа, отметки нет', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    reply = () => json(409, { code: 'master_required', error: 'x', masters: ['Лариса', 'Ольга'] })
    await open()
    await openBy(button('Подтвердить'))
    await click(button('Подтвердить', dialog()!))
    expect([...dialog()!.querySelectorAll('label')].map(l => l.textContent)).toEqual(['Лариса', 'Ольга'])
    expect(dialog()!.querySelector('input:checked')).toBeNull()
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
  })

  it('master_busy у заявки с мастером: кто и когда занят, можно выбрать другого', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    reply = () => { db.drafts = [draft({ master_name: 'Лариса', status: 'error', error_message: 'занят' })]; return json(409, BUSY) }
    await open()
    await openBy(button('Подтвердить'))
    await click(button('Подтвердить', dialog()!))
    expect(dialog()!.querySelector('input:checked')).toBeNull()
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('Лариса: в это время уже есть запись 15:00–16:00, Жанна')
    expect(radio('Лариса').closest('label')!.textContent).toContain('Это время занято')
    expect(radio('Татьяна').closest('label')!.textContent).not.toContain('занято')
    reply = () => { db.drafts = []; return json(200, { ok: true }) }
    await settle(500)
    await click(radio('Татьяна'))
    await click(button('Подтвердить', dialog()!))
    expect(posts()[1].body.masterName).toBe('Татьяна')
    expect(dialog()).toBeNull()
  })

  it('master_busy, а мастер один: ошибка в окне, после «Назад» в карточке', async () => {
    db.masters = ['Лариса']
    db.drafts = [draft({ master_name: 'Лариса' })]
    reply = () => json(409, BUSY)
    await open()
    await openBy(button('Подтвердить'))
    await click(button('Подтвердить', dialog()!))
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toContain('15:00–16:00, Жанна')
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
    await click(button('Назад', dialog()!))
    expect(dialog()).toBeNull()
    expect(card().querySelector('[role="alert"]')!.textContent).toContain('15:00–16:00, Жанна')
    expect(button('Подтвердить').disabled).toBe(false)
  })

  it('draft_changed: список обновлён, молча не подтверждено, отметка от новой заявки', async () => {
    reply = () => { db.drafts = [draft({ master_name: 'Лариса' })]; return json(409, { code: 'draft_changed', error: 'серверный текст', masters: [] }) }
    await open()
    await choose('Татьяна')
    expect(posts()).toHaveLength(1)
    expect(dialog()!.textContent).toContain('Маникюр — Лариса')
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe('Клиент изменил заявку. Проверьте её ещё раз.')
    expect(radio('Татьяна').checked).toBe(false)
    expect(radio('Лариса').checked).toBe(true)
    await click(button('Подтвердить', dialog()!))
    expect(posts()[1].body).toMatchObject({ masterName: 'Лариса', seen: { masterName: 'Лариса' } })
  })

  it('draft_changed, клиент от мастера отказался: отметка снята, новые слова видны', async () => {
    db.drafts = [draft({ master_name: 'Лариса' })]
    reply = () => { db.drafts = [draft({ notes: 'Клиент писал: «не к Ларисе»' })]; return json(409, { code: 'draft_changed', error: 'серверный текст', masters: [] }) }
    await open()
    await openBy(button('Подтвердить'))
    await click(button('Подтвердить', dialog()!))
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe('Клиент изменил заявку. Проверьте её ещё раз.')
    expect(dialog()!.textContent).toContain('Без мастера')
    expect(dialog()!.textContent).toContain('не к Ларисе')
    expect(dialog()!.querySelector('input:checked')).toBeNull()
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
  })

  it.each([
    ['409 без кода', () => json(409, { error: 'Черновик уже обрабатывается' }), 'Черновик уже обрабатывается'],
    ['502', () => json(502, { error: 'Не удалось подтвердить запись' }), 'Не удалось подтвердить запись'],
    ['обрыв связи', () => { throw new TypeError('Failed to fetch') }, 'Не удалось выполнить действие'],
  ])('%s: текст ошибки, выбранный мастер остаётся, можно повторить', async (_, answer, message) => {
    reply = answer
    await open()
    await choose('Татьяна')
    expect(dialog()!.querySelector('[role="alert"]')!.textContent).toBe(message)
    expect(radio('Татьяна').checked).toBe(true)
    expect(button('Подтвердить', dialog()!).disabled).toBe(false)
  })

  it('окно закрыли, пока ждали ответ: ошибка в карточке, окно само не открывается', async () => {
    let done: (r: Response) => void = () => {}
    reply = () => new Promise<Response>(r => { done = r })
    await open()
    await choose('Татьяна')
    await click(button('Назад', dialog()!))
    done(json(502, { error: 'Не удалось подтвердить запись' }))
    await settle()
    expect(dialog()).toBeNull()
    expect(card().querySelector('[role="alert"]')!.textContent).toBe('Не удалось подтвердить запись')
  })
})

describe('опрос при открытом выборе', () => {
  it('новая заявка и новая запись: окно и выбранный мастер на месте, занятость видна', async () => {
    await open()
    await openBy(button('Подтвердить'))
    await click(radio('Татьяна'))
    db.drafts = [draft({ id: 'd2', customer_name: 'Динара' }), ...db.drafts]
    db.bookings = [booking({ starts_at: '2026-12-30T10:30:00+00:00' })]
    await settle(10_100)
    expect(text()).toContain('Динара')
    expect(radio('Татьяна').checked).toBe(true)
    expect(radio('Лариса').closest('label')!.textContent).toContain('Это время занято')
    await click(button('Подтвердить', dialog()!))
    expect(posts()[0].body).toMatchObject({ draftId: 'd1', masterName: 'Татьяна' })
  })

  it('заявку решили на другом устройстве: окно говорит об этом и только закрывается', async () => {
    await open()
    await openBy(button('Подтвердить'))
    await click(radio('Татьяна'))
    db.drafts = []
    await settle(10_100)
    expect(dialog()!.textContent).toContain('Эта заявка уже обработана.')
    expect(button('Подтвердить', dialog()!)).toBeUndefined()
    // Окно сменилось под пальцем: первое мгновение нажатие не принимает.
    await click(button('Закрыть', dialog()!))
    expect(dialog()).not.toBeNull()
    await settle(500)
    await click(button('Закрыть', dialog()!))
    expect(dialog()).toBeNull()
    expect(posts()).toHaveLength(0)
  })

  it('клиент изменил заявку: новые данные, выбор сброшен, видно почему', async () => {
    await open()
    await openBy(button('Подтвердить'))
    await click(radio('Татьяна'))
    db.drafts = [draft({ starts_at: '2026-12-30T12:00:00+00:00' })]
    await settle(10_100)
    expect(dialog()!.textContent).toContain('Клиент изменил заявку')
    expect(dialog()!.textContent).toContain('17:00')
    expect(button('Подтвердить', dialog()!).disabled).toBe(true)
    await click(radio('Татьяна'))
    expect(dialog()!.textContent).not.toContain('Клиент изменил заявку')
    expect(button('Подтвердить', dialog()!).disabled).toBe(false)
  })
})

describe('переспрос своим окном', () => {
  it('отклонить: сначала вопрос, «Назад» ничего не шлёт, «Да, отклонить» шлёт один запрос', async () => {
    await open()
    await openBy(button('Отклонить'))
    expect(dialog()!.textContent).toContain('Отклонить заявку клиента?')
    expect(dialog()!.textContent).toContain('Алия')
    await click(button('Назад', dialog()!))
    expect(dialog()).toBeNull()
    expect(posts()).toHaveLength(0)
    await openBy(button('Отклонить'))
    const yes = button('Да, отклонить', dialog()!)
    await act(async () => { yes.click(); yes.click() })
    await settle()
    expect(posts()).toEqual([{ url: '/api/planner/booking-drafts', body: { draftId: 'd1', action: 'reject' } }])
    expect(dialog()).toBeNull()
  })

  // Строки вычитаны основателем 31.12.2026.
  it('на казахском: мастер не подошёл, клиент изменил заявку, заявку решили в другом месте', async () => {
    reply = () => json(400, { code: 'unknown_master', error: 'x', masters: ['Ольга'] })
    await open()
    await click(button('ҚАЗ'))
    await openBy(button('Растау'))
    await click(radio('Татьяна'))
    await click(button('Растау', dialog()!))
    expect(dialog()!.textContent).toContain('Бұл шебер сәйкес келмейді. Басқа шеберді таңдаңыз.')
    db.drafts = [draft({ notes: 'другое' })]
    await settle(10_100)
    expect(dialog()!.textContent).toContain('Клиент өтінімді өзгертті. Оны қайта тексеріңіз.')
    db.drafts = []
    await settle(10_100)
    expect(dialog()!.textContent).toContain('Бұл өтінім әлдеқашан өңделген.')
  })

  it('двойное касание «Отклонить» кнопку окна не нажимает', async () => {
    await open()
    await click(button('Отклонить'))
    await click(button('Да, отклонить', dialog()!))
    await click(dialog()!)
    expect(posts()).toHaveLength(0)
    expect(dialog()).not.toBeNull()
  })

  it('«не пришёл»: окно, потом отмена записи', async () => {
    db.bookings = [booking()]
    await open()
    await openBy(button('Не пришёл'))
    expect(dialog()!.textContent).toContain('Клиент не пришёл? Запись будет отменена.')
    expect(sent).toHaveLength(0)
    await click(button('Да, не пришёл', dialog()!))
    expect(sent).toEqual([{ url: '/api/planner/bookings/b1', body: { status: 'cancelled' } }])
    expect(dialog()).toBeNull()
  })

  it('«не пришёл», а визит уже отметили на другом устройстве: окно закрылось, отмены нет', async () => {
    db.bookings = [booking()]
    await open()
    await openBy(button('Не пришёл'))
    db.bookings = [booking({ status: 'completed' })]
    await settle(10_100)
    expect(dialog()).toBeNull()
    expect(sent).toHaveLength(0)
  })

  it('отмена записи из расписания, на казахском', async () => {
    db.bookings = [booking()]
    await open()
    await click(button('ҚАЗ'))
    await click([...document.querySelectorAll('table button')].find(b => b.textContent?.includes('Салтанат'))!)
    await openBy(button('Болдырмау'))
    expect(dialog()!.textContent).toContain('Бұл жазылуды болдырмау керек пе?')
    expect(button('Артқа', dialog()!)).toBeDefined()
    await click(button('Иә, жазылудан бас тарту', dialog()!))
    expect(sent).toEqual([{ url: '/api/planner/bookings/b1', body: { status: 'cancelled' } }])
  })
})
