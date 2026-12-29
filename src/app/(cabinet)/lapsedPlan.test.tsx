// @vitest-environment happy-dom
// № 43, п. 3 (qa 29.12.2026): у кого Про закончился, замки говорят «Продлите Про», а /upgrade показывает,
// что срок истёк, и «Продлить» вместо «Подключить». У Бесплатного всё остаётся как было.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MotionGlobalConfig } from 'framer-motion'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true
MotionGlobalConfig.skipAnimations = true

const h = vi.hoisted(() => ({ profile: {} as Record<string, unknown>, push: vi.fn() }))

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: h.push, back: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ id: 'inv-1' }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/',
}))
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))
vi.mock('framer-motion', async (orig) => ({ ...(await orig<typeof import('framer-motion')>()), useReducedMotion: () => true }))
vi.mock('@/lib/tools-i18n/toolEvents', async (orig) => ({ ...(await orig<typeof import('@/lib/tools-i18n/toolEvents')>()), logToolEvent: () => {} }))
vi.mock('@/app/(cabinet)/upgrade/CardPayment', () => ({ default: () => null }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1', email: 'a@b.kz' } } }),
      getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'u1' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    from: (table: string) => {
      const one: Record<string, unknown> = {
        profiles: h.profile,
        invoices: {
          id: 'inv-1', number: 'INV-0001', status: 'draft', amount: 100, client_name: 'ТОО «Клиент»', client_bin: '1',
          created_at: '2026-10-15T10:00:00', knp: '859', public_token: 'x',
          services: [{ name: 'Услуга', qty: 1, price: 100, unit: 'шт', type: 'service' }],
        },
        contracts: { id: 'c-1', title: 'Договор поставки', client_name: 'ТОО «Клиент»', created_at: '2026-10-15T10:00:00' },
        bank_accounts: { bank_name: 'Банк', iik: 'KZ1', bik: 'X', kbe: '19' },
      }
      const q: any = new Proxy({}, {
        get: (_t, key) => {
          if (key === 'then') return (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok)
          if (key === 'single' || key === 'maybeSingle') return async () => ({ data: one[table] ?? null, error: null })
          return () => q
        },
      })
      return q
    },
  },
}))

import Documents from './profile/documents/page'
import Templates from './profile/templates/page'
import InvoiceView from './invoice/[id]/page'
import Upgrade from './upgrade/page'
import Acquiring from './profile/acquiring/page'
import Contracts from './profile/contracts/page'
import Contract from './contract/[id]/page'
import Signature from './profile/signature/page'
import Dashboard from './dashboard/page'

const LAPSED = { id: 'u1', plan: 'pro', plan_expires_at: '2026-11-01T06:00:00', company_name: 'ТОО', bin_iin: '1' }
const FREE = { id: 'u1', plan: 'free', plan_expires_at: null, company_name: 'ТОО', bin_iin: '1' }
const ACTIVE = { ...LAPSED, plan_expires_at: '2099-01-01T00:00:00' }

let root: Root
let host: HTMLDivElement
async function open(page: ComponentType<any>, profile: Record<string, unknown>) {
  h.profile = profile
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(page)) })
  for (let i = 0; i < 5; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) })
}
// Окна страницы счёта рисуются в body, а не внутри страницы.
const text = () => document.body.textContent ?? ''
const buttons = () => [...document.querySelectorAll('button')]
const button = (re: RegExp) => buttons().find(b => re.test(b.textContent ?? ''))!
const click = async (b: HTMLElement) => { await act(async () => { b.click() }) }

beforeEach(() => { h.push.mockClear(); vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 404 }))); window.scrollTo = (() => {}) as any; Element.prototype.scrollIntoView = vi.fn() })
afterEach(async () => { await act(async () => { root.unmount() }); host.remove() })

describe.each([
  ['Документы', Documents, 'КП, АВР и накладные снова откроются'],
  ['Шаблоны', Templates, 'шаблоны снова откроются'],
] as const)('%s', (_name, page, line) => {
  it('Про закончился: «Продлите Про» и «Продлить Про»', async () => {
    await open(page, LAPSED)
    expect(host.querySelector('h2')?.textContent).toBe('Продлите Про')
    expect(text()).toContain(line)
    expect([...host.querySelectorAll('a')].find(a => a.getAttribute('href') === '/upgrade')?.textContent).toBe('Продлить Про')
    expect(text()).not.toContain('Доступно на тарифе Про')
  })
  it('Бесплатный: прежний замок', async () => {
    await open(page, FREE)
    expect(text()).toContain('Доступно на тарифе Про')
    expect(text()).toContain('Перейти к тарифам')
    expect(text()).not.toContain('Продлите')
  })
})

