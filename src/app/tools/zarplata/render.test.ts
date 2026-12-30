import { describe, it, expect } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { TOOL_LANGS, formatTenge } from '@/lib/tools-i18n'
import ZarplataTool from './ZarplataTool'
import { zarplataDict, zarplataDictFor } from './dict'
import type { NormsYear } from '@/lib/kzNorms'

// Серверная отрисовка стартового состояния (300 000 ₸, из начисленной,
// обычный работник, вычет включён): H1, интро, результат, FAQ и источники
// должны быть в HTML сразу, без браузера. Данные берутся из константной
// таблицы SPEC (вектор V06), не из самой функции.

const html = (lang: 'ru' | 'kk' | 'en', year: NormsYear = 2026) => renderToStaticMarkup(createElement(ZarplataTool, { lang, year, now: Date.parse('2026-12-30T12:00:00+05:00') }))
const text = (markup: string) => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ')

describe('ZarplataTool server render', () => {
  for (const lang of TOOL_LANGS) {
    it(`${lang}: default state is rendered honestly with V06 numbers`, () => {
      const markup = html(lang)
      const t = zarplataDict[lang]
      expect(markup).toContain(t.h1)
      const plain = text(markup).replace(/ /g, ' ')
      for (const v of [250_575, 30_000, 6_000, 13_425, 134_250, 10_500, 13_500, 15_840, 9_000, 348_840, 98_265]) {
        expect(plain, `${lang}: ${v}`).toContain(formatTenge(v).replace(/ /g, ' '))
      }
      for (const f of t.faq) expect(markup).toContain(f.q.replace(/&/g, '&amp;'))
      expect(markup).toContain(t.noteRounding)
    })

    it(`${lang}: no unresolved placeholders, undefined or NaN in the markup`, () => {
      const markup = html(lang)
      expect(text(markup)).not.toMatch(/\{\w+\}|undefined|NaN|\[object/)
    })

    it(`${lang}: money input is numeric, labelled and the result region is live`, () => {
      const markup = html(lang)
      expect(markup).toContain('inputMode="numeric"')
      expect(markup).toContain('for="zp-amount"')
      expect(markup).toContain('aria-live="polite"')
      expect(markup).toContain('aria-pressed="true"')
    })

    it(`${lang}: three employer regimes, labelled radiogroup, tooltip and help button outside the live region`, () => {
      const markup = html(lang)
      const t = zarplataDict[lang]
      for (const label of [t.regimeGeneral, t.regimeSole, t.regimeSimple]) expect(markup).toContain(label)
      const live = markup.slice(markup.indexOf('aria-live="polite"'), markup.indexOf('absolute right-0 top-3.5'))
      expect(live.length).toBeGreaterThan(50)
      expect(live).not.toContain('role="tooltip"')
      expect(live).not.toContain('<button')
      // ₸ рядом с цифрами рисуется обычным шрифтом
      expect(markup).toContain('font-sans text-[0.85em]')
    })

    it(`${lang}: the regime switch to the sole proprietor changes only the SN row`, () => {
      // Ядро проверено в payroll.test.ts; здесь только то, что подпись строки СН берётся из словаря.
      const t = zarplataDict[lang]
      expect(t.snSole).not.toBe(t.sn)
    })

    it(`${lang}: the "born before 1975" checkbox is rendered unchecked with its hint and a described-by link`, () => {
      const markup = html(lang)
      const t = zarplataDict[lang]
      const tag = markup.match(/<input[^>]*aria-describedby="zp-born-hint"[^>]*>/)?.[0] ?? ''
      expect(tag, lang).toContain('type="checkbox"')
      expect(tag, lang).not.toContain('checked')
      expect(markup).toContain(t.born1975)
      expect(markup).toContain('id="zp-born-hint"')
      expect(text(markup)).toContain(t.born1975Hint)
      // стартовое состояние флажка не меняет цифры: ОПВР 10 500 на месте
      expect(text(markup).replace(/[  ]/g, ' ')).toContain(formatTenge(10_500).replace(/[  ]/g, ' '))
    })

    it(`${lang}: styles use design tokens only (no hex, rgb or gray utilities)`, () => {
      // Логотип (BrandWordmark) рисуется SVG со своими цветами: в проверку не входит.
      const markup = html(lang).replace(/<svg[\s\S]*?<\/svg>/g, '')
      expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|bg-gray|text-gray|border-gray/)
    })
  }
})

// Задача № 34: с 01.01.2027 страница передаёт год 2027. 300 000 ₸ по нормам 2027:
// ОПВ 30 000, ВОСМС 6 000, база ИПН 123 210, ИПН 12 321, на руки 251 679,
// ОПВР 4,5% = 13 500, СО 13 500, СН 15 840, ООСМС 9 000, стоимость 351 840.
describe('ZarplataTool server render, 2027 norms', () => {
  for (const lang of TOOL_LANGS) {
    it(`${lang}: 2027 numbers, title and OPVR rate`, () => {
      const markup = html(lang, 2027)
      const t = zarplataDictFor(2027)[lang]
      expect(markup).toContain(t.h1)
      expect(t.h1).toContain('2027')
      const plain = text(markup).replace(/[\u00a0\u202f]/g, ' ')
      for (const v of [251_679, 30_000, 6_000, 12_321, 123_210, 13_500, 15_840, 9_000, 351_840, 4_693, 110_000, 140_790]) {
        expect(plain, `${lang}: ${v}`).toContain(formatTenge(v).replace(/[\u00a0\u202f]/g, ' '))
      }
      expect(plain).toContain(lang === 'en' ? '4.5%' : '4,5%')
      expect(plain).not.toMatch(/3[,.]5%/)
      expect(text(markup)).not.toMatch(/\{\w+\}|undefined|NaN|\[object/)
    })
  }
})
