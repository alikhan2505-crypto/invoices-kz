import { describe, expect, it } from 'vitest'
import {
  AVR_APPENDIX,
  AVR_CHECKED,
  AVR_COLUMNS,
  AVR_EXAMPLE_TOTAL_WORDS,
  AVR_FOOTER_FIELDS,
  AVR_GUIDE,
  AVR_HEADER_FIELDS,
  AVR_HEADER_LINE,
  AVR_REVIEW_BEFORE,
  AVR_RULES_POINT,
  AVR_SLUG,
  AVR_VAT_RATE,
  avrExample,
  avrVatFromGross,
} from './avrR1'
import { amountInWordsKzt } from './amountWords'
import { getGuide, GUIDES } from './guides'
import { isKkUnderReview } from './kkReview'
import { SAMPLE_DOWNLOADS } from './tools-i18n/sampleDownload'

const ALL_FIELDS = [...AVR_HEADER_FIELDS, ...AVR_COLUMNS, ...AVR_FOOTER_FIELDS]
const words = (s: string) => s.trim().split(/\s+/).length

describe('АВР (форма Р-1): реквизиты актов', () => {
  it('приложение 50, добавлено приказом № 402, редакция № 458; Правила, пункт 27', () => {
    expect(AVR_APPENDIX.number).toBe(50)
    expect(AVR_APPENDIX.addedBy).toEqual({ date: '2013-08-19', number: 402 })
    expect(AVR_APPENDIX.revisedBy).toEqual({ date: '2014-10-27', number: 458 })
    expect(AVR_RULES_POINT).toBe(27)
    expect(AVR_HEADER_LINE).toContain('Приложение 50')
    expect(AVR_HEADER_LINE).toContain('№ 562')
    expect(AVR_HEADER_LINE).toContain('форма Р-1')
  })

  it('ставка НДС 16%', () => {
    expect(AVR_VAT_RATE).toBe(16)
  })

  it('страница свежая (иначе перепроверить на adilet редакцию формы Р-1 и проект изменений приказа № 562, обновить AVR_CHECKED)', () => {
    expect(AVR_CHECKED).toBe('2026-11-29')
    expect(new Date().toISOString().slice(0, 10) < AVR_REVIEW_BEFORE).toBe(true)
  })
})

