// @vitest-environment happy-dom
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars -- заглушки модулей */
// Мастер агента целиком на подменённом API: находки qa 29.12.2026 (отчёт
// 2026-12-29-agent-templates). Сети, базы и платных ответов здесь нет.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { act, createElement } from 'react'
import { byText, click, json, mountPage, pageText, unmountPage, waitFor } from '@/lib/kaspiShop/pageTestKit'
import { aiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import { withoutHours } from '@/lib/aiAgent/businessProfile'

const h = vi.hoisted(() => ({
  router: { push: vi.fn(), replace: vi.fn(), back: vi.fn() },
  user: 'u1', plan: 'pro' as string | null, sdk: vi.fn(), titles: [] as unknown[],
}))
vi.mock('next/navigation', () => ({ useRouter: () => h.router, usePathname: () => '/ai-agent/setup' }))
vi.mock('next/link', () => ({ default: ({ href, children, prefetch: _p, ...rest }: any) => createElement('a', { href, ...rest }, children) }))
vi.mock('framer-motion', () => ({
  motion: new Proxy({}, { get: (_t, tag: string) => ({ initial: _i, animate: _a, exit: _e, transition: _tr, ...p }: any) => createElement(tag, p) }),
  AnimatePresence: ({ children }: any) => children,
  useReducedMotion: () => true,
}))
vi.mock('@/lib/supabase', () => {
  const q: any = {
    select: () => q, eq: () => q,
    single: async () => ({ data: h.plan ? { plan: h.plan, plan_expires_at: new Date(Date.now() + 86_400_000).toISOString() } : { plan: 'free' } }),
    maybeSingle: async () => ({ data: null }),
  }
  return {
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: { id: h.user } } }),
        getSession: async () => ({ data: { session: { access_token: 'tok', user: { id: h.user } } } }),
        signOut: async () => ({ error: null }),
      },
      from: () => q,
    },
  }
})
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))
vi.mock('@/components/SiteNav', () => ({ default: () => null }))
vi.mock('@/components/DesktopShell', () => ({ default: ({ children }: any) => children }))
vi.mock('@/components/BrandLoader', () => ({ default: () => createElement('div', null, 'loading') }))
vi.mock('@/components/aiAgent/ChannelCards', () => ({ default: () => null, WarnIcon: () => null, ensureFacebookSdk: h.sdk }))
vi.mock('@/components/aiAgent/WhatsAppUsage', () => ({ default: () => null, NAV_WARNING: 'red' }))
vi.mock('@/components/aiAgent/TestChatPanel', () => ({ default: ({ suggestions }: any) => createElement('ul', { 'data-suggestions': '' }, suggestions.map((x: string) => createElement('li', { key: x }, x))) }))

import SetupWizard from './SetupWizard'

const s = aiAgentSetupDict.ru
const LONG = 'Ремонтируем стиральные машины на дому. Выезд 3000 тенге, ремонт от 10000 тенге. Гарантия 6 месяцев.'
const SALON = { name: 'QA Салон', phone: '+77763555177', address: 'Алматы, Абая 10', hours: '10:00-20:00', services: 2, masters: 1 }

// Сервер: один черновик, сохранение и привязка меняют его, как настоящий маршрут.
let srv: { agent: Record<string, any>; salon: typeof SALON | null; offline: boolean; fail: boolean; failLoad: boolean; posts: any[] }
const other = { template: 'other', salonLinked: false }

