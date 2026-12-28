import { describe, expect, it } from 'vitest'
import {
  COMMON_KNP,
  ECONOMY_SECTORS,
  NBK_CODES_RULES,
  SCHET_CHECKED,
  SCHET_EXAMPLE_IIK,
  SCHET_GUIDE,
  SCHET_REVIEW_BEFORE,
  SCHET_SLUG,
  SCHET_VAT_RATE,
  schetExample,
} from './schetObrazec'
import { getGuide } from './guides'
import { isKkUnderReview } from './kkReview'
import { KBE_COMPANY, KBE_INDIVIDUAL } from './kbe'

const words = (s: string) => s.trim().split(/\s+/).length

describe('счёт на оплату: коды Нацбанка', () => {
  it('Правила № 203 от 31.08.2016, приложение 2 в редакции № 74 от 27.08.2022, последние изменения № 81 от 03.07.2026', () => {
    expect(NBK_CODES_RULES.number).toBe(203)
    expect(NBK_CODES_RULES.registration).toBe(14365)
    expect(NBK_CODES_RULES.appendix2RevisedBy).toEqual({ date: '2022-08-27', number: 74 })
    expect(NBK_CODES_RULES.appendix2LastChange).toEqual({ date: '2026-07-03', number: 81 })
  })

  it('сектора 1-9 по приложению 1; ТОО = 7, домашние хозяйства = 9', () => {
    expect(ECONOMY_SECTORS.map(s => s.code)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(ECONOMY_SECTORS.find(s => s.code === 7)?.ru).toBe('Негосударственные нефинансовые организации')
    expect(ECONOMY_SECTORS.find(s => s.code === 9)?.ru).toBe('Домашние хозяйства')
  })

  it('КБе в тексте совпадает с подсказкой инструмента (17 ТОО, 19 ИП)', () => {
    expect(KBE_COMPANY).toBe('17')
    expect(KBE_INDIVIDUAL).toBe('19')
    const kbeFaq = (SCHET_GUIDE.ru.faq ?? []).find(f => f.q.includes('КБе'))?.a ?? ''
    expect(kbeFaq).toContain('17')
    expect(kbeFaq).toContain('19')
  })

  it('коды назначения платежа трёхзначные и уникальные; кода 849 в действующей таблице нет', () => {
    const codes = COMMON_KNP.map(k => k.code)
    expect(new Set(codes).size).toBe(codes.length)
    for (const c of codes) expect(c).toMatch(/^\d{3}$/)
    expect(codes).toContain('710')
    expect(codes).toContain('859')
    expect(codes).not.toContain('849')
  })

  it('страница свежая (иначе перепроверить таблицу кодов на adilet и обновить SCHET_CHECKED)', () => {
    expect(SCHET_CHECKED).toBe('2026-11-30')
    expect(new Date().toISOString().slice(0, 10) < SCHET_REVIEW_BEFORE).toBe(true)
  })
})

describe('счёт на оплату: пример', () => {
  const ex = schetExample()
  it('итог 200 000: 2 × 75 000 + 4 × 12 500; НДС 16% из суммы 27 586', () => {
    expect(ex.total).toBe(200_000)
    expect(ex.vatTotal).toBe(27_586)
    expect(ex.netTotal).toBe(172_414)
    expect(SCHET_VAT_RATE).toBe(16)
  })
  it('ИИК примера в формате KZ + 18 знаков', () => {
    expect(SCHET_EXAMPLE_IIK).toMatch(/^KZ[0-9A-Z]{18}$/)
  })
})

describe('счёт на оплату: запись в реестре', () => {
  it('зарегистрирован; «как выставить счёт» ссылается на него', () => {
    expect(getGuide(SCHET_SLUG)).toBe(SCHET_GUIDE)
    expect(getGuide('kak-vystavit-schet-ip')?.relatedGuides).toContain(SCHET_SLUG)
    for (const slug of SCHET_GUIDE.relatedGuides) expect(getGuide(slug), slug).toBeDefined()
  })

  for (const lang of ['ru', 'kk'] as const) {
    it(`${lang}: title <= 60, description <= 155, summary 40-60 слов, 5 FAQ`, () => {
      const c = SCHET_GUIDE[lang]
      expect(c.title.length).toBeLessThanOrEqual(60)
      expect(c.description.length).toBeLessThanOrEqual(155)
      expect(words(c.summary ?? '')).toBeGreaterThanOrEqual(40)
      expect(words(c.summary ?? '')).toBeLessThanOrEqual(60)
      expect(c.faq).toHaveLength(5)
    })
    it(`${lang}: без длинных и средних тире и эмодзи`, () => {
      const c = SCHET_GUIDE[lang]
      for (const s of [c.title, c.description, c.shortTitle, c.summary ?? '', ...(c.faq ?? []).flatMap(f => [f.q, f.a])]) {
        expect(s).not.toMatch(/[—–]/)
        expect(s).not.toMatch(/\p{Extended_Pictographic}/u)
      }
    })
  }

  it('kk: термины по вычитке 29.11.2026 и 29.12.2026, ни одна страница не на проверке', () => {
    const kk = [SCHET_GUIDE.kk.summary ?? '', ...(SCHET_GUIDE.kk.faq ?? []).map(f => f.a), ...COMMON_KNP.map(k => k.kk)].join(' ')
    expect(kk).not.toMatch(/кеңестік|ғылымдық|тұтас нөмірлеу/)
    expect(isKkUnderReview(`/guides/kk/${SCHET_SLUG}`)).toBe(false)
  })
})
