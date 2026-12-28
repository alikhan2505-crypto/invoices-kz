import { describe, it, expect } from 'vitest'
import { toolMetadata, toolUrl, toolAlternates, TOOL_LANGS } from '@/lib/tools-i18n'
import { nalogiDict, nalogiDictFor, nalogiFaqJsonLd } from './dict'

// Страховка языковых версий /tools/nalogi (схема — docs/tools-i18n-pattern.md).
const flatten = (o: unknown) =>
  JSON.stringify(o, (_k, v) => {
    if (typeof v !== 'function') return v
    const out = v('X', 'Y')
    return typeof out === 'object' ? `${out.pre}${out.b}${out.post}` : out
  })

describe('nalogi dictionary', () => {
  it('has the same keys in every language', () => {
    const keys = (o: object) => Object.keys(o).sort()
    expect(keys(nalogiDict.kk)).toEqual(keys(nalogiDict.ru))
    expect(keys(nalogiDict.en)).toEqual(keys(nalogiDict.ru))
    expect(nalogiDict.kk.faq).toHaveLength(nalogiDict.ru.faq.length)
    expect(nalogiDict.en.faq).toHaveLength(nalogiDict.ru.faq.length)
  })

  it('keeps the ru title exactly as it was before the split', () => {
    const m = toolMetadata('nalogi', 'ru', nalogiDict.ru.seo)
    expect(m.title).toBe('Калькулятор налогов ИП 2026 — упрощёнка 4% | invoices.kz')
    expect(m.alternates?.canonical).toBe('https://invoices.kz/tools/nalogi')
  })

  it('canonicalises each language to itself with hreflang to all three', () => {
    for (const lang of TOOL_LANGS) {
      const m = toolMetadata('nalogi', lang, nalogiDict[lang].seo)
      expect(m.alternates?.canonical).toBe(toolUrl('nalogi', lang))
      expect(m.alternates?.languages).toEqual(toolAlternates('nalogi'))
    }
  })

  it('uses Kazakh terms, not Russian abbreviations, on the kk page', () => {
    const kk = flatten(nalogiDict.kk)
    expect(kk).not.toMatch(/БИН|НДС|КГД|\bИП\b|ИП |ОПВ|ВОСМС|МЗП|МРП|(^|[^А-ЯЁӘҒҚҢӨҰҮҺІа-яё])СО($|[^А-ЯЁӘҒҚҢӨҰҮҺІа-яё])/)
    for (const term of ['ЖК', 'МЗЖ', 'ЖМЗЖ', 'ӘА', 'МӘМС', 'ЕТЖ', 'АЕК', 'ҚҚС']) expect(kk).toContain(term)
    // Фонд по-казахски МӘСҚ (gfss.kz/kk), русское «ГФСС» в казахском тексте не пишем (вычитка 04.11.2026).
    expect(kk).not.toContain('ГФСС')
    expect(kk).toContain('МӘСҚ')
  })

  it('has no Cyrillic in the English copy apart from the ₸ sign', () => {
    expect(flatten(nalogiDict.en)).not.toMatch(/[А-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/)
  })

  it('explains the two SO readings in every language: GFSS is the main one, the law text is the second', () => {
    for (const lang of TOOL_LANGS) {
      const n = nalogiDict[lang].soNote
      expect(n.title.length).toBeGreaterThan(10)
      const other = n.other('15 000', '61 450', '1 500', '9 000')
      for (const v of ['15 000', '61 450', '1 500', '9 000']) expect(other).toContain(v)
      expect(n.reason).toContain('245')
      expect(n.reason).toMatch(lang === 'en' ? /17 March 2026 and 4 May 2026/ : /17\.03\.2026.*04\.05\.2026/)
      expect(n.corridor).toContain('595 000')
      expect(nalogiDict[lang].formula.soAfterOpv('300 000', '30 000')).toContain('30 000')
    }
  })

  it('names the fund in full the first time: ru and kk long names, en long name', () => {
    expect(nalogiDict.ru.soNote.reason).toContain('Государственного фонда социального страхования (ГФСС)')
    expect(nalogiDict.kk.soNote.reason).toContain('Мемлекеттік әлеуметтік сақтандыру қорының (МӘСҚ)')
    expect(nalogiDict.en.soNote.reason).toContain('State Social Insurance Fund (GFSS)')
  })

  it('the refund advice is soft: no "safe" claim, points to the fund or an accountant', () => {
    expect(nalogiDict.ru.soNote.advice).toContain('подлежит возврату по заявлению')
    expect(nalogiDict.ru.soNote.advice).toContain('ГФСС')
    for (const lang of TOOL_LANGS) {
      expect(nalogiDict[lang].soNote.advice).not.toMatch(/безопасно|қауіпсіз|safe/i)
    }
    expect(nalogiDict.ru.soNote.other('A', 'B', 'C', 'D')).toContain('по буквальному тексту закона')
  })

  it('new SO prose has no em or en dashes and the English one has no hyphen-as-dash', () => {
    for (const lang of TOOL_LANGS) {
      const n = nalogiDict[lang].soNote
      const text = JSON.stringify(Object.values(n).map(v => (typeof v === 'function' ? v('X', 'Y', 'Z', 'W') : v)))
      expect(text).not.toMatch(/[‒-―−]/)
    }
    const en = JSON.stringify(Object.values(nalogiDict.en.soNote).map(v => (typeof v === 'function' ? v('X', 'Y', 'Z', 'W') : v)))
    expect(en).not.toMatch(/ - /)
  })

  it('formats the effective rate with the language decimal separator', () => {
    expect(nalogiDict.ru.decimalSeparator).toBe(',')
    expect(nalogiDict.kk.decimalSeparator).toBe(',')
    expect(nalogiDict.en.decimalSeparator).toBe('.')
  })

  it('points the kk page to the Kazakh guide', () => {
    expect(nalogiDict.kk.guideHref).toBe('/guides/kk/nalogi-ip-uproshchenka-2026')
    expect(nalogiDict.ru.guideHref).toBe('/guides/nalogi-ip-uproshchenka-2026')
  })

  it('builds an escaped FAQPage JSON-LD that matches the visible questions', () => {
    for (const lang of TOOL_LANGS) {
      const raw = nalogiFaqJsonLd(lang)
      expect(raw).not.toContain('<')
      const data = JSON.parse(raw)
      expect(data['@type']).toBe('FAQPage')
      expect(data.mainEntity.map((q: { name: string }) => q.name)).toEqual(nalogiDict[lang].faq.map(f => f.q))
    }
  })
})

// Задача № 34: с 01.01.2027 калькулятор берёт нормы 2027 года (МЗП 110 000, МРП 4 693,
// ОПВР 4,5%, ВОСМС 7 700). Тексты 2026 года не меняются ни на букву.
describe('nalogi dictionary by year', () => {
  const d26 = nalogiDictFor(2026)
  const d27 = nalogiDictFor(2027)

  it('2026 keeps the current wording and numbers', () => {
    expect(d26).toBe(nalogiDict)
    expect(d26.ru.h1).toBe('Налоги ИП на упрощёнке — 2026')
    expect(d26.ru.opvrRow).toBe('ОПВР — 3,5% (1975 г.р. и младше)')
    expect(d26.ru.faq[2].a).toContain('ОПВР 3,5%')
    expect(d26.ru.faq[2].a).toContain('фиксированно 5 950 ₸ в месяц')
    expect(d26.ru.faq[3].a).toContain('ВОСМС 5 950 ₸')
    expect(d26.ru.faq[4].a).toBe('Лимит — 600 000 МРП в год: при МРП 2026 года 4 325 ₸ это 2 595 000 000 ₸.')
    expect(d26.ru.disclaimer).toContain('Расчёт по ставкам 2026 года (НК № 214-VIII, МЗП 85 000 ₸)')
    expect(d26.ru.soNote.corridor).toContain('примерно 595 000 ₸')
    expect(d26.kk.faq[4].a).toBe('Шек — жылына 600 000 АЕК: 2026 жылғы АЕК 4 325 ₸ болғанда бұл 2 595 000 000 ₸.')
    expect(d26.en.disclaimer).toContain('minimum wage 85 000 ₸; MCI is the monthly calculation index, 4 325 ₸')
  })

  it('2027 uses the 2027 norms in ru', () => {
    expect(toolMetadata('nalogi', 'ru', d27.ru.seo).title).toBe('Калькулятор налогов ИП 2027 — упрощёнка 4% | invoices.kz')
    expect(d27.ru.h1).toBe('Налоги ИП на упрощёнке — 2027')
    expect(d27.ru.opvrRow).toBe('ОПВР — 4,5% (1975 г.р. и младше)')
    expect(d27.ru.faq[0].q).toBe('Какой налог платит ИП на упрощёнке в 2027 году?')
    expect(d27.ru.faq[2].a).toContain('ОПВР 4,5%')
    expect(d27.ru.faq[2].a).toContain('фиксированно 7 700 ₸ в месяц')
    expect(d27.ru.faq[3].a).toContain('ВОСМС 7 700 ₸')
    expect(d27.ru.faq[4].a).toBe('Лимит — 600 000 МРП в год: при МРП 2027 года 4 693 ₸ это 2 815 800 000 ₸.')
    expect(d27.ru.disclaimer).toContain('Расчёт по ставкам 2027 года (НК № 214-VIII, МЗП 110 000 ₸)')
    expect(d27.ru.soNote.corridor).toContain('примерно 770 000 ₸')
  })

  it('2027 uses the 2027 norms in kk and en', () => {
    expect(d27.kk.h1).toBe('Оңайлатылған декларациядағы ЖК салықтары — 2027')
    expect(d27.kk.opvrRow).toBe('ЖМЗЖ — 4,5% (1975 жылы және одан кейін туғандар)')
    expect(d27.kk.faq[4].a).toBe('Шек — жылына 600 000 АЕК: 2027 жылғы АЕК 4 693 ₸ болғанда бұл 2 815 800 000 ₸.')
    expect(d27.kk.disclaimer).toContain('2027 жылғы мөлшерлемелер бойынша есептелді (СК № 214-VIII, ЕТЖ 110 000 ₸)')
    expect(d27.en.opvrRow).toBe('OPVR — additional pension, 4.5% (born 1975 or later)')
    expect(d27.en.faq[4].a).toBe('The limit is 600 000 MCI a year: at the 2027 MCI of 4 693 ₸ that is 2 815 800 000 ₸.')
    expect(d27.en.disclaimer).toContain('Based on 2027 rates (Tax Code No. 214-VIII, minimum wage 110 000 ₸; MCI is the monthly calculation index, 4 693 ₸)')
  })

  it('2027 has no 2026 numbers left', () => {
    for (const lang of TOOL_LANGS) {
      const s = flatten(d27[lang])
      expect(s, lang).not.toMatch(/3[,.]5\s?%|5 950|4 325|85 000|595 000|2 595 000 000|43 250 000/)
      // 2026 остаётся только в датах писем ГФСС, в «Налоговый кодекс 2026» и в адресе гайда.
      const rest = s
        .replace(/17\.03\.2026|04\.05\.2026|17 March 2026|4 May 2026/g, '')
        .replace(/кодекс[а-яәіңғүұқөһ]* 2026|Кодексі 2026|кодексі 2026|2026 Tax Code|Tax Code 2026|tax code 2026/gi, '')
        .replace(/1 января 2026|2026 жылғы 1 қаңтардан|1 January 2026/g, '')
        .replace(/uproshchenka-2026/g, '')
      expect(rest, lang).not.toContain('2026')
    }
  })

  it('2027 keeps the same keys and the same number of questions', () => {
    const keys = (o: object) => Object.keys(o).sort()
    for (const lang of TOOL_LANGS) {
      expect(keys(d27[lang])).toEqual(keys(d26.ru))
      expect(d27[lang].faq).toHaveLength(d26[lang].faq.length)
    }
  })

  it('FAQ JSON-LD follows the year', () => {
    expect(nalogiFaqJsonLd('ru', 2027)).toContain('7 700')
    expect(nalogiFaqJsonLd('ru', 2027)).not.toContain('5 950')
    expect(nalogiFaqJsonLd('ru')).toBe(nalogiFaqJsonLd('ru', 2026))
  })
})
