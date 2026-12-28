import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Norms2027Notice from './Norms2027Notice'

// Задача № 34: плашка на гайдах «2026» про нормы 2027 года. Числа набраны руками.
// kk-текст вычитан основателем 28.12.2026 и проверяется дословно.
const render = (lang: 'ru' | 'kk', variant?: 'general' | 'forma910') =>
  renderToStaticMarkup(createElement(Norms2027Notice, { lang, variant }))
const text = (m: string) => m.replace(/<[^>]*>/g, ' ').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ')

const KK_TITLE = '2027 жылғы 1 қаңтардан бастап нормалар өзгереді.'
const KK_BODY = 'Бұл беттегі сандар 2026 жылға арналған. 2027 жылғы 1 қаңтардан бастап АЕК – 4 693 ₸, ЕТЖ – 110 000 ₸, ЖМЗЖ – 4,5%, ЖК-нің өзі үшін МӘМС жарнасы айына 7 700 ₸, ал ЖК-нің өзі үшін төленетін жарналардың ең төменгі сомасы айына 29 150 ₸ болады.'
const KK_LINK_LINE = '1 қаңтардан бастап ЖК салығының калькуляторы 2027 жылғы нормалар бойынша есептейді.'
const KK_F910 = '2026 жылғы екінші жартыжылдыққа арналған 910.00 нысаны бойынша декларация (2027 жылғы 15 ақпанға дейін тапсырылады) 2026 жылғы нормаларға сәйкес толтырылады. Төмендегі сандар осы декларацияны толтыруға арналған.'

describe('Norms2027Notice', () => {
  for (const lang of ['ru', 'kk'] as const) {
    it(`${lang}: 2027 numbers and a link to the calculator`, () => {
      const m = render(lang)
      const t = text(m)
      for (const s of ['4 693 ₸', '110 000 ₸', '4,5%', '7 700 ₸', '29 150 ₸']) expect(t, s).toContain(s)
      expect(m).toContain(lang === 'kk' ? 'href="/tools/kk/nalogi"' : 'href="/tools/nalogi"')
      expect(m).toContain('role="note"')
      expect(t).not.toMatch(/—/)
    })
  }

  it('ru: no dashes at all', () => {
    expect(text(render('ru'))).not.toMatch(/[—–]/)
  })

  it('kk: founder-reviewed text, verbatim', () => {
    const t = text(render('kk'))
    expect(t).toContain(KK_TITLE)
    expect(t).toContain(`${KK_BODY} ${KK_LINK_LINE}`)
    expect(t).not.toContain('910.00')
  })

  it('kk: en dash with plain spaces, non-breaking spaces inside numbers and before ₸', () => {
    const m = render('kk')
    expect(m).toContain('АЕК – 4\u00a0693\u00a0₸, ЕТЖ – 110\u00a0000\u00a0₸, ЖМЗЖ – 4,5%,')
    expect(m.match(/–/g)).toHaveLength(3)
  })

  it('kk: link text is only the calculator name', () => {
    const m = render('kk')
    expect(m).toMatch(/1 қаңтардан бастап <a [^>]*href="\/tools\/kk\/nalogi"[^>]*>ЖК салығының калькуляторы<\/a> 2027 жылғы нормалар бойынша есептейді\./)
  })

  it('kk: reviewed, so no review line; Kazakh terms only', () => {
    const t = text(render('kk'))
    expect(t).not.toContain('тексеріліп')
    expect(t).not.toMatch(/(?<![А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі])(ИП|МРП|МЗП|ОПВР|ВОСМС)(?![А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі])/)
  })

  it('ru: no review line, link text unchanged', () => {
    const m = render('ru')
    expect(text(m)).not.toContain('тексеріліп')
    expect(m).toMatch(/<a [^>]*>Калькулятор налогов ИП<\/a> уже считает по нормам 2027 года с 1 января\./)
  })

  it('forma910 variant explains that the H2 2026 declaration stays on 2026 norms', () => {
    expect(text(render('ru', 'forma910'))).toContain('Декларация 910 за второе полугодие 2026 года (сдать до 15 февраля 2027)')
    expect(text(render('kk', 'forma910'))).toContain(`${KK_F910} ${KK_BODY}`)
    expect(text(render('ru'))).not.toContain('Декларация 910')
  })
})
