// @vitest-environment happy-dom
// Вход в планировщик на самом телефоне (№ 58): свой же QR не отсканировать, поэтому кнопка кабинета есть всегда.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let token: string | null = null
vi.mock('next/navigation', () => ({ useParams: () => ({ slug: 'salon' }) }))
vi.mock('@/lib/supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) } } }))
vi.mock('qrcode', () => ({ default: { toDataURL: async () => 'data:image/png;base64,AA==' } }))
vi.mock('@/app/planner/[slug]/planner-form.css', () => ({}))

import PlannerPage from '@/app/planner/[slug]/page'

const HINT = 'Вы уже вошли в invoices.kz на этом устройстве.'
const NOT_YOURS = 'Этот планировщик принадлежит другому аккаунту'
const FAILED = 'Не удалось начать вход'
let plannerCookie: boolean
let cabinet: number | 'offline'
let calls: { url: string; auth: string | null }[]
let root: Root | null
let host: HTMLDivElement
const assign = vi.fn()
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status })
const text = () => document.body.textContent || ''
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0)) })
const button = () => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Войти через кабинет invoices.kz')!
const cabinetCalls = () => calls.filter((c) => c.url === '/api/planner/session/cabinet')

async function open(search = '') {
  history.replaceState(null, '', `/planner/salon${search}`)
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root!.render(createElement(PlannerPage)) })
  await settle()
}
async function close() {
  if (!root) return
  await act(async () => { root!.unmount() })
  root = null
  host.remove()
}
async function press() {
  await act(async () => { button().click() })
  await settle()
}

beforeEach(() => {
  token = null; plannerCookie = false; cabinet = 200; calls = []
  localStorage.clear()
  assign.mockReset()
  vi.spyOn(window.location, 'assign').mockImplementation(assign)
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, auth: new Headers(init?.headers).get('Authorization') })
    if (url === '/api/planner/session') return plannerCookie ? json(200, { salonName: 'Красавицы' }) : json(401, {})
    if (url === '/api/planner/login/init') return json(200, { code: 'X', botUsername: 'bot' })
    if (url === '/api/planner/session/cabinet') {
      if (cabinet === 'offline') throw new TypeError('Failed to fetch')
      if (cabinet === 200) plannerCookie = true
      return json(cabinet, {})
    }
    return json(200, { status: 'pending', bookings: [], drafts: [], services: [], masters: [], masterCategories: [], serviceMinutes: {}, servicePrices: {} })
  }))
})
afterEach(async () => {
  await close()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('экран входа в планировщик', () => {
  it('без входа в кабинет кнопка есть и ведёт на /login с возвратом сюда же', async () => {
    await open()
    expect(text()).toContain('Вход в планировщик')
    expect(text()).not.toContain(HINT)
    await press()
    expect(assign).toHaveBeenCalledWith('/login?next=%2Fplanner%2Fsalon')
    expect(cabinetCalls()).toHaveLength(0)
  })

  it('вход есть: подсказка видна, сам без кнопки не входит, кнопка открывает планировщик', async () => {
    token = 'T'
    await open()
    expect(text()).toContain(HINT)
    expect(cabinetCalls()).toHaveLength(0)
    await press()
    expect(cabinetCalls()).toEqual([{ url: '/api/planner/session/cabinet', auth: 'Bearer T' }])
    expect(text()).toContain('Красавицы')
    expect(assign).not.toHaveBeenCalled()
  })

  it('токен устарел: кнопка ведёт на /login, а не показывает тупик', async () => {
    token = 'OLD'; cabinet = 401
    await open()
    await press()
    expect(assign).toHaveBeenCalledWith('/login?next=%2Fplanner%2Fsalon')
    expect(text()).not.toContain(FAILED)
  })

  it('чужой салон по кнопке: ошибка, на /login не уводит', async () => {
    token = 'T'; cabinet = 404
    await open()
    await press()
    expect(text()).toContain(NOT_YOURS)
    expect(assign).not.toHaveBeenCalled()
  })

  it('нет связи: ошибка видна, кнопка остаётся', async () => {
    token = 'T'; cabinet = 'offline'
    await open()
    await press()
    expect(text()).toContain(FAILED)
    expect(button()).toBeTruthy()
  })
})

describe('возврат с /login', () => {
  it('планировщик открывается сам, метка из адреса убрана, второй раз не срабатывает', async () => {
    token = 'T'
    await open('?from=login')
    expect(text()).toContain('Красавицы')
    expect(cabinetCalls()).toHaveLength(1)
    expect(location.pathname + location.search).toBe('/planner/salon')
    await close()
    plannerCookie = false
    await open(location.search)
    expect(cabinetCalls()).toHaveLength(1)
    expect(text()).toContain('Вход в планировщик')
  })

  it.each([[404, NOT_YOURS], [401, FAILED], [500, FAILED], ['offline', FAILED]] as const)('отказ %s: одна попытка, ошибка и QR, без зацикливания', async (status, message) => {
    token = 'T'; cabinet = status
    await open('?from=login')
    expect(cabinetCalls()).toHaveLength(1)
    expect(text()).toContain(message)
    expect(document.querySelector('img[alt="QR для входа в планировщик"]')).toBeTruthy()
    expect(button()).toBeTruthy()
    expect(assign).not.toHaveBeenCalled()
  })

  it('после 401 кнопка снова ведёт на /login', async () => {
    token = 'T'; cabinet = 401
    await open('?from=login')
    expect(text()).not.toContain(HINT)
    await press()
    expect(cabinetCalls()).toHaveLength(1)
    expect(assign).toHaveBeenCalledOnce()
  })

  it('метка без входа (чужая ссылка): обычный экран, запроса нет', async () => {
    await open('?from=login')
    expect(cabinetCalls()).toHaveLength(0)
    expect(text()).toContain('Вход в планировщик')
  })

  it('ошибка на языке планировщика', async () => {
    localStorage.setItem('planner_lang', 'kk')
    token = 'T'; cabinet = 404
    await open('?from=login')
    expect(text()).toContain('Бұл жоспарлағыш басқа аккаунтқа тиесілі')
  })
})