describe('Дашборд: плитки Kaspi Bot и AI-агента', () => {
  // Kaspi Bot показан дважды: плиткой раздела и маленькой карточкой у графика.
  const lines = (words: string) => text().split(words).length - 1
  it('Про закончился: «Продлите Про»', async () => {
    await open(Dashboard, LAPSED)
    expect(lines('Продлите Про')).toBe(3)
    expect(text()).not.toContain('Доступно на тарифе Про')
  })
  it.each([['Бесплатный', FREE], ['закончился Базовый', { ...LAPSED, plan: 'basic' }]])('%s: прежний текст', async (_n, profile) => {
    await open(Dashboard, profile)
    expect(lines('Доступно на тарифе Про')).toBe(3)
    expect(text()).not.toContain('Продлите')
  })
  it('действующий Про: замков нет', async () => {
    await open(Dashboard, ACTIVE)
    expect(text()).not.toContain('Доступно на тарифе Про')
    expect(text()).not.toContain('Продлите')
  })
})

describe('Страница счёта', () => {
  it('Про закончился: карточка ЭЦП ведёт продлевать', async () => {
    await open(InvoiceView, LAPSED)
    expect(text()).toContain('снова сможете подписывать документы ЭЦП')
    expect(text()).not.toContain('Доступно на тарифе Про')
    await click(button(/^Продлить Про$/))
    expect(h.push).toHaveBeenCalledWith('/upgrade')
  })
  it('Про закончился: замок документа открывает окно «Продлите Про»', async () => {
    await open(InvoiceView, LAPSED)
    await click(button(/Коммерческое предложение|^КП/))
    expect(text()).toContain('Продлите Про')
    expect(text()).toContain('Тариф Про закончился. После продления функция снова откроется.')
    expect(text()).not.toContain('Необходим апгрейд')
    expect(buttons().filter(b => b.textContent === 'Продлить Про')).toHaveLength(2)
  })
  // Письмо и PDF с подписью открыты с Базового: звать в Про за 5 990 ₸ неверно (ревью, PLAN-1).
  it.each([
    ['отправка по email', [/^Email$/], 'Email отправка доступна с тарифа Базовый'],
    ['PDF с подписью', [/^PDF$/, /С подписью и печатью/], 'PDF с подписью доступен с тарифа Базовый'],
  ] as const)('Про закончился, хватает Базового (%s): прежний текст, не «Продлите Про»', async (_n, path, line) => {
    await open(InvoiceView, LAPSED)
    for (const re of path) await click(button(re))
    expect(text()).toContain('Необходим апгрейд')
    expect(text()).toContain(line)
    expect(text()).not.toContain('Продлите Про')
    // «Продлить Про» остаётся только на карточке ЭЦП, она и правда уровня Про.
    expect(buttons().filter(b => b.textContent === 'Продлить Про')).toHaveLength(1)
  })
  // Рамка кабинета на компьютере размывает фон (backdrop-filter), и fixed внутри неё считается от начала страницы:
  // нажатие на КП внизу страницы открывало окно за верхним краем экрана.
  it('окна замка и подписи открываются поверх экрана, а не внутри прокрутки', async () => {
    await open(InvoiceView, ACTIVE)
    await click(button(/^PDF$/))
    const sign = document.querySelector('.fixed.inset-0')
    expect(sign?.textContent).toContain('С подписью и печатью')
    expect(host.contains(sign)).toBe(false)
    await act(async () => { root.unmount() })
    host.remove()
    await open(InvoiceView, LAPSED)
    await click(button(/Коммерческое предложение|^КП/))
    const lock = document.querySelector('.fixed.inset-0')
    expect(lock?.textContent).toContain('Продлите Про')
    expect(host.contains(lock)).toBe(false)
  })
  it('Бесплатный: прежние слова', async () => {
    await open(InvoiceView, FREE)
    expect(text()).toContain('Доступно на тарифе Про')
    await click(button(/Коммерческое предложение|^КП/))
    expect(text()).toContain('Необходим апгрейд')
    expect(text()).not.toContain('Продлит')
  })
})

