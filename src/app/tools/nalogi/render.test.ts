import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TOOL_LANGS, formatTenge } from '@/lib/tools-i18n'
import type { NormsYear } from '@/lib/kzNorms'
import NalogiTool from './NalogiTool'
import { nalogiDictFor } from './dict'

// Задача № 34: серверная отрисовка стартового состояния калькулятора налогов ИП
// (выручка 1 000 000 ₸, ставка 4%, база взносов = 1 МЗП года). Цифры набраны
// руками, не взяты из функции расчёта:
//   2026: ОПВ 8 500, ОПВР 2 975, СО 4 250, ВОСМС 5 950, взносы 21 675, итого 61 675;
//   2027: ОПВ 11 000, ОПВР 4 950, СО 5 500, ВОСМС 7 700, взносы 29 150, итого 69 150.

const html = (lang: 'ru' | 'kk' | 'en', year: NormsYear) => renderToStaticMarkup(createElement(NalogiTool, { lang, year, now: Date.parse('2026-12-30T12:00:00+05:00') }))
const plain = (markup: string) =>
  markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;|&#39;/g, "'").replace(/[\u00a0\u202f]/g, ' ').replace(/\s+/g, ' ')
const tenge = (n: number) => formatTenge(n).replace(/[\u00a0\u202f]/g, ' ')

const CASES: Array<{ year: NormsYear; numbers: number[]; opvr: [string, string] }> = [
  { year: 2026, numbers: [40_000, 8_500, 2_975, 4_250, 5_950, 21_675, 61_675, 85_000], opvr: ['3,5%', '3.5%'] },
  { year: 2027, numbers: [40_000, 11_000, 4_950, 5_500, 7_700, 29_150, 69_150, 110_000], opvr: ['4,5%', '4.5%'] },
]

describe('NalogiTool server render by year', () => {
  for (const c of CASES) {
    for (const lang of TOOL_LANGS) {
      it(`${c.year} ${lang}: default state uses the norms of the year`, () => {
        const markup = html(lang, c.year)
        const t = nalogiDictFor(c.year)[lang]
        const text = plain(markup)
        expect(markup).toContain(t.h1)
        expect(t.h1).toContain(String(c.year))
        for (const v of c.numbers) expect(text, `${lang}: ${v}`).toContain(tenge(v))
        expect(text).toContain(lang === 'en' ? c.opvr[1] : c.opvr[0])
        expect(text).not.toMatch(/undefined|NaN|\[object/)
      })
    }
  }

  it('2027 ru: no 2026 contribution amounts left on the page', () => {
    const text = plain(html('ru', 2027))
    for (const v of [5_950, 21_675, 85_000]) expect(text).not.toContain(tenge(v))
    expect(text).not.toMatch(/3,5%/)
  })
})
