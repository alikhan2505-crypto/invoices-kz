// @vitest-environment happy-dom
// Плашка «← Вернуться в …»: появляется и при клиентском переходе (router.push), а не
// только при полной загрузке страницы (находка qa 29.12.2026).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'

const nav = vi.hoisted(() => ({ pathname: '/' }))
vi.mock('next/navigation', () => ({ usePathname: () => nav.pathname }))
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))

import HandoffBanner from './HandoffBanner'

let host: HTMLElement
let root: Root
const settle = () => act(async () => { await new Promise(r => setTimeout(r, 5)) })
// Как router.push: сначала новый адрес, потом перерисовка с новым pathname.
async function go(url: string) {
  window.history.pushState({ __NA: true }, '', url)
  nav.pathname = window.location.pathname
  await act(async () => { root.render(createElement(HandoffBanner)) })
  await settle()
}
const link = () => document.querySelector<HTMLAnchorElement>('[role="status"] a')
const close = () => act(async () => { document.querySelector<HTMLButtonElement>('[role="status"] button')!.click() })

const BACK = '/ai-agent/setup?agent=a1&step=2&template=salon'
const toSalon = `/salon/new?from=aiAgent&back=${encodeURIComponent(BACK)}`

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  sessionStorage.clear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(async () => { vi.restoreAllMocks(); await act(async () => root.unmount()); host.remove() })

describe('клиентский переход', () => {
  it('плашка появляется, адрес чистится, остальные параметры и якорь остаются', async () => {
    await go('/ai-agent/setup?agent=a1&step=2')
    expect(link()).toBeNull()
    await go(`${toSalon}&x=1#top`)
    expect(link()?.getAttribute('href')).toBe(BACK)
    expect(window.location.pathname + window.location.search + window.location.hash).toBe('/salon/new?x=1#top')
  })
  it('едет дальше: после создания планировщика календарь открывается с той же плашкой', async () => {
    await go('/ai-agent/setup?agent=a1&step=2')
    await go(toSalon)
    await go('/planner/qa-salon')
    expect(link()?.getAttribute('href')).toBe(BACK)
  })
  it('хранилище недоступно: плашка всё равно появляется и едет дальше', async () => {
    const blocked = () => { throw new Error('SecurityError') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
    await go('/ai-agent/setup')
    await go(toSalon)
    await go('/planner/qa-salon')
    expect(link()?.getAttribute('href')).toBe(BACK)
    await close()
    await go('/salon')
    expect(link()).toBeNull()
  })
  it('без from и back плашки нет', async () => {
    await go('/ai-agent/setup')
    await go('/salon/new')
    await go('/planner/qa-salon')
    expect(link()).toBeNull()
  })
  it('чужой адрес возврата не принимается', async () => {
    await go('/ai-agent/setup')
    await go('/salon/new?from=aiAgent&back=//evil.com')
    expect(link()).toBeNull()
    expect(sessionStorage.getItem('product_handoff')).toBeNull()
  })
})

describe('полная загрузка', () => {
  it('как раньше: из адреса, потом из памяти вкладки', async () => {
    await go(toSalon)
    expect(link()?.getAttribute('href')).toBe(BACK)
    expect(window.location.search).toBe('')
    await act(async () => root.unmount())
    root = createRoot(host)
    await go('/planner/qa-salon')
    expect(link()?.getAttribute('href')).toBe(BACK)
  })
})

describe('плашка уходит', () => {
  it('вернулся в раздел, откуда пришёл: плашки нет и дальше она не всплывает', async () => {
    await go(toSalon)
    await go(BACK)
    expect(link()).toBeNull()
    await go('/salon')
    expect(link()).toBeNull()
  })
  it('закрытая крестиком не возвращается ни на следующей странице, ни с тем же адресом в redirect', async () => {
    await go(toSalon)
    await close()
    expect(link()).toBeNull()
    await go('/planner/qa-salon')
    expect(link()).toBeNull()
    await go(toSalon)
    expect(link()).toBeNull()
    expect(window.location.search).toBe('')
  })
  it('закрыл, вернулся к агенту и снова нажал ссылку: это новый приход, плашка есть', async () => {
    await go(toSalon)
    await close()
    await go(BACK)
    await go(toSalon)
    expect(link()?.getAttribute('href')).toBe(BACK)
  })
})
