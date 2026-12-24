import { describe, expect, it } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { AFTER_DOC_REPEAT_ON, afterDocRepeatCopy, isAfterDocRepeatPreview } from './afterDocRepeat'
import { anonymousToolHref } from './signedInDestination'
import { DOC_QUOTA_DEFAULT_LIMIT } from './docQuota'
import { DOC_PACK } from '@/lib/plans/pricing'
import { getActivePlan } from '@/lib/plan'
import { TOOL_EVENT_MEDIUMS } from '@/lib/toolEvents/schema'
import { parseToolEventPayload } from '@/lib/toolEvents/validate'
import ToolAfterDocCard from './ToolAfterDocCard'

describe('карточка после документа для повторного гостя (Г1, 23.12.2026)', () => {
  it('включена словом основателя 24.12.2026', () => {
    expect(AFTER_DOC_REPEAT_ON).toBe(true)
  })

  it('акт, КП и накладная: лимит и пакет берутся из констант, а не вписаны руками', () => {
    for (const tool of ['avr', 'kp', 'nakladnaya'] as const) {
      const c = afterDocRepeatCopy('ru', tool)!
      expect(c.title).toBe('Вы снова здесь')
      expect(c.body).toContain(`Бесплатно ${DOC_QUOTA_DEFAULT_LIMIT} документа каждого вида в квартал`)
      expect(c.body).toContain(`${DOC_PACK.count} документов за ${DOC_PACK.price} ₸ на ${DOC_PACK.days} дней`)
      expect(c.button).toBe('Войти и сохранить реквизиты')
    }
  })

  it('счёт: пакета для счетов нет, поэтому говорим о бесплатных счетах в кабинете', () => {
    const c = afterDocRepeatCopy('ru', 'schet')!
    const free = getActivePlan(null).invoiceLimit
    expect(c.body).toContain(`Бесплатно ${DOC_QUOTA_DEFAULT_LIMIT} счёта в квартал`)
    expect(c.body).toContain(`${free} счёта в месяц бесплатно`)
    expect(c.body).not.toContain('пакет')
  })

  it('честные тексты: нет тире, «бесплатно» только рядом с числом', () => {
    for (const tool of ['avr', 'kp', 'nakladnaya', 'schet'] as const) {
      const c = afterDocRepeatCopy('ru', tool)!
      for (const v of [c.title, c.body, c.button]) {
        expect(v).not.toMatch(/[—–]/)
        expect(v).not.toMatch(/ - /)
      }
      expect(c.body).not.toMatch(/истори/)
      for (const m of c.body.matchAll(/бесплатно/gi)) {
        const around = c.body.slice(Math.max(0, m.index! - 20), m.index! + 30)
        expect(around).toMatch(/\d/)
      }
    }
  })

  it('kk сразу рисует прежнюю карточку: проверка повторности не нужна', () => {
    const html = renderToStaticMarkup(createElement(ToolAfterDocCard, { source: 'avr', lang: 'kk', show: true }))
    expect(html).toContain('data-variant="base"')
    expect(html).toContain('utm_medium=after_doc&amp;')
  })

  it('kk и en не показываем до вычитки: там остаётся прежняя карточка', () => {
    expect(afterDocRepeatCopy('kk', 'avr')).toBeNull()
    expect(afterDocRepeatCopy('en', 'avr')).toBeNull()
  })

  it('своя метка after_doc_repeat: в словаре, сервер её принимает, ссылка через /login', () => {
    expect(TOOL_EVENT_MEDIUMS).toContain('after_doc_repeat')
    const row = parseToolEventPayload({ event: 'cta', tool: 'kp', visitor: 'a1b2c3d4-e5f6', medium: 'after_doc_repeat' })
    expect(row).toMatchObject({ medium: 'after_doc_repeat' })
    expect(anonymousToolHref('kp', 'after_doc_repeat')).toBe('/login?utm_source=tools&utm_medium=after_doc_repeat&utm_campaign=kp')
  })

  it('предпросмотр только по ?after_doc=repeat', () => {
    expect(isAfterDocRepeatPreview('?after_doc=repeat')).toBe(true)
    expect(isAfterDocRepeatPreview('?after_doc=1')).toBe(false)
    expect(isAfterDocRepeatPreview('')).toBe(false)
  })

  it('до ответа сервера (первый кадр) карточку не рисуем, чтобы текст не сменился на глазах', () => {
    const html = renderToStaticMarkup(createElement(ToolAfterDocCard, { source: 'avr', lang: 'ru', show: true }))
    expect(html).not.toContain('tool-after-doc')
  })
})