function serve() {
  globalThis.fetch = vi.fn(async (input: any, init?: RequestInit) => {
    const url = String(input)
    if (srv.offline) throw new TypeError('Failed to fetch')
    if (url.startsWith('/api/ai-agent/wallet')) return json(200, { balance: 0 })
    if (url === '/api/ai-agent/agents') return json(200, { wizard: true, agents: [{ id: 'a1', name: srv.agent.name, isDraft: true, template: srv.agent.template === 'services' ? 'services' : null }] })
    if (url === '/api/ai-agent/settings' && init?.method === 'POST') {
      const body = JSON.parse(String(init.body))
      srv.posts.push(body)
      if (srv.fail) return json(500, { error: 'boom' })
      // Привязка салона с часами убирает строку часов из описания, как saveDraft.
      if (body.draft && body.template === 'salon' && srv.salon?.hours && !srv.agent.salonLinked) srv.agent.businessDescription = withoutHours(srv.agent.businessDescription)
      if (body.draft) Object.assign(srv.agent, body.template === 'salon' ? { template: srv.salon ? 'salon' : null, salonLinked: !!srv.salon } : { template: body.template, salonLinked: false })
      else Object.assign(srv.agent, { name: body.name, businessDescription: body.businessDescription })
      return json(200, { agent: { id: 'a1' } })
    }
    if (url.startsWith('/api/ai-agent/settings?agentId=a1') && srv.failLoad) return json(500, { error: 'boom' })
    if (url.startsWith('/api/ai-agent/settings?agentId=a1')) return json(200, {
      wizard: true, agent: { ...srv.agent }, connections: [], kaspiShops: [], salon: srv.salon,
      prefill: { companyName: 'ТОО «Тест Pro»', phone: '87010000000', requisites: 'ready' },
    })
    return json(404, { error: `unexpected ${url}` })
  }) as any
}

async function open(qs: string) {
  window.history.replaceState({}, '', `/ai-agent/setup${qs}`)
  await mountPage(SetupWizard)
  await waitFor(() => !pageText().includes('loading'))
}
const reload = async (qs = window.location.search) => { await unmountPage(); await open(qs) }
const field = (label: string) => byText('label', label)!.querySelector('input, textarea') as HTMLInputElement
async function type(label: string, value: string) {
  const el = field(label)
  const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const button = (label: string) => (Array.from(document.querySelectorAll('button')).find(b => b.textContent === label) ?? null) as HTMLButtonElement | null
const step = () => new URLSearchParams(window.location.search).get('step')

beforeEach(() => {
  sessionStorage.clear(); localStorage.clear()
  h.user = 'u1'; h.plan = 'pro'
  for (const f of [h.router.push, h.router.replace, h.sdk]) f.mockReset()
  srv = { agent: { id: 'a1', name: 'ТОО «Тест Pro»', tone: 'friendly', goal: 'answer_questions', collectFields: ['name', 'phone'], businessDescription: '', isEnabled: false, isDraft: true, launchedAt: null, ...other }, salon: null, offline: false, fail: false, failLoad: false, posts: [] }
  serve()
})
afterEach(async () => { await unmountPage(); vi.restoreAllMocks() })

describe('P2-3: набранное на шаге 2 без «Дальше»', () => {
  it('переживает перезагрузку, «Дальше» стирает копию', async () => {
    await open('?agent=a1&step=2')
    await type(s.addressLabel, 'Абая 1')
    await type(s.descLabel, LONG)
    await reload()
    expect(field(s.addressLabel).value).toBe('Абая 1')
    expect(field(s.descLabel).value).toBe(LONG)
    expect(srv.posts).toHaveLength(0)
    await click(button(s.next))
    expect(step()).toBe('3')
    expect(srv.agent.businessDescription).toContain('Абая 1')
    expect(sessionStorage.length).toBe(0)
  })
  it('возврат из списка агентов открывает шаг 2 с набранным, даже если описание уже сохраняли', async () => {
    srv.agent.businessDescription = LONG
    await open('?agent=a1&step=2')
    await type(s.hoursLabel, '9-18')
    await reload('?agent=a1')
    expect(step()).toBe('2')
    expect(field(s.hoursLabel).value).toBe('9-18')
  })
  it('в базе новее: чужая вкладка сохранила описание, старая копия его не затирает', async () => {
    await open('?agent=a1&step=2')
    await type(s.descLabel, 'Старый текст')
    srv.agent.businessDescription = LONG
    await reload('?agent=a1&step=2')
    expect(field(s.descLabel).value).toBe(LONG)
    expect(sessionStorage.length).toBe(0)
  })
  it('другой человек в той же вкладке набранного не видит', async () => {
    await open('?agent=a1&step=2')
    await type(s.addressLabel, 'Абая 1')
    h.user = 'u2'
    await reload()
    expect(field(s.addressLabel).value).toBe('')
    expect(sessionStorage.length).toBe(0)
  })
  it('не сохранилось: набранное и на экране, и в памяти вкладки', async () => {
    await open('?agent=a1&step=2')
    await type(s.descLabel, LONG)
    srv.fail = true
    await click(button(s.next))
    expect(pageText()).toContain(s.saveError)
    srv.fail = false
    await reload()
    expect(field(s.descLabel).value).toBe(LONG)
  })
  it('хранилище недоступно: мастер работает', async () => {
    const blocked = () => { throw new Error('SecurityError') }
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked)
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked)
    await open('?agent=a1&step=2')
    await type(s.descLabel, LONG)
    await click(button(s.next))
    expect(step()).toBe('3')
  })
})

