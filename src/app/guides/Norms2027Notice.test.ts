import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import Norms2027Notice from './Norms2027Notice'

// Задача № 34: плашка на гайдах «2026» про нормы 2027 года. Числа набраны руками.
const render = (lang: 'ru' | 'kk', variant?: 'general' | 'forma910') =>
  renderToStaticMarkup(createElement(Norms2027Notice, { lang, variant }))
const text = (m: string) => m.replace(/<[^>]*>/g, ' ').replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ')

describe('Norms2027Notice', () => {
  for (const lang of ['ru', 'kk'] as const) {
    it(`${lang}: 2027 numbers and a link to the calculator`, () => {
      const m = render(lang)
      const t = text(m)
      for (const s of ['4 693 ₸', '110 000 ₸', '4,5%', '7 700 ₸', '29 150 ₸']) expect(t, s).toContain(s)
      expect(m).toContain(lang === 'kk' ? 'href="/tools/kk/nalogi"' : 'href="/tools/nalogi"')
      expect(m).toContain('role="note"')
      expect(t).not.toMatch(/[—–]/)
    })
  }

  it('kk: new text is marked as not reviewed and uses Kazakh terms', () => {
    const t = text(render('kk'))
    expect(t).toContain('Бұл мәтін қазір тексеріліп жатыр')
    expect(t).not.toMatch(/(?<![А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі])(ИП|МРП|МЗП|ОПВР|ВОСМС)(?![А-Яа-яӘәҒғҚқҢңӨөҰұҮүҺһІі])/)
  })

  it('ru: no review line', () => {
    expect(text(render('ru'))).not.toContain('тексеріліп')
  })

  it('forma910 variant explains that the H2 2026 declaration stays on 2026 norms', () => {
    expect(text(render('ru', 'forma910'))).toContain('Декларация 910 за второе полугодие 2026 года (сдать до 15 февраля 2027)')
    expect(text(render('kk', 'forma910'))).toContain('2027 жылғы 15 ақпанға дейін')
    expect(text(render('ru'))).not.toContain('Декларация 910')
  })
})
