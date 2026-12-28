import { describe, expect, it } from 'vitest'
import {
  CIVIL_CODE,
  KP_CHECKED,
  KP_EXAMPLE_DATE,
  KP_EXAMPLE_NOTE_KK,
  KP_EXAMPLE_NOTE_RU,
  KP_EXAMPLE_NUMBER,
  KP_EXAMPLE_ROWS,
  KP_EXAMPLE_VALID_UNTIL,
  KP_GUIDE,
  KP_REVIEW_BEFORE,
  KP_SLUG,
  KP_VAT_RATE,
  kpExample,
} from './kpObrazec'
import { getGuide } from './guides'
import { isKkUnderReview } from './kkReview'
import {
  SAMPLE_BY_LANG,
  SAMPLE_DATE,
  SAMPLE_NET,
  SAMPLE_NOTE,
  SAMPLE_NUMBER,
  SAMPLE_ROWS,
  SAMPLE_TOTAL,
  SAMPLE_VALID_UNTIL,
  SAMPLE_VAT,
} from '@/app/tools/kp/sample'
import { kpUnitLabel } from './kpI18n'

const words = (s: string) => s.trim().split(/\s+/).length

describe('коммерческое предложение: правовая основа', () => {
  it('статьи 395 «Оферта» и 396 «Акцепт» Гражданского кодекса РК (Общая часть)', () => {
    expect(CIVIL_CODE.articleOffer).toBe(395)
    expect(CIVIL_CODE.articleAcceptance).toBe(396)
    expect(CIVIL_CODE.docId).toBe('K940001000_')
  })

  it('страница свежая (иначе перепроверить статьи и ставку НДС на adilet и обновить KP_CHECKED)', () => {
    expect(KP_CHECKED).toBe('2026-12-15')
    expect(new Date().toISOString().slice(0, 10) < KP_REVIEW_BEFORE).toBe(true)
  })

  it('FAQ называет статьи 395 и 396 и не говорит, что КП ни к чему не обязывает', () => {
    const ru = (KP_GUIDE.ru.faq ?? []).map(f => f.a).join(' ')
    expect(ru).toContain('395')
    expect(ru).toContain('396')
    expect(ru).not.toMatch(/ни к чему не обязывает/)
    const kk = (KP_GUIDE.kk.faq ?? []).map(f => f.a).join(' ')
    expect(kk).toContain('395')
    expect(kk).toContain('396')
  })
})

describe('коммерческое предложение: пример совпадает с образцом PDF на /tools/kp', () => {
  const ex = kpExample()
  it('итог 175 000, НДС 16% из суммы 24 138, без НДС 150 862', () => {
    expect(ex.total).toBe(175_000)
    expect(ex.vatTotal).toBe(24_138)
    expect(ex.netTotal).toBe(150_862)
    expect(KP_VAT_RATE).toBe(16)
  })
  it('те же цифры, даты, строки и примечание, что в образце инструмента', () => {
    expect(ex.total).toBe(SAMPLE_TOTAL)
    expect(ex.vatTotal).toBe(SAMPLE_VAT)
    expect(ex.netTotal).toBe(SAMPLE_NET)
    expect(KP_EXAMPLE_NUMBER).toBe(SAMPLE_NUMBER)
    expect(KP_EXAMPLE_DATE).toBe(SAMPLE_DATE)
    expect(KP_EXAMPLE_VALID_UNTIL).toBe(SAMPLE_VALID_UNTIL)
    expect(KP_EXAMPLE_NOTE_RU).toBe(SAMPLE_NOTE)
    expect(KP_EXAMPLE_NOTE_KK).toBe(SAMPLE_BY_LANG.kk.note)
    expect(KP_EXAMPLE_ROWS.map(r => r.name)).toEqual(SAMPLE_ROWS.map(r => r.name))
    expect(KP_EXAMPLE_ROWS.map(r => r.nameKk)).toEqual(SAMPLE_BY_LANG.kk.rows.map(r => r.name))
    expect(KP_EXAMPLE_ROWS.map(r => String(r.price))).toEqual(SAMPLE_ROWS.map(r => r.price))
  })
  it('единицы по-казахски те же, что печатает инструмент', () => {
    expect(KP_EXAMPLE_ROWS.map(r => r.unitKk)).toEqual(SAMPLE_ROWS.map(r => kpUnitLabel(r.unit, 'kk')))
  })
})

describe('коммерческое предложение: запись в реестре', () => {
  it('зарегистрирован; гайд «счёт, АВР, накладная и КП» ссылается на него', () => {
    expect(getGuide(KP_SLUG)).toBe(KP_GUIDE)
    expect(getGuide('dokumenty-ip-kazakhstan')?.relatedGuides).toContain(KP_SLUG)
    for (const slug of KP_GUIDE.relatedGuides) expect(getGuide(slug), slug).toBeDefined()
  })

  for (const lang of ['ru', 'kk'] as const) {
    it(`${lang}: title <= 60, description <= 155, summary 40-60 слов, 5 FAQ`, () => {
      const c = KP_GUIDE[lang]
      expect(c.title.length).toBeLessThanOrEqual(60)
      expect(c.description.length).toBeLessThanOrEqual(155)
      expect(words(c.summary ?? '')).toBeGreaterThanOrEqual(40)
      expect(words(c.summary ?? '')).toBeLessThanOrEqual(60)
      expect(c.faq).toHaveLength(5)
    })
    it(`${lang}: без длинных и средних тире и эмодзи`, () => {
      const c = KP_GUIDE[lang]
      for (const s of [c.title, c.description, c.shortTitle, c.summary ?? '', ...(c.faq ?? []).flatMap(f => [f.q, f.a])]) {
        expect(s).not.toMatch(/[—–]/)
        expect(s).not.toMatch(/\p{Extended_Pictographic}/u)
      }
    })
  }

  it('kk: термины по вычитке 29.11.2026 и 29.12.2026, ни казахская, ни русская страница не на проверке', () => {
    const kk = [KP_GUIDE.kk.summary ?? '', ...(KP_GUIDE.kk.faq ?? []).map(f => f.a)].join(' ')
    expect(kk).not.toMatch(/кеңестік|ғылымдық|тұтас нөмірлеу/)
    expect(isKkUnderReview(`/guides/kk/${KP_SLUG}`)).toBe(false)
    expect(isKkUnderReview(`/guides/${KP_SLUG}`)).toBe(false)
  })
})
