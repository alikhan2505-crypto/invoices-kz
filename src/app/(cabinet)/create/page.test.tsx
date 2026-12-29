// @vitest-environment happy-dom
// № 43, п. 4 и 5 (qa 29.12.2026): /create.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { MotionGlobalConfig } from 'framer-motion'
import { AuthApiError, AuthRetryableFetchError, AuthSessionMissingError } from '@supabase/supabase-js'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
MotionGlobalConfig.skipAnimations = true

const h = vi.hoisted(() => ({
  profile: {} as Record<string, unknown>, banks: [] as unknown[], monthCount: 0, hangBanks: false, hangUser: false,
  // Ответы на getUser и запрос профиля по очереди; кончились, значит, обычный успешный ответ.
  userReplies: [] as unknown[], profileReplies: [] as unknown[],
  inserts: [] as { table: string; row: any }[], release: [] as (() => void)[], push: vi.fn(),
}))

// Роутер один на всё время, как настоящий: load() зависит от него.
const router = vi.hoisted(() => ({ push: (...a: unknown[]) => { h.push(...a) }, replace() {}, back() {} }))
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams(), usePathname: () => '/create',
}))
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))
vi.mock('framer-motion', async (orig) => ({ ...(await orig<typeof import('framer-motion')>()), useReducedMotion: () => true }))
vi.mock('@/lib/supabase', () => {
  const gate = <T,>(hang: boolean, value: T) => hang ? new Promise<T>(ok => h.release.push(() => ok(value))) : Promise.resolve(value)
  return {
    supabase: {
      auth: {
        getUser: () => gate<any>(h.hangUser, h.userReplies.shift() ?? { data: { user: { id: 'u1', email: 'a@b.kz' } }, error: null }),
        getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'u1' } } } }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
      },
      rpc: async () => ({ data: 'INV-0007', error: null }),
      from: (table: string) => {
        let row: any = null
        const q: any = new Proxy({}, {
          get: (_t, key) => {
            if (key === 'insert') return (r: any) => { row = r; h.inserts.push({ table, row: r }); return q }
            if (key === 'single' || key === 'maybeSingle') {
              if (table === 'profiles' && h.profileReplies.length) return async () => h.profileReplies.shift()
              return async () => ({ data: row ? { ...row, id: 'inv-7', public_token: 'x' } : table === 'profiles' ? h.profile : null, error: null })
            }
            if (key === 'then') {
              const value = { data: table === 'bank_accounts' ? h.banks : [], count: h.monthCount, error: null }
              return (ok: (v: unknown) => unknown, no: (e: unknown) => unknown) => gate(table === 'bank_accounts' && h.hangBanks, value).then(ok, no)
            }
            return () => q
          },
        })
        return q
      },
    },
  }
})

import CreateInvoice from './page'
import { cacheSet } from '@/lib/cache'
import { formatDate } from '@/lib/date'
import { saveInvoiceDraft, type InvoiceDraft } from '@/lib/invoiceDraft'

const PRO = { id: 'u1', plan: 'pro', plan_expires_at: '2099-01-01T00:00:00', company_name: 'ТОО', bin_iin: '123456789012', signature_url: 'x' }
const FREE = { ...PRO, plan: 'free', plan_expires_at: null, created_at: '2026-01-01T00:00:00' }
const BANK = { id: 'b1', bank_name: 'Банк', iik: 'KZ1', bik: 'X', kbe: '19', is_main: true }

let root: Root
let host: HTMLDivElement
const tick = async (n = 6) => { for (let i = 0; i < n; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
async function open() {
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(CreateInvoice)) })
  await tick()
}
const body = () => document.body.textContent ?? ''
const submit = () => [...document.querySelectorAll('button')].find(b => /Создать и скачать PDF|Создаём/.test(b.textContent ?? ''))!
const click = async (b: HTMLElement) => { await act(async () => { b.click() }) }
async function type(el: HTMLInputElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
async function fill() {
  await type(host.querySelector('#create-client-bin')!, '123456789012')
  await tick(2)
  await fillRest()
}
// Без ожидания: для тестов с подменённым setTimeout.
async function fillNow() {
  await type(host.querySelector('#create-client-bin')!, '123456789012')
  await fillRest()
}
async function fillRest() {
  await type(host.querySelector('#create-client-name')!, 'ТОО «Клиент»')
  await type(host.querySelector('[placeholder="Название услуги / товара"]')!, 'Услуга')
  const price = [...host.querySelectorAll('label')].find(l => l.textContent === 'Цена ₸')!.parentElement!.querySelector('input')!
  await type(price, '1000')
}
const invoices = () => h.inserts.filter(i => i.table === 'invoices')

beforeEach(() => {
  Object.assign(h, { profile: PRO, banks: [BANK], monthCount: 0, hangBanks: false, hangUser: false, release: [], userReplies: [], profileReplies: [] })
  h.inserts.length = 0; h.push.mockClear(); localStorage.clear(); sessionStorage.clear()
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 })))
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(async () => { vi.useRealTimers(); if (root) await act(async () => { root.unmount() }); document.body.innerHTML = '' })