describe('№ 38: на шаге 2 видно шаблон, «Изменить» ведёт к карточкам', () => {
  it('набранное без «Дальше» переживает «Изменить» и выбор другой карточки', async () => {
    await open('?agent=a1&step=2')
    await type(s.addressLabel, 'Абая 1')
    await type(s.descLabel, LONG)
    await click(button(s.templateChange))
    expect(step()).toBe('1')
    expect(document.activeElement?.textContent).toBe(s.businessTitle)
    expect(document.querySelector('[data-template="other"]')!.getAttribute('aria-pressed')).toBe('true')
    expect(srv.posts).toHaveLength(0)
    await click(document.querySelector('[data-template="services"]'))
    expect(step()).toBe('2')
    expect(pageText()).toContain(`${s.templateLabel}: ${s.templates.services.title}`)
    expect(field(s.addressLabel).value).toBe('Абая 1')
    expect(field(s.descLabel).value).toBe(LONG)
  })
  it('ссылка с /salon сразу открывает шаг 2: шаблон назван, путь к карточкам есть', async () => {
    srv.agent.template = 'services'
    await open('?template=salon')
    expect(step()).toBe('2')
    expect(pageText()).toContain(s.noSalonTitle)
    expect(pageText()).toContain(`${s.templateLabel}: ${s.templates.salon.title}`)
    await click(button(s.templateChange))
    expect(step()).toBe('1')
    expect(document.querySelectorAll('[data-template]')).toHaveLength(4)
  })
  it('черновик из списка, шаблон по полям не узнать: не выдумываем, «Выбрать» ведёт к карточкам', async () => {
    srv.agent.template = null
    await open('?agent=a1')
    expect(step()).toBe('2')
    expect(field(s.descLabel)).toBeTruthy()
    expect(pageText()).toContain(`${s.templateLabel}: ${s.templateNone}`)
    await click(button(s.templateChoose))
    expect(step()).toBe('1')
    expect(document.querySelectorAll('[data-template]')).toHaveLength(4)
    expect(document.querySelector('[data-template][aria-pressed="true"]')).toBeNull()
  })
  it('«Салон» и обратно: часы, которые убрала привязка, не считаются сохранёнными', async () => {
    srv.salon = SALON
    srv.agent.template = 'services'
    await open('?agent=a1&step=2')
    await type(s.hoursLabel, '9-18')
    await type(s.descLabel, LONG)
    await click(button(s.next))
    expect(srv.agent.businessDescription).toContain('9-18')
    await click(button(s.back))
    for (const key of ['salon', 'services']) {
      await click(button(s.templateChange))
      await click(document.querySelector(`[data-template="${key}"]`))
    }
    expect(srv.agent.businessDescription).not.toContain('9-18')
    expect(field(s.hoursLabel).value).toBe('9-18')
    await reload('?agent=a1')
    expect(step()).toBe('2')
    expect(field(s.hoursLabel).value).toBe('9-18')
    await click(button(s.next))
    expect(srv.agent.businessDescription).toContain('9-18')
    expect(sessionStorage.length).toBe(0)
  })
  it('смена карточки без правок лишней копии не оставляет', async () => {
    srv.agent.template = 'services'
    await open('?agent=a1&step=2')
    // Из базы адрес вернётся без лишних пробелов: это не правка владельца.
    await type(s.addressLabel, 'Абая  1 ')
    await type(s.descLabel, LONG)
    await click(button(s.next))
    await click(button(s.back))
    await click(button(s.templateChange))
    await click(document.querySelector('[data-template="shop"]'))
    expect(sessionStorage.length).toBe(0)
  })
  it('шаблон записан, а загрузка упала: адрес уже про новый шаблон', async () => {
    for (const [from, to, qs] of [[null, 'services', '&template=salon'], ['services', 'salon', '']] as const) {
      srv.agent.template = from
      srv.failLoad = false
      await reload(`?agent=a1&step=2${qs}`)
      await click(button(s.templateChange))
      srv.failLoad = true
      await click(document.querySelector(`[data-template="${to}"]`))
      expect(document.querySelector('[data-template]'), to).toBeNull()
      srv.failLoad = false
      await reload()
      expect(step(), to).toBe('1')
      expect(document.querySelector('[data-template][aria-pressed="true"]')?.getAttribute('data-template'), to).toBe(to)
      await unmountPage()
    }
  })
  it('карточка «Услуги» называет примеры', () => {
    expect(s.templates.services.text).toBe('СТО, ремонт, клининг и другие услуги. Рассказывает об услугах и собирает заявки: имя, телефон и задачу клиента.')
  })
})

