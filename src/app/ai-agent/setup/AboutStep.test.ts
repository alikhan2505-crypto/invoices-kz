import { describe, it, expect } from 'vitest'
import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import AboutStep from './AboutStep'
import { aiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import { aiAgentFormsDict } from '@/lib/i18n/aiAgentForms'

// Серверная отрисовка (environment: node): какие кнопки и ссылки шага 2 погашены.

const s = aiAgentSetupDict.ru
const tf = aiAgentFormsDict.ru

function render(over: Partial<ComponentProps<typeof AboutStep>> = {}) {
  return renderToStaticMarkup(createElement(AboutStep, {
    s, tf, headingRef: null, template: 'other', form: { name: 'Салон', phone: '', address: '', hours: '', text: 'Маникюр' }, onChange: () => {},
    linkedSalon: null, askPlanner: false, onSkipPlanner: () => {}, link: { busy: false, error: false, onLink: () => {} },
    shop: null, shops: [], shopId: '', onShopId: () => {}, requisitesReady: false,
    hrefs: { salonNew: '/salon/new', salonSettings: '/salon/settings', requisites: '/profile/requisites' },
    onLeave: () => {}, saving: false, saveError: false, canNext: true, onBack: () => {}, onNext: () => {}, ...over,
  }))
}
const tag = (html: string, label: string) => {
  const found = [...html.matchAll(/<(?:button|a)\b[^>]*>[^<]*/g)].map(m => m[0]).find(x => x.endsWith(`>${label}`))
  if (!found) throw new Error(`нет «${label}»`)
  return found
}
const off = (html: string, label: string) => / disabled=""| aria-disabled="true"/.test(tag(html, label))

describe('шаг 2: привязка и сохранение не идут одновременно', () => {
  it('в покое всё доступно', () => {
    const html = render()
    for (const label of [s.linkSalonButton, s.next, s.back, s.invoicesFillLink]) expect(off(html, label), label).toBe(false)
  })
  it('пока идёт «Связываем…», «Дальше», «Назад» и ссылки погашены', () => {
    const html = render({ link: { busy: true, error: false, onLink: () => {} } })
    for (const label of [s.linkSalonBusy, s.next, s.back, s.invoicesFillLink]) expect(off(html, label), label).toBe(true)
  })
  it('пока идёт сохранение, «Связать» и «Назад» погашены', () => {
    const html = render({ saving: true })
    for (const label of [s.linkSalonButton, s.back, tf.savingButton, s.invoicesFillLink]) expect(off(html, label), label).toBe(true)
  })
})