describe('АВР: поля формы', () => {
  it('в таблице восемь граф с номерами 1-8 подряд', () => {
    expect(AVR_COLUMNS.map(c => c.n)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('шапка и низ бланка в порядке приложения 50', () => {
    expect(AVR_HEADER_FIELDS.map(f => f.key)).toEqual(['customer', 'customerId', 'executor', 'executorId', 'contract', 'number', 'date'])
    expect(AVR_FOOTER_FIELDS.map(f => f.key)).toEqual(['stocks', 'attachment', 'handed', 'accepted', 'stamp', 'signDate'])
  })

  it('у каждого поля есть русское и казахское пояснение, ключи уникальны', () => {
    const keys = ALL_FIELDS.map(f => f.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const f of ALL_FIELDS) {
      expect(f.official.length, f.key).toBeGreaterThan(0)
      expect(f.ru.how.length, f.key).toBeGreaterThan(10)
      expect(f.kk.label.length, f.key).toBeGreaterThan(0)
      expect(f.kk.how.length, f.key).toBeGreaterThan(10)
    }
  })

  it('казахские названия по казахскому тексту приказа: Тапсырыс беруші, Орындаушы, Жиыны нет, М.О.', () => {
    const kk = (key: string) => ALL_FIELDS.find(f => f.key === key)?.kk.label ?? ''
    expect(kk('customer')).toMatch(/^Тапсырыс беруші/)
    expect(kk('executor')).toMatch(/^Орындаушы/)
    expect(kk('stamp')).toBe('М.О.')
    expect(kk('signDate')).toBe('Жұмыстарға (қызметтерге) қол қойған (қабылдаған) күні')
    // В казахском тексте на adilet слово «кіші» набрано с латинской i; у нас казахская і.
    expect(kk('name')).toContain('кіші')
    expect(kk('name')).not.toMatch(/[a-z]/)
  })

  it('в текстах полей нет длинных и средних тире и эмодзи', () => {
    for (const f of ALL_FIELDS) {
      for (const s of [f.official, f.ru.how, f.kk.label, f.kk.how]) {
        expect(s, f.key).not.toMatch(/[—–]/)
        expect(s, f.key).not.toMatch(/\p{Extended_Pictographic}/u)
      }
    }
  })
})

describe('АВР: пример', () => {
  const ex = avrExample()

  it('итог 290 000: 250 000 + 40 000', () => {
    expect(ex.lines.map(l => l.amount)).toEqual([250_000, 40_000])
    expect(ex.total).toBe(290_000)
  })

  it('НДС 16% выделяется из итога: 40 000, без НДС 250 000', () => {
    expect(ex.vatTotal).toBe(40_000)
    expect(ex.netTotal).toBe(250_000)
    expect(avrVatFromGross(116)).toBe(16)
  })

  it('сумма прописью как в бланке инструмента (amountInWordsKzt)', () => {
    expect(amountInWordsKzt(ex.total)).toBe(AVR_EXAMPLE_TOTAL_WORDS)
  })

  it('у образца для скачивания есть файлы АВР с НДС и без', () => {
    expect(SAMPLE_DOWNLOADS.avr.ru.no_vat.href).toBe('/samples/obrazec-akta-vypolnennyh-rabot.pdf')
    expect(SAMPLE_DOWNLOADS.avr.ru.vat_16.href).toBe('/samples/obrazec-akta-vypolnennyh-rabot-s-nds.pdf')
  })
})

describe('АВР: запись в реестре гайдов', () => {
  it('зарегистрирован, слаг и дата', () => {
    expect(getGuide(AVR_SLUG)).toBe(AVR_GUIDE)
    expect(AVR_GUIDE.updated).toBe(AVR_CHECKED)
    expect(GUIDES.filter(g => g.slug === AVR_SLUG)).toHaveLength(1)
  })

  it('связанные гайды существуют, гайд «документы ИП» ссылается на АВР', () => {
    for (const slug of AVR_GUIDE.relatedGuides) expect(getGuide(slug), slug).toBeDefined()
    expect(getGuide('dokumenty-ip-kazakhstan')?.relatedGuides).toContain(AVR_SLUG)
  })

  for (const lang of ['ru', 'kk'] as const) {
    it(`${lang}: title <= 60, description <= 155, summary 40-60 слов, 5 FAQ с ответами >= 10 слов`, () => {
      const c = AVR_GUIDE[lang]
      expect(c.title.length).toBeLessThanOrEqual(60)
      expect(c.description.length).toBeLessThanOrEqual(155)
      expect(words(c.summary ?? '')).toBeGreaterThanOrEqual(40)
      expect(words(c.summary ?? '')).toBeLessThanOrEqual(60)
      expect(c.faq).toHaveLength(5)
      for (const item of c.faq ?? []) expect(words(item.a), item.q).toBeGreaterThanOrEqual(10)
    })

    it(`${lang}: без длинных и средних тире и эмодзи`, () => {
      const c = AVR_GUIDE[lang]
      const all = [c.title, c.description, c.shortTitle, c.summary ?? '', ...(c.faq ?? []).flatMap(f => [f.q, f.a])]
      for (const s of all) {
        expect(s).not.toMatch(/[—–]/)
        expect(s).not.toMatch(/\p{Extended_Pictographic}/u)
      }
    })

    it(`${lang}: НДС в FAQ посчитан из примера модуля, а не вписан руками`, () => {
      const vatFaq = (AVR_GUIDE[lang].faq ?? []).find(f => /НДС|ҚҚС/.test(f.q))
      // formatTenge ставит неразрывные пробелы между разрядами
      const a = (vatFaq?.a ?? '').replace(/\s/g, ' ')
      expect(a).toContain('290 000')
      expect(a).toContain('40 000')
    })
  }

  it('казахская страница вычитана основателем 29.11.2026: плашки нет', () => {
    expect(isKkUnderReview(`/guides/kk/${AVR_SLUG}`)).toBe(false)
    expect(isKkUnderReview(`/guides/${AVR_SLUG}`)).toBe(false)
  })

  it('kk: термины по вычитке 29.11.2026 (консультациялық, ғылыми, үздіксіз нөмірлеу, жиынтық сома)', () => {
    const fieldsKk = ALL_FIELDS.map(f => f.kk.how).join(' ')
    const copyKk = [AVR_GUIDE.kk.description, AVR_GUIDE.kk.summary ?? '', ...(AVR_GUIDE.kk.faq ?? []).map(f => f.a)].join(' ')
    for (const s of [fieldsKk, copyKk]) {
      // «кеңестік» и «ғылымдық» остаются только в названиях граф из приказа (kk.label)
      expect(s).not.toMatch(/кеңестік|ғылымдық|тұтас нөмірлеу/)
    }
    expect(fieldsKk).toContain('үздіксіз нөмірлеу')
    expect(fieldsKk).toContain('консультациялық')
    expect(fieldsKk).toContain('жиынтық соманың')
  })

  it('не обещает того, чего форма не требует: про строительно-монтажные работы сказано, что форма их исключает', () => {
    expect(AVR_GUIDE.ru.summary).toContain('строительно-монтажных')
    expect(AVR_GUIDE.kk.summary).toContain('Құрылыс-монтаж')
  })
})