describe('React #418: страница собрана заранее, в ней не должно быть сегодняшней даты', () => {
  it('первый рендер одинаков в день сборки и на следующий день', () => {
    vi.setSystemTime(new Date('2026-12-28T10:00:00+05:00'))
    const built = renderToString(createElement(CreateInvoice))
    vi.setSystemTime(new Date('2027-01-29T10:00:00+05:00'))
    // Не toBe: при падении vitest печатает всю страницу.
    expect(renderToString(createElement(CreateInvoice)) === built).toBe(true)
  })
  it('после загрузки дата в предпросмотре есть', async () => {
    await open()
    expect(host.querySelector('[data-preview-date]')?.textContent).toMatch(/\d{4}/)
  })
})

describe('Кнопка «Создать и скачать PDF»', () => {
  it('отвечает сразу, пока сервер думает, и два клика создают один счёт', async () => {
    await open()
    await fill()
    h.hangBanks = true
    await act(async () => { submit().click(); submit().click() })
    expect(submit().textContent).toContain('Создаём')
    expect(submit().disabled).toBe(true)
    await click(submit())
    h.hangBanks = false
    await act(async () => { h.release.forEach(f => f()) })
    await tick()
    expect(invoices()).toHaveLength(1)
    expect(invoices()[0].row.client_name).toBe('ТОО «Клиент»')
  })
  it('незаполненная форма: сообщение сразу, без ожидания сервера', async () => {
    await open()
    h.hangUser = true
    await click(submit())
    expect(document.querySelector('[role="dialog"]')).not.toBeNull()
    expect(invoices()).toHaveLength(0)
  })
  it('сервер молчит: через 15 секунд сообщение о связи, кнопка снова живая, счёта нет', async () => {
    await open()
    await fill()
    h.hangBanks = true
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await click(submit())
    await act(async () => { await vi.advanceTimersByTimeAsync(15_100) })
    vi.useRealTimers()
    expect(body()).toContain('Нет связи с сервером')
    expect(submit().disabled).toBe(false)
    expect(invoices()).toHaveLength(0)
    // Поздний ответ банка счёт уже не создаёт.
    await act(async () => { h.release.forEach(f => f()) })
    await tick()
    expect(invoices()).toHaveLength(0)
  })
})

describe('Связь пропала до создания счёта (ревью, create-1)', () => {
  const noUser = (error: unknown) => ({ data: { user: null }, error })
  it.each([
    ['запрос не дошёл', new AuthRetryableFetchError('Failed to fetch', 0)],
    ['сервер входа ответил 500', new AuthApiError('Internal Server Error', 500, undefined)],
  ])('%s: «Нет связи», а не «Войдите в систему»', async (_n, error) => {
    await open()
    await fill()
    h.userReplies = [noUser(error)]
    await click(submit())
    await tick()
    expect(body()).toContain('Нет связи с сервером')
    expect(body()).not.toContain('Войдите в систему')
    expect(invoices()).toHaveLength(0)
    expect(h.push).not.toHaveBeenCalled()
  })
  it.each([
    ['гость', new AuthSessionMissingError()],
    ['вход истёк', new AuthApiError('invalid JWT', 403, 'bad_jwt')],
  ])('%s: по-прежнему «Войдите в систему»', async (_n, error) => {
    await open()
    await fill()
    h.userReplies = [noUser(error)]
    await click(submit())
    await tick()
    expect(body()).toContain('Войдите в систему')
    expect(body()).not.toContain('Нет связи')
    expect(invoices()).toHaveLength(0)
  })
})

describe('Возврат на вкладку без связи', () => {
  const back = async (error: unknown) => {
    await open()
    await fill()
    h.userReplies = [{ data: { user: null }, error }]
    await act(async () => { window.dispatchEvent(new Event('focus')) })
    await tick()
  }
  it('связь пропала: остаёмся на странице, форма цела', async () => {
    await back(new AuthRetryableFetchError('Failed to fetch', 0))
    expect(h.push).not.toHaveBeenCalled()
    expect(host.querySelector<HTMLInputElement>('#create-client-name')!.value).toBe('ТОО «Клиент»')
    await click(submit())
    await tick()
    expect(invoices()).toHaveLength(1)
  })
  it.each([
    ['гость', new AuthSessionMissingError()],
    ['вход истёк', new AuthApiError('invalid JWT', 403, 'bad_jwt')],
  ])('%s: уводим на вход', async (_n, error) => {
    await back(error)
    expect(h.push).toHaveBeenCalledWith('/login')
  })
})