describe('P2-2: возврат после создания планировщика', () => {
  it('тот же черновик, тот же шаг и предложение связать, а не привязка молча', async () => {
    srv.salon = SALON
    srv.agent.template = null
    await open('?agent=a1&step=2&template=salon')
    expect(srv.posts).toHaveLength(0)
    expect(step()).toBe('2')
    expect(pageText()).toContain(s.linkSalonTitle)
    await click(button(s.linkSalonButton))
    expect(srv.agent.salonLinked).toBe(true)
    expect(pageText()).toContain(s.salonLinkedTitle)
    expect(field(s.nameLabel).value).toBe('QA Салон')
  })
})

describe('P2-3: данные планировщика после «Связать», ещё без «Дальше»', () => {
  // Описание сохранилось само, когда человек уходил создавать планировщик.
  beforeEach(() => { srv.salon = SALON; Object.assign(srv.agent, { template: null, businessDescription: 'Маникюр' }) })
  it('ушли и вернулись: название, телефон и адрес салона на месте, открыт шаг 2', async () => {
    await open('?agent=a1&step=2&template=salon')
    await click(button(s.linkSalonButton))
    expect(field(s.nameLabel).value).toBe('QA Салон')
    await type(s.descLabel, 'Маникюр, парковка')
    await reload('?agent=a1')
    expect(step()).toBe('2')
    expect(field(s.nameLabel).value).toBe('QA Салон')
    expect(field(s.phoneLabel).value).toBe('+7 776 355 51 77')
    expect(field(s.addressLabel).value).toBe('Алматы, Абая 10')
    expect(field(s.descLabel).value).toBe('Маникюр, парковка')
  })
  it('стёртое после связи и сохранённое кнопкой «Дальше» заново не подставляется', async () => {
    await open('?agent=a1&step=2&template=salon')
    await click(button(s.linkSalonButton))
    await type(s.addressLabel, '')
    await reload('?agent=a1')
    expect(field(s.addressLabel).value).toBe('')
    expect(field(s.nameLabel).value).toBe('QA Салон')
    await click(button(s.next))
    expect(sessionStorage.length).toBe(0)
    await reload('?agent=a1&step=2')
    expect(field(s.addressLabel).value).toBe('')
  })
})

describe('P3-1: название из планировщика', () => {
  it('набранное своё не заменяется', async () => {
    srv.salon = SALON
    srv.agent.template = null
    await open('?agent=a1&step=2')
    await type(s.nameLabel, 'Мастер Плюс')
    await click(button(s.linkSalonButton))
    expect(field(s.nameLabel).value).toBe('Мастер Плюс')
    expect(field(s.addressLabel).value).toBe('Алматы, Абая 10')
  })
})

