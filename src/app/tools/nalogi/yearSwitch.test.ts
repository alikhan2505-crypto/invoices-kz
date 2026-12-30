// @vitest-environment happy-dom
// Выбор года расчёта (2026 или 2027) в /tools/nalogi и /tools/zarplata: год по
// умолчанию по времени Алматы, ?year= в адресе, переключение без потери сумм,
// гидратация без расхождений. Ожидаемые суммы посчитаны руками.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, createElement, type ComponentType, type ReactElement } from 'react'
import { createRoot, hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'

const events = vi.hoisted(() => ({ log: vi.fn() }))
vi.mock('@/lib/tools-i18n/toolEvents', () => ({ logToolEvent: events.log }))
vi.mock('@vercel/analytics', () => ({ track: vi.fn() }))

import type { NormsYear } from '@/lib/kzNorms'
import type { ToolLang } from '@/lib/tools-i18n'
import NalogiTool from './NalogiTool'
import ZarplataTool from '../zarplata/ZarplataTool'
import * as nalogiRu from './page'
import * as nalogiKk from '../kk/nalogi/page'
import * as nalogiEn from '../en/nalogi/page'
import * as zarplataRu from '../zarplata/page'
import * as zarplataKk from '../kk/zarplata/page'
import * as zarplataEn from '../en/zarplata/page'

type ToolProps = { lang: ToolLang; year: NormsYear; now: number }
type PageModule = { default: () => ReactElement; revalidate: number; generateMetadata: () => { title?: unknown; alternates?: { canonical?: unknown } | null } }

const PAGES: Array<[string, PageModule, string]> = [
  ['nalogi ru', nalogiRu as PageModule, 'https://invoices.kz/tools/nalogi'],
  ['nalogi kk', nalogiKk as PageModule, 'https://invoices.kz/tools/kk/nalogi'],
  ['nalogi en', nalogiEn as PageModule, 'https://invoices.kz/tools/en/nalogi'],
  ['zarplata ru', zarplataRu as PageModule, 'https://invoices.kz/tools/zarplata'],
  ['zarplata kk', zarplataKk as PageModule, 'https://invoices.kz/tools/kk/zarplata'],
  ['zarplata en', zarplataEn as PageModule, 'https://invoices.kz/tools/en/zarplata'],
]
const TOOLS: Array<[string, ComponentType<ToolProps>, string]> = [
  ['nalogi', NalogiTool, '/tools/nalogi'],
  ['zarplata', ZarplataTool, '/tools/zarplata'],
]

const JAN = Date.parse('2027-01-10T12:00:00+05:00')
let host: HTMLElement
let root: Root | null

const button = (year: number) =>
  [...host.querySelectorAll<HTMLButtonElement>('[data-year-switch] button')].find(b => b.textContent === String(year))!
const selected = () => [...host.querySelectorAll('[data-year-switch] button[aria-pressed="true"]')].map(b => b.textContent)
const text = () => (host.textContent ?? '').replace(/[\u00a0\u202f]/g, ' ')
const h1 = () => host.querySelector('h1')!.textContent
const field = (id: string) => host.querySelector<HTMLInputElement>(`#${id}`)!

async function type(id: string, value: string) {
  await act(async () => {
    const el = field(id)
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, value)
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const pick = (year: number) => act(async () => { button(year).click() })
async function mount(Tool: ComponentType<ToolProps>, props: Partial<ToolProps> = {}, url = '/') {
  window.history.replaceState(null, '', url)
  root = createRoot(host)
  await act(async () => { root!.render(createElement(Tool, { lang: 'ru', year: 2027, now: JAN, ...props })) })
}

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  events.log.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = null
})
afterEach(async () => {
  await act(async () => root?.unmount())
  host.remove()
  vi.useRealTimers()
  vi.restoreAllMocks()
  window.history.replaceState(null, '', '/')
})

describe('год по умолчанию: часы Алматы на границе года', () => {
  const CLOCKS: Array<[string, string, NormsYear]> = [
    ['31.12.2026 23:59', '2026-12-31T23:59:00+05:00', 2026],
    ['01.01.2027 00:01', '2027-01-01T00:01:00+05:00', 2027],
  ]
  for (const [clock, iso, year] of CLOCKS) {
    for (const [name, page, canonical] of PAGES) {
      it(`${clock}, ${name}: ${year}`, () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(iso) })
        host.innerHTML = renderToString(page.default())
        expect(selected()).toEqual([String(year)])
        expect(h1()).toContain(String(year))
        // Обе кнопки доступны всегда, и до Нового года тоже.
        for (const y of [2026, 2027]) expect(button(y).disabled).toBe(false)
        // SEO: страница статическая, canonical без параметров, FAQ в разметке того же года.
        expect(page.revalidate).toBe(3600)
        const meta = page.generateMetadata()
        expect(String(meta.title)).toContain(String(year))
        expect(meta.alternates?.canonical).toBe(canonical)
        const faq = [...host.querySelectorAll('script[type="application/ld+json"]')].map(s => JSON.parse(s.textContent!)).find(d => d['@type'] === 'FAQPage')
        for (const q of faq.mainEntity) expect(text()).toContain(q.acceptedAnswer.text.replace(/[\u00a0\u202f]/g, ' '))
      })
    }
  }
})

