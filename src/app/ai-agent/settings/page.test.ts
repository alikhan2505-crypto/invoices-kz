// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars -- заглушки модулей */
// Настройки агента: находки qa 29.12.2026 про черновик мастера и агента салона.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement } from 'react'
import { byText, click, json, mountPage, pageText, unmountPage, waitFor } from '@/lib/kaspiShop/pageTestKit'
import { aiAgentFormsDict } from '@/lib/i18n/aiAgentForms'
import { aiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'

const h = vi.hoisted(() => ({ router: { push: vi.fn(), replace: vi.fn() }, pro: true, sdk: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => h.router, usePathname: () => '/ai-agent/settings' }))
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _p, ...rest }: any) => createElement('a', { href, ...rest }, children) }))
vi.mock('framer-motion', () => ({
  motion: new Proxy({}, { get: (_t, tag: string) => ({ initial: _i, animate: _a, exit: _e, transition: _tr, variants: _v, layoutId: _l, ...p }: any) => createElement(tag, p) }),
  AnimatePresence: ({ children }: any) => children,
  useReducedMotion: () => true,
}))
vi.mock('@/lib/supabase', () => {
  const q: any = { select: () => q, eq: () => q, single: async () => ({ data: { plan: h.pro ? 'pro' : 'free', plan_expires_at: new Date(Date.now() + 86_400_000).toISOString() } }), maybeSingle: async () => ({ data: null }) }
  return { supabase: { auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }), getSession: async () => ({ data: { session: { access_token: 'tok', user: { id: 'u1' } } } }) }, from: () => q } }
})
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))
vi.mock('@/components/SiteNav', () => ({ default: () => null }))
vi.mock('@/components/DesktopShell', () => ({ default: ({ children }: any) => children }))
vi.mock('@/components/BrandLoader', () => ({ default: () => createElement('div', null, 'loading') }))
vi.mock('@/components/aiAgent/ChannelCards', () => ({ default: () => null, ChannelCard: () => null, StatusChip: () => null, ApiIcon: () => null, ensureFacebookSdk: h.sdk }))
vi.mock('@/components/aiAgent/WhatsAppUsage', () => ({ default: () => null }))
vi.mock('@/components/aiAgent/TestChatPanel', () => ({ default: () => null }))
vi.mock('@/components/aiAgent/FlowBuilder', () => ({ default: () => null }))

import SettingsPage from './page'

const tf = aiAgentFormsDict.ru
const s = aiAgentSetupDict.ru
let agent: Record<string, any>
let connections: { channel: string; status: string }[]
let wizard: boolean

beforeEach(() => {
  for (const f of [h.router.push, h.router.replace, h.sdk]) f.mockReset()
  h.pro = true
  wizard = true
  connections = []
  agent = { id: 'a1', name: 'QA', tone: 'friendly', goal: 'answer_questions', collectFields: ['name'], businessDescription: '', status: 'training', isEnabled: false, isDraft: true, launchedAt: null, salonLinked: false }
  window.history.replaceState({}, '', '/ai-agent/settings?agent=a1')
  globalThis.fetch = vi.fn(async (input: any) => {
    const url = String(input)
    if (url.startsWith('/api/ai-agent/settings')) return json(200, { wizard, agent, connections, kaspiShops: [] })
    if (url === '/api/kaspi-shop/connections') return json(200, { connections: [] })
    return json(200, {})
  }) as any
})
afterEach(async () => { await unmountPage(); vi.restoreAllMocks() })
const open = async () => { await mountPage(SettingsPage); await waitFor(() => !pageText().includes('loading')) }

describe('P2-4: «Агент на обучении»', () => {
  it('ни разу не запущен: только «Агент ещё не запущен»', async () => {
    await open()
    expect(pageText()).toContain(s.draftNotice)
    expect(pageText()).not.toContain(tf.trainingTitle)
  })
  it('запущен: как раньше', async () => {
    Object.assign(agent, { isDraft: false, isEnabled: true, launchedAt: '2026-12-01' })
    await open()
    expect(pageText()).toContain(tf.trainingTitle)
  })
  it('старый агент без отметки о запуске, включён и с каналом: отвечает, плашка есть', async () => {
    // Сервер считает его запущенным (isDraftAgent), isDraft приходит false.
    Object.assign(agent, { isDraft: false, isEnabled: true })
    connections = [{ channel: 'telegram', status: 'active' }]
    await open()
    expect(pageText()).toContain(tf.trainingTitle)
  })
  it('канал подключили на этой же странице включённому агенту: плашка нужна сразу', async () => {
    Object.assign(agent, { isEnabled: true })
    connections = [{ channel: 'telegram', status: 'active' }]
    await open()
    expect(pageText()).toContain(tf.trainingTitle)
  })
})

describe('P3-9: «Промптинг» агента салона', () => {
  const prompting = async () => { await open(); await click(byText('[role="tab"]', 'Промптинг')) }
  it('связан с салоном: Kaspi Shop не советуем, кому бы ни был открыт мастер', async () => {
    agent.salonLinked = true
    wizard = false
    await prompting()
    expect(pageText()).toContain(tf.promptPreviewTitle)
    expect(pageText()).not.toContain(tf.connectShopTitle)
  })
  it('не салон: совет на месте', async () => {
    await prompting()
    expect(pageText()).toContain(tf.connectShopTitle)
  })
})

describe('P3-6: Meta SDK', () => {
  it('без Про не грузится, с Про грузится', async () => {
    h.pro = false
    await open()
    expect(h.sdk).not.toHaveBeenCalled()
    await unmountPage()
    h.pro = true
    await open()
    expect(h.sdk).toHaveBeenCalled()
  })
})