describe('/upgrade', () => {
  it('Про закончился: плашка с датой и «Продлить» вместо «Подключить» на карточке Про', async () => {
    await open(Upgrade, LAPSED)
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Про истёк 01.11.2026')
    const pro = host.querySelector('#plan-pro')!
    expect(pro.textContent).toContain('Продлить на месяц')
    expect(pro.textContent).not.toContain('Подключить')
    // Базового у человека не было: его карточка прежняя.
    expect(host.querySelector('#plan-basic')!.textContent).toContain('Подключить за')
    await click(button(/^Продлить$/))
    expect(document.activeElement?.id).toBe('renew-pro')
  })
  it('Базовый закончился: «Продлить» на карточке Базового', async () => {
    await open(Upgrade, { ...LAPSED, plan: 'basic' })
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Базовый тариф истёк 01.11.2026')
    expect(host.querySelector('#plan-basic')!.textContent).toContain('Продлить на месяц')
    expect(host.querySelector('#plan-pro')!.textContent).toContain('Подключить за')
  })
  it.each([
    ['бонус', 'bonus_expires_at', 'Сейчас Базовый открыт по бонусу до 01.01.2099'],
    ['пробный', 'trial_expires_at', 'Сейчас Базовый открыт на пробный период до 01.01.2099'],
  ] as const)('Базовый закончился, но идёт %s: плашка это говорит, «Продлить» ставит фокус на кнопку', async (_n, column, line) => {
    await open(Upgrade, { ...LAPSED, plan: 'basic', [column]: '2099-01-01T06:00:00' })
    const basic = host.querySelector('#plan-basic')!
    expect(basic.textContent).toContain('Активен')
    const notice = host.querySelector('[role="status"]')!
    expect(notice.textContent).toContain('Базовый тариф истёк 01.11.2026')
    expect(notice.textContent).toContain(line)
    await click(notice.querySelector('button')!)
    expect(document.activeElement?.id).toBe('renew-basic')
    expect(basic.contains(document.activeElement)).toBe(true)
  })
  it('Про закончился и идёт бонус: плашка говорит и про Базовый по бонусу', async () => {
    await open(Upgrade, { ...LAPSED, bonus_expires_at: '2099-01-01T06:00:00' })
    expect(host.querySelector('[role="status"]')?.textContent).toContain('Про истёк 01.11.2026. Сейчас Базовый открыт по бонусу до 01.01.2099.')
  })
  it('Бонуса нет: в плашке только дата окончания', async () => {
    await open(Upgrade, { ...LAPSED, bonus_expires_at: '2026-11-15T06:00:00' })
    expect(host.querySelector('[role="status"]')?.textContent).toBe('Про истёк 01.11.2026Продлить')
  })
  it('Бесплатный: плашки нет, обе кнопки «Подключить»', async () => {
    await open(Upgrade, FREE)
    expect(text()).not.toContain('истёк')
    expect(host.querySelector('#plan-pro')!.textContent).toContain('Подключить за')
    expect(host.querySelector('#plan-basic')!.textContent).toContain('Подключить за')
  })
  it('Действующий Про: карточка «У вас тариф Про до», плашки об окончании нет', async () => {
    await open(Upgrade, ACTIVE)
    expect(text()).toContain('У вас тариф Про до 01.01.2099')
    expect(text()).not.toContain('истёк')
  })
})

// Функции уровня Про: сверка выписки (canAcquiring) и подпись договора ЭЦП (canEcp).
describe.each([
  ['Эквайринг', Acquiring, 'Тариф Про закончился. После продления функция снова откроется.', 'Доступно на тарифе Про'],
  ['Договоры', Contracts, 'снова сможете подписывать документы ЭЦП', 'Подписание ЭЦП — на тарифе Про.'],
  ['Договор', Contract, 'снова сможете подписывать документы ЭЦП', 'Подписание ЭЦП — на тарифе Про.'],
] as const)('%s', (name, page, lapsedLine, freeLine) => {
  const link = () => [...host.querySelectorAll('a')].find(a => a.getAttribute('href') === '/upgrade')
  it('Про закончился: «Продлить Про»', async () => {
    await open(page, LAPSED)
    expect(link()?.textContent).toBe('Продлить Про')
    expect(text()).toContain(lapsedLine)
    if (name !== 'Договоры') expect(text()).toContain('Продлите Про')
    expect(text()).not.toContain('Доступно на тарифе Про')
    expect(text()).not.toContain('на тарифе Про.')
  })
  it('Бесплатный: прежний замок', async () => {
    await open(page, FREE)
    expect(link()?.textContent).toBe('Перейти к тарифам')
    expect(text()).toContain(freeLine)
    expect(text()).not.toContain('Продлит')
  })
  it('Базовый закончился: звать продлить Про нельзя', async () => {
    await open(page, { ...LAPSED, plan: 'basic' })
    expect(link()?.textContent).toBe('Перейти к тарифам')
    expect(text()).not.toContain('Продлит')
  })
  it('Действующий Про: замка нет', async () => {
    await open(page, ACTIVE)
    expect(link()).toBeUndefined()
  })
})

describe('Подпись и печать: хватает Базового', () => {
  it('Про закончился: текст про Базовый, «Продлите Про» нет', async () => {
    await open(Signature, LAPSED)
    expect(text()).toContain('Подпись и печать появятся в счёте с тарифа Базовый.')
    expect(text()).toContain('Перейти к тарифам')
    expect(text()).not.toContain('Продлит')
  })
})