describe('переключение: одинаковые суммы по нормам 2026 и 2027', () => {
  it('налоги ИП: выручка 1 000 000 ₸, база взносов 300 000 ₸', async () => {
    await mount(NalogiTool)
    await type('nalogi-income', '1000000')
    await type('nalogi-base', '300000')
    // 40 000 + ОПВ 30 000 + ОПВР 13 500 + СО 13 500 + ВОСМС 7 700
    expect(text()).toContain('104 700 ₸')
    expect(text()).toContain('ОПВР — 4,5%')

    await pick(2026)
    // 40 000 + ОПВ 30 000 + ОПВР 10 500 + СО 13 500 + ВОСМС 5 950
    expect(text()).toContain('99 950 ₸')
    expect(text()).toContain('ОПВР — 3,5%')
    expect(text()).toContain('фиксированно 5 950 ₸ в месяц') // FAQ
    expect(text()).toContain('Расчёт по ставкам 2026 года (НК № 214-VIII, МЗП 85 000 ₸)')
    expect(h1()).toBe('Налоги ИП на упрощёнке — 2026')
    expect(field('nalogi-income').value).toBe('1 000 000')
    expect(field('nalogi-base').value).toBe('300 000')
    expect(selected()).toEqual(['2026'])

    await pick(2027)
    expect(text()).toContain('104 700 ₸')
  })

  it('налоги ИП: нетронутая база это 1 МЗП выбранного года, введённая и стёртая остаются', async () => {
    await mount(NalogiTool)
    expect(field('nalogi-base').value).toBe('110 000')
    await pick(2026)
    expect(field('nalogi-base').value).toBe('85 000')
    expect(text()).toContain('61 675 ₸')
    await type('nalogi-base', '85000')
    await pick(2027)
    expect(field('nalogi-base').value).toBe('85 000')
    expect(text()).toContain('Это меньше 1 МЗП')
    await type('nalogi-base', '')
    await pick(2026)
    expect(field('nalogi-base').value).toBe('')
  })

  it('зарплата: начислено 400 000 ₸, суммы, FAQ и дата норм идут за годом', async () => {
    await mount(ZarplataTool)
    await type('zp-amount', '400000')
    // база ИПН 400 000 - 40 000 - 8 000 - 140 790 = 211 210, ИПН 21 121
    expect(text()).toContain('330 879 ₸')
    expect(text()).toContain('Проверено 28.12.2026')

    await pick(2026)
    // база ИПН 400 000 - 40 000 - 8 000 - 129 750 = 222 250, ИПН 22 225
    expect(text()).toContain('329 775 ₸')
    expect(text()).toContain('Проверено 24.10.2026')
    expect(text()).toContain('Как рассчитать зарплату на руки в 2026 году?')
    expect(text()).toContain('ОПВР 3,5%')
    expect(text()).not.toMatch(/4 693|110 000|4,5%/)
    expect(h1()).toContain('2026')
    expect(field('zp-amount').value).toBe('400 000')
  })

  // НК ст. 557 п. 3: ИП на общеустановленном порядке платит СН по МРП на дату уплаты.
  describe('зарплата: СН ИП за декабрь 2026 при уплате в январе 2027', () => {
    const NOTE: Array<[ToolLang, string, string]> = [
      ['ru', 'ИП (общеустановленный порядок)', 'Если заплатить СН за декабрь 2026 года в январе 2027 года, он равен 4 693 ₸ за работника: МРП берётся на дату уплаты (НК ст. 557 п. 3). Стоимость работника тогда 393 193 ₸.'],
      ['kk', 'ЖК (жалпыға бірдей белгіленген тәртіп)', '2026 жылғы желтоқсан үшін әлеуметтік салықты 2027 жылғы қаңтарда төлесеңіз, оның мөлшері әр қызметкер үшін 4 693 ₸ болады: АЕК мөлшері төлем жасалған күнге қарай анықталады (Салық кодексінің 557-бабының 3-тармағы). Бұл жағдайда қызметкердің жұмыс берушіге жалпы құны 393 193 ₸ болады.'],
      ['en', 'Sole proprietor (general regime)', 'If you pay the social tax for December 2026 in January 2027, it is 4 693 ₸ per employee: the MRP is taken as of the payment date (Tax Code art. 557 para. 3). The total cost of the employee is then 393 193 ₸.'],
    ]
    const note = () => host.querySelector('[data-sn-next-year]')?.textContent?.replace(/[\u00a0\u202f]/g, ' ') ?? null
    const regime = (label: string) => act(async () => {
      [...host.querySelectorAll('button')].find(b => b.textContent === label)!.click()
    })
    for (const [lang, sole, expected] of NOTE) {
      it(`${lang}: начислено 350 000 ₸`, async () => {
        await mount(ZarplataTool, { lang }, '/tools/zarplata?year=2026')
        await type('zp-amount', '350000')
        expect(note()).toBeNull() // ТОО: СН 6% от года не зависит
        await regime(sole)
        // ОПВР 12 250 + СО 15 750 + ООСМС 10 500 + СН 4 325; с СН 4 693 на 368 ₸ больше
        expect(text()).toContain('392 825 ₸')
        expect(note()).toBe(expected)
        // Для 2027 года норм следующего года нет, показывать нечего.
        await pick(2027)
        expect(text()).toContain('396 693 ₸')
        expect(note()).toBeNull()
      })
    }
  })

  it('смена года сама по себе не считается расчётом по своим цифрам', async () => {
    vi.useFakeTimers()
    await mount(NalogiTool)
    await pick(2026)
    await act(async () => { vi.advanceTimersByTime(5000) })
    expect(events.log.mock.calls.filter(c => c[0] === 'doc')).toHaveLength(0)
  })
})