describe('Реквизиты проверяем по ответу сервера, а не по пустому профилю', () => {
  const failed = { data: null, error: { message: 'TypeError: Failed to fetch' } }
  const GO = 'Сначала заполните реквизиты компании'
  it('профиль не загрузился, потом связь есть: счёт создаётся', async () => {
    h.profileReplies = [failed]
    await open()
    await fill()
    await click(submit())
    await tick()
    expect(body()).not.toContain(GO)
    expect(h.push).not.toHaveBeenCalled()
    expect(invoices()).toHaveLength(1)
  })
  it('связи всё ещё нет: «Нет связи», со страницы не уводим', async () => {
    h.profileReplies = [failed, failed]
    await open()
    await fill()
    await click(submit())
    await tick()
    expect(body()).toContain('Нет связи с сервером')
    expect(body()).not.toContain(GO)
    expect(h.push).not.toHaveBeenCalled()
    expect(invoices()).toHaveLength(0)
  })
  it('реквизитов правда нет: прежнее сообщение и переход в реквизиты', async () => {
    h.profile = { ...PRO, company_name: null }
    await open()
    await fill()
    await click(submit())
    await tick()
    expect(body()).toContain(GO)
    await click([...document.querySelectorAll<HTMLElement>('[role="dialog"] button, [role="alertdialog"] button')].at(-1)!)
    await tick()
    expect(h.push).toHaveBeenCalledWith(expect.stringContaining('/profile/requisites'))
    expect(invoices()).toHaveLength(0)
  })
  it('ошибка запроса не стирает профиль, взятый из памяти браузера', async () => {
    cacheSet('profile_u1', PRO)
    h.profileReplies = [failed]
    await open()
    expect(host.textContent).not.toContain('Бесплатный тариф')
  })
})

describe('Срок оплаты стёрли: фразы со старой датой в примечании нет', () => {
  const issue = async () => { await click(submit()); await tick(); return invoices().at(-1)!.row }
  const due = () => host.querySelector<HTMLInputElement>('#create-due-date')!
  const phrase = (iso: string) => `Принимается оплата до ${formatDate(iso)}`
  const DRAFT: InvoiceDraft = {
    clientName: 'ТОО «Клиент»', clientBin: '123456789012', clientEmail: '', clientAddress: '', clientPhone: '',
    contractNumber: '', contractDate: '', noContract: false, dueDate: '', clientKnp: '890',
    note: 'Принимается оплата до 20 авг. 2026 г.', services: [{ name: 'Услуга', qty: 1, price: 1000, unit: 'шт', code: '', type: 'service' }],
  }
  it.each([['без стандартного примечания', undefined, null], ['со стандартным примечанием', 'Без НДС', 'Без НДС']])('%s', async (_n, standard, note) => {
    h.profile = { ...PRO, default_note: standard }
    await open()
    await fill()
    expect(body()).toContain('Принимается оплата до')
    await type(due(), '')
    expect(body()).not.toContain('Принимается оплата до')
    const row = await issue()
    expect([row.due_date, row.note]).toEqual([null, note])
  })
  it('срок вернули: фраза снова с ним', async () => {
    await open()
    await fill()
    await type(due(), '')
    await type(due(), '2027-03-05')
    expect(await issue()).toMatchObject({ due_date: '2027-03-05', note: phrase('2027-03-05') })
  })
  it('черновик без срока со старой фразой: примечание по сроку в форме', async () => {
    saveInvoiceDraft('u1', DRAFT)
    // Как в жизни: срок по умолчанию уже на экране, черновик приходит следующим ответом сервера.
    h.hangBanks = true
    await open()
    h.hangBanks = false
    await act(async () => { h.release.forEach(f => f()) })
    await tick()
    expect(body()).toContain('Продолжаем незаконченный счёт')
    const row = await issue()
    expect(row.due_date).toMatch(/^\d{4}-/)
    expect(row.note).toBe(phrase(row.due_date))
  })
  it('черновик со своим сроком: срок и фраза из него', async () => {
    saveInvoiceDraft('u1', { ...DRAFT, dueDate: '2027-03-05', note: phrase('2027-03-05') })
    await open()
    expect(await issue()).toMatchObject({ due_date: '2027-03-05', note: phrase('2027-03-05') })
  })
  it('черновик очистили: примечание по новому сроку, а не пустое', async () => {
    saveInvoiceDraft('u1', DRAFT)
    await open()
    await click([...host.querySelectorAll('button')].find(b => b.textContent === 'Очистить')!)
    await tick()
    await fill()
    const row = await issue()
    expect(row.note).toBe(phrase(row.due_date))
  })
  it('«Создать ещё» после стёртого срока: срок и фраза снова по умолчанию', async () => {
    await open()
    await fill()
    await type(due(), '')
    await issue()
    await click([...document.querySelectorAll('button')].find(b => /Создать ещё/.test(b.textContent ?? ''))!)
    await tick()
    await fill()
    const row = await issue()
    expect(row.due_date).toMatch(/^\d{4}-/)
    expect(row.note).toBe(phrase(row.due_date))
  })
})

