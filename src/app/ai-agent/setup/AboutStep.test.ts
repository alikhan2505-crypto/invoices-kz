import { describe, it, expect } from 'vitest'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import AboutStep from './AboutStep'
import { aiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import { aiAgentFormsDict } from '@/lib/i18n/aiAgentForms'
import { TEMPLATE_KEYS } from '@/lib/aiAgent/agentTemplates'

// Серверная отрисовка (environment: node): какие кнопки и ссылки шага 2 погашены.

const s = aiAgentSetupDict.ru
const tf = aiAgentFormsDict.ru

function render(over: Partial<ComponentProps<typeof AboutStep>> = {}) {
  return renderToStaticMarkup(createElement(AboutStep, {
    s, tf, headingRef: null, template: 'other', form: { name: 'Салон', phone: '', address: '', hours: '', text: 'Маникюр' }, onChange: () => {},
    linkedSalon: null, askPlanner: false, onSkipPlanner: () => {}, link: { busy: false, error: null, onLink: () => {} },
    shop: null, shops: [], shopId: '', onShopId: () => {}, requisitesReady: false,
    hrefs: { salonNew: '/salon/new', salonSettings: '/salon/settings', requisites: '/profile/requisites' },
    onLeave: () => {}, saving: false, saveError: null, canNext: true, onBack: () => {}, onNext: () => {}, ...over,
  }))
}
const tag = (html: string, label: string) => {
  const found = [...html.matchAll(/<(?:button|a)\b[^>]*>[^<]*/g)].map(m => m[0]).find(x => x.endsWith(`>${label}`))
  if (!found) throw new Error(`нет «${label}»`)
  return found
}
const off = (html: string, label: string) => / disabled=""| aria-disabled="true"/.test(tag(html, label))

describe('шаг 2: строка «Шаблон: …» и «Изменить»', () => {
  const lines = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')
  it('любой известный шаблон назван так же, как на карточке', () => {
    for (const key of TEMPLATE_KEYS) {
      const html = render({ template: key })
      expect(lines(html), key).toContain(`${s.templateLabel}: ${s.templates[key].title}`)
      expect(off(html, s.templateChange), key).toBe(false)
    }
  })
  it('шаблон неизвестен: названия не выдумываем, «Выбрать» есть', () => {
    const html = render({ template: null })
    expect(lines(html)).toContain(`${s.templateLabel}: ${s.templateNone}`)
    for (const key of TEMPLATE_KEYS) expect(lines(html), key).not.toContain(`${s.templateLabel}: ${s.templates[key].title}`)
    expect(off(html, s.templateChoose)).toBe(false)
    expect(html).not.toContain(s.templateChange)
    expect(html).toContain(s.descPlaceholder.other)
    expect(off(render({ template: null, saving: true }), s.templateChoose)).toBe(true)
  })
  it('вместо полей спрашивают про планировщик: строка тоже есть', () => {
    const html = render({ template: 'salon', askPlanner: true, link: null })
    expect(lines(html)).toContain(`${s.templateLabel}: ${s.templates.salon.title}`)
    expect(off(html, s.templateChange)).toBe(false)
  })
  it('погашена тогда же, когда «Назад»', () => {
    const busy = { busy: true, error: null, onLink: () => {} }
    for (const over of [{ saving: true }, { link: busy }, { saving: true, template: 'salon', askPlanner: true, link: null }] as const) {
      const html = render(over)
      expect([off(html, s.templateChange), off(html, s.back)], JSON.stringify(over)).toEqual([true, true])
    }
  })
})

describe('шаг 2: привязка и сохранение не идут одновременно', () => {
  it('в покое всё доступно', () => {
    const html = render()
    for (const label of [s.linkSalonButton, s.next, s.back, s.invoicesFillLink]) expect(off(html, label), label).toBe(false)
  })
  it('пока идёт «Связываем…», «Дальше», «Назад» и ссылки погашены', () => {
    const html = render({ link: { busy: true, error: null, onLink: () => {} } })
    for (const label of [s.linkSalonBusy, s.next, s.back, s.invoicesFillLink]) expect(off(html, label), label).toBe(true)
  })
  it('пока идёт сохранение, «Связать» и «Назад» погашены', () => {
    const html = render({ saving: true })
    for (const label of [s.linkSalonButton, s.back, tf.savingButton, s.invoicesFillLink]) expect(off(html, label), label).toBe(true)
  })
})