for (const [name, Tool, path] of TOOLS) {
  describe(`${name}: адрес и подсказка`, () => {
    it('?year=2026 и ?year=2027 выбирают год, остальное игнорируется', async () => {
      const cases: Array<[string, string]> = [
        ['?year=2026', '2026'], ['?utm_source=x&year=2026', '2026'], ['?year=2027', '2027'],
        ['?year=2025', '2027'], ['?year=abc', '2027'], ['?year=', '2027'], ['', '2027'],
      ]
      for (const [query, year] of cases) {
        await mount(Tool, {}, `${path}${query}`)
        expect(selected(), query).toEqual([year])
        expect(h1(), query).toContain(year)
        await act(async () => root!.unmount())
        root = null
      }
      // И наоборот: до Нового года ссылка на 2027 открывает 2027.
      await mount(Tool, { year: 2026 }, `${path}?year=2027`)
      expect(selected()).toEqual(['2027'])
    })

    it('гидратация страницы 2027 года с ?year=2026: без ошибок, итог 2026', async () => {
      const props: ToolProps = { lang: 'ru', year: 2027, now: JAN }
      window.history.replaceState(null, '', `${path}?year=2026`)
      host.innerHTML = renderToString(createElement(Tool, props))
      expect(selected()).toEqual(['2027'])
      const onRecoverableError = vi.fn()
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
      await act(async () => { root = hydrateRoot(host, createElement(Tool, props), { onRecoverableError }) })
      expect(selected()).toEqual(['2026'])
      expect(h1()).toContain('2026')
      expect(onRecoverableError).not.toHaveBeenCalled()
      expect(consoleError).not.toHaveBeenCalled()
    })

    it('выбор пишется в адрес, чужие параметры и якорь остаются', async () => {
      await mount(Tool, {}, `${path}?utm_source=x&year=2027#faq`)
      const before = window.history.length
      await pick(2026)
      expect(window.location.search).toBe('?utm_source=x&year=2026')
      expect(window.location.hash).toBe('#faq')
      expect(window.history.length).toBe(before)
    })

    it('подсказка про 2026 только при выбранном 2027 и только до 25.02.2027', async () => {
      const HINT = 'Считаете за 2026 год? Выберите 2026, даже если платите в 2027'
      await mount(Tool)
      expect(text()).toContain(HINT)
      await pick(2026)
      expect(text()).not.toContain(HINT)
      await act(async () => root!.unmount())
      await mount(Tool, { now: Date.parse('2027-02-26T00:00:00+05:00') })
      expect(text()).not.toContain(HINT)
      await act(async () => root!.unmount())
      await mount(Tool, { lang: 'en' })
      expect(host.querySelector('[data-year-switch]')!.textContent).not.toMatch(/[А-Яа-яӘәІіҚқҮүҰұҒғҢңӨөҺһ]/)
    })
  })
}
