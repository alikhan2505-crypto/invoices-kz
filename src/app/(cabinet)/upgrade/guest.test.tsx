// @vitest-environment happy-dom
// № 37 (qa 28.12.2026): гость на /upgrade жал «Подключить», запрос уходил с пустым userId, сервер отвечал 400
// и человек видел «Ошибка». Теперь гость уходит на вход, а после входа возвращается сюда с тем же тарифом и периодом.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act, type Ref } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MotionGlobalConfig } from 'framer-motion'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
MotionGlobalConfig.skipAnimations = true

const h = vi.hoisted(() => ({
  user: null as null | { id: string },
  // Пока true, getUser не отвечает: страница ещё не знает, кто перед ней.
  hang: false,
  push: vi.fn(),
  choose: vi.fn(() => false),
}))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: h.push, back: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/upgrade',
}))
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))
vi.mock('framer-motion', async (orig) => ({ ...(await orig<typeof import('framer-motion')>()), useReducedMotion: () => true }))
vi.mock('@/lib/tools-i18n/toolEvents', async (orig) => ({ ...(await orig<typeof import('@/lib/tools-i18n/toolEvents')>()), logToolEvent: () => {} }))
vi.mock('./CardPayment', async () => {
  const { useImperativeHandle } = await import('react')
  function CardPayment({ ref }: { ref?: Ref<{ choose: () => boolean }> }) {
    useImperativeHandle(ref, () => ({ choose: h.choose }))
    return null
  }
  return { default: CardPayment }
})
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: () => h.hang ? new Promise(() => {}) : Promise.resolve({ data: { user: h.user } }),
      getSession: async () => ({ data: { session: h.user ? { access_token: 't', user: h.user } : null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: () => {
      const q: object = new Proxy({}, {
        get: (_t, key) => key === 'single' || key === 'maybeSingle'
          ? async () => ({ data: { id: 'u1', plan: 'free', plan_expires_at: null }, error: null })
          : () => q,
      })
      return q
    },
  },
}))

import Upgrade from './page'
import { pendingUpgradeFromSearch } from '@/lib/pendingUpgrade'
import { postLoginRedirectFromSearch } from '@/lib/postLoginRedirect'

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>(async () => new Response('{}', { status: 404 }))
const payments = () => fetchMock.mock.calls.filter(([url]) => String(url).startsWith('/api/payment/create'))

let root: Root
let host: HTMLDivElement
const settle = async () => { for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
async function open(user: null | { id: string }) {
  h.user = user
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(Upgrade)) })
  await settle()
}
const button = (re: RegExp, within: ParentNode = document) => [...within.querySelectorAll('button')].find(b => re.test(b.textContent ?? ''))!
const click = async (b: HTMLElement) => { await act(async () => { b.click() }); await settle() }
const connect = (plan: 'basic' | 'pro') => button(/Подключить/, document.getElementById(`plan-${plan}`)!)

beforeEach(() => {
  h.push.mockClear(); h.choose.mockClear(); h.hang = false; fetchMock.mockClear()
  vi.stubGlobal('fetch', fetchMock)
  Element.prototype.scrollIntoView = vi.fn()
})
afterEach(async () => { await act(async () => { root.unmount() }); host.remove() })

describe('гость на /upgrade', () => {
  it.each([['basic', 'monthly'], ['pro', 'annual']] as const)('«Подключить» %s, %s: на вход с возвратом, платёж не создаётся', async (plan, period) => {
    await open(null)
    if (period === 'annual') await click(button(/^Год/))
    await click(connect(plan))
    expect(h.push).toHaveBeenCalledTimes(1)
    const url = new URL(h.push.mock.calls[0][0], 'https://invoices.kz')
    expect(url.origin + url.pathname).toBe('https://invoices.kz/login')
    // Те же функции, которыми /login читает адрес: выбор и страница возврата доедут.
    expect(pendingUpgradeFromSearch(url.search)).toEqual({ plan, period })
    expect(postLoginRedirectFromSearch(url.search)).toBe('/upgrade')
    expect(payments()).toHaveLength(0)
    expect(h.choose).not.toHaveBeenCalled()
    expect(document.body.textContent).not.toContain('Ошибка')
  })

  it('«Текущий» у «Бесплатно» не показан', async () => {
    await open(null)
    expect(document.body.textContent).toContain('Бесплатно')
    expect(document.body.textContent).not.toContain('Текущий')
  })
})

describe('вошедший на /upgrade: как раньше', () => {
  it('бесплатный тариф помечен «Текущий», «Подключить» создаёт платёж', async () => {
    await open({ id: 'u1' })
    expect(document.body.textContent).toContain('Текущий')
    await click(connect('basic'))
    expect(h.push).not.toHaveBeenCalled()
    expect(payments()).toHaveLength(1)
    expect(JSON.parse(String(payments()[0][1]?.body))).toMatchObject({ userId: 'u1', plan: 'basic', period: 'monthly' })
  })

  it('нажал раньше, чем страница узнала его: на вход не отправляем', async () => {
    h.hang = true
    await open({ id: 'u1' })
    await click(connect('basic'))
    expect(h.push).not.toHaveBeenCalled()
  })
})
