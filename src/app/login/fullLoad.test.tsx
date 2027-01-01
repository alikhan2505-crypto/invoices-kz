// @vitest-environment happy-dom
// После входа страница уходит полной загрузкой (№ 68): внутренний переход сохранял бы увеличение Safari на iPhone.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'

;(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true
const h = vi.hoisted(() => ({ soft: vi.fn(), verifyOtp: vi.fn() }))
vi.mock('next/navigation', () => { const router = { replace: h.soft, push: h.soft }; return { useRouter: () => router } })
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru', setLang: () => {} }) }))
vi.mock('@/lib/tools-i18n/toolEvents', () => ({ logToolEvent: vi.fn() }))
vi.mock('@/components/TurnstileWidget', () => ({ TurnstileWidget: ({ onToken }: { onToken?: (t: string) => void }) => { void onToken; return null } }))
vi.mock('@/lib/supabase', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: null } }), signInWithOtp: async () => ({ error: null }), verifyOtp: h.verifyOtp } },
}))

import Login from './page'

let root: Root
let host: HTMLDivElement
const leave = vi.fn()
const settle = () => act(async () => { for (let i = 0; i < 20; i++) await new Promise(r => setTimeout(r, 20)) })
async function type(el: HTMLInputElement, v: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const codeInput = () => document.querySelector<HTMLInputElement>('#login-code')!

beforeEach(async () => {
  vi.stubEnv('NEXT_PUBLIC_TURNSTILE_SITE_KEY', '')
  localStorage.clear()
  h.soft.mockReset(); h.verifyOtp.mockReset(); leave.mockReset()
  history.replaceState(null, '', '/login?next=%2Fplanner%2Fsalon')
  vi.spyOn(window.location, 'replace').mockImplementation(leave)
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')))
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(Login)) })
  await settle()
  await type(document.querySelector<HTMLInputElement>('input[type="email"]')!, 'a@example.kz')
  await act(async () => { [...document.querySelectorAll('button')].find(b => /ссылк|письм|Получить|Отправить/i.test(b.textContent || ''))!.click() })
  await settle()
  codeInput().focus()
})
afterEach(async () => {
  await act(async () => { root.unmount() })
  host.remove()
  vi.restoreAllMocks(); vi.unstubAllGlobals(); vi.unstubAllEnvs()
})

describe('вход по коду из письма', () => {
  it('верный код: фокус снят, /auth/callback открыт полной загрузкой, кнопка до ухода занята', async () => {
    h.verifyOtp.mockResolvedValue({ error: null })
    await type(codeInput(), '12345678')
    await settle()
    expect(leave).toHaveBeenCalledExactlyOnceWith('/auth/callback')
    expect(h.soft).not.toHaveBeenCalled()
    expect(document.activeElement).not.toBe(codeInput())
    expect(codeInput().readOnly).toBe(true)
  })
  it('неверный код: остаёмся, поле снова доступно', async () => {
    h.verifyOtp.mockResolvedValue({ error: { message: 'x' } })
    await type(codeInput(), '12345678')
    await settle()
    expect(leave).not.toHaveBeenCalled()
    expect(codeInput().readOnly).toBe(false)
    expect(document.querySelector('[role="alert"]')).toBeTruthy()
  })
})