describe('P3-3: шаг 4 без канала', () => {
  it('«Подключу позже» ведёт на шаг 5: «Запустить» неактивна, есть путь к каналам', async () => {
    srv.agent.businessDescription = LONG
    await open('?agent=a1&step=4')
    expect(button(s.next)!.disabled).toBe(true)
    await click(button(s.channelsSkip))
    expect(step()).toBe('5')
    expect(button(s.launchButton)!.disabled).toBe(true)
    await click(byText('button', s.toChannelStep))
    expect(step()).toBe('4')
  })
})

describe('P3-4: подсказки проверки', () => {
  const shown = () => Array.from(document.querySelectorAll('[data-suggestions] li')).map(li => li.textContent)
  it('салон без планировщика: про запись на время не спрашиваем', async () => {
    srv.agent.businessDescription = LONG
    srv.agent.template = null
    await open('?agent=a1&step=3&template=salon')
    expect(shown()).toEqual(s.suggestionsNoPlanner)
    expect(shown().join()).not.toContain('15:00')
  })
  it('салон связан с планировщиком: как раньше', async () => {
    Object.assign(srv, { salon: SALON })
    Object.assign(srv.agent, { businessDescription: LONG, template: 'salon', salonLinked: true })
    await open('?agent=a1&step=3')
    expect(shown()).toEqual(s.suggestions.salon)
  })
})

describe('P3-5: нет связи', () => {
  it('«Дальше»: сказано про связь, текст на месте', async () => {
    await open('?agent=a1&step=2')
    await type(s.descLabel, LONG)
    srv.offline = true
    await click(button(s.next))
    expect(pageText()).toContain(s.offlineError)
    expect(field(s.descLabel).value).toBe(LONG)
  })
  it('карточка у созданного агента: без слов «создать агента»', async () => {
    await open('?agent=a1&step=1')
    srv.fail = true
    await click(document.querySelector('[data-template="shop"]'))
    expect(pageText()).toContain(s.changeError)
    expect(pageText()).not.toContain(s.createError)
    srv.offline = true
    await click(document.querySelector('[data-template="shop"]'))
    expect(pageText()).toContain(s.offlineError)
  })
  it('агента ещё нет: прежние слова', async () => {
    await open('')
    srv.fail = true
    await click(document.querySelector('[data-template="shop"]'))
    expect(pageText()).toContain(s.createError)
  })
})

describe('P3-6: Meta SDK', () => {
  it('без Про не грузится, с Про грузится', async () => {
    h.plan = null
    await open('')
    expect(h.sdk).not.toHaveBeenCalled()
    h.plan = 'pro'
    await reload('')
    expect(h.sdk).toHaveBeenCalled()
  })
})

describe('P3-7: заголовок вкладки', () => {
  it('во время загрузки такой же, как после', async () => {
    window.history.replaceState({}, '', '/ai-agent/setup?agent=a1&step=2')
    document.title = 'было'
    let release = () => {}
    const real = globalThis.fetch
    globalThis.fetch = vi.fn(async (...a: Parameters<typeof fetch>) => { await new Promise<void>(r => { release = r }); return real(...a) }) as any
    await mountPage(SetupWizard)
    expect(pageText()).toContain('loading')
    const during = document.title
    globalThis.fetch = real
    release()
    await waitFor(() => !pageText().includes('loading'))
    expect(during).toBe('Новый агент — INVOICES.KZ')
    expect(document.title).toBe(during)
    const { metadata } = await import('./page')
    expect(metadata.title).toBe(during)
  })
})

describe('P3-8: название в кавычках', () => {
  it('«Продолжить» без кавычек в кавычках', () => {
    expect(s.resumeContinue('ТОО «Тест Pro»')).toBe('Продолжить: ТОО «Тест Pro»')
    for (const l of ['kk', 'en'] as const) expect(aiAgentSetupDict[l].resumeContinue('ТОО «Тест Pro»')).toMatch(/^\S+: ТОО «Тест Pro»$/)
  })
})