describe('Поля формы', () => {
  it('у каждого поля есть подпись и id', async () => {
    await open()
    const bad = [...host.querySelectorAll<HTMLInputElement>('input, select, textarea')].filter(el => {
      const named = el.getAttribute('aria-label') || (el.id && host.querySelector(`label[for="${el.id}"]`)) || el.closest('label')
      return !named || !el.id
    })
    expect(bad.map(el => el.outerHTML.slice(0, 160))).toEqual([])
    const ids = [...host.querySelectorAll('[id]')].map(e => e.id)
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('Лимит Бесплатного исчерпан', () => {
  const note = () => host.querySelector('#create-limit-note')
  it('форма предупреждает сразу: вверху и над кнопкой, с датой и ссылкой на тарифы', async () => {
    Object.assign(h, { profile: FREE, monthCount: 3 })
    vi.setSystemTime(new Date('2026-12-29T10:00:00+05:00'))
    await open()
    const banner = host.querySelector('#create-limit-banner')!
    expect(banner.textContent).toContain('Лимит на этот месяц исчерпан: 3 из 3')
    expect(banner.textContent).toContain('01.01.2027')
    expect(note()?.textContent).toContain('Лимит на этот месяц исчерпан: 3 из 3')
    expect(submit().getAttribute('aria-describedby')).toBe('create-limit-note')
    // Кнопка не спрятана: правило лимита по-прежнему проверяет клик и база.
    expect(submit().disabled).toBe(false)
  })
  // Счётчик верен только для своего окна: полночь 31.12, конец пробного (ревью, create-3).
  const step = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }
  async function openAt(iso: string) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date(iso) })
    host = document.createElement('div')
    document.body.appendChild(host)
    root = createRoot(host)
    await act(async () => { root.render(createElement(CreateInvoice)) })
    for (let i = 0; i < 6; i++) await step(0)
  }
  it('Новый год по Алматы: плашка сама уходит, счётчик пересчитан за январь', async () => {
    Object.assign(h, { profile: FREE, monthCount: 3 })
    await openAt('2026-12-31T23:59:50+05:00')
    expect(note()?.textContent).toContain('3 из 3')
    h.monthCount = 0
    await step(15_000)
    expect(note()).toBeNull()
    expect(host.querySelector('#create-limit-banner')).toBeNull()
    expect(host.textContent).toContain('Осталось 3 счёта из 3 в этом месяце')
  })
  it('ноутбук спал в полночь: ни «01.02.2027», ни отправки на тарифы по старому счётчику', async () => {
    Object.assign(h, { profile: FREE, monthCount: 3 })
    await openAt('2026-12-31T23:50:00+05:00')
    vi.setSystemTime(new Date('2027-01-01T00:05:00+05:00'))
    await fillNow()
    expect(host.textContent).not.toContain('01.02.2027')
    expect(note()).toBeNull()
    await click(submit())
    for (let i = 0; i < 6; i++) await step(0)
    expect(h.push).not.toHaveBeenCalled()
    expect(invoices()).toHaveLength(1)
  })
  it('пробный с 5 счетами кончился при открытой вкладке: 3 бесплатных на месте', async () => {
    Object.assign(h, { profile: { ...FREE, trial_expires_at: '2026-12-29T10:00:00+05:00' }, monthCount: 5 })
    await openAt('2026-12-29T09:59:50+05:00')
    expect(host.textContent).toContain('осталось 5')
    h.monthCount = 0
    await step(15_000)
    expect(note()).toBeNull()
    expect(host.textContent).toContain('Осталось 3 счёта из 3 в этом месяце')
  })
  it('ещё есть счета или тариф платный: предупреждения нет', async () => {
    Object.assign(h, { profile: FREE, monthCount: 2 })
    await open()
    expect(host.textContent).toContain('Бесплатный тариф')
    expect(note()).toBeNull()
    expect(host.querySelector('#create-limit-banner')).toBeNull()
    await act(async () => { root.unmount() })
    host.remove()
    Object.assign(h, { profile: PRO, monthCount: 50 })
    await open()
    expect(note()).toBeNull()
  })
})
