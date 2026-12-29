import { afterEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { formatDate, formatDateTime, localizeDate } from './date'
import { aiAgentSetupDict } from './i18n/aiAgentSetup'
import ResumeDraft from '@/app/ai-agent/setup/ResumeDraft'

// Находка qa 29.12.2026: в Chrome нет казахских данных Intl, на kk видно
// «2026 M12» и «M12 29, TUE». Node казахский знает, поэтому ниже Intl для kk
// подменён: любой вызов с kk-KZ отдаёт мусор, как в Chrome.
const MONTHS = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан']
const MONTHS_SHORT = ['қаң.', 'ақп.', 'нау.', 'сәу.', 'мам.', 'мау.', 'шіл.', 'там.', 'қыр.', 'қаз.', 'қар.', 'жел.']
const WEEKDAYS = ['дүйсенбі', 'сейсенбі', 'сәрсенбі', 'бейсенбі', 'жұма', 'сенбі', 'жексенбі']
const ALMATY = 'Asia/Almaty'
const at = new Date('2026-12-29T10:30:00Z')

function breakKazakhIntl() {
  for (const name of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString'] as const) {
    const real = Date.prototype[name] as (l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) => string
    vi.spyOn(Date.prototype, name).mockImplementation(function (this: Date, l?: Intl.LocalesArgument, o?: Intl.DateTimeFormatOptions) {
      return String(l).startsWith('kk') ? '2026 M12 29, TUE' : real.call(this, l, o)
    })
  }
}
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs() })

describe('localizeDate на казахском', () => {
  it('виды из планировщика, списка агентов и черновиков', () => {
    breakKazakhIntl()
    const kk = (o: Parameters<typeof localizeDate>[2]) => localizeDate(at, 'kk-KZ', { timeZone: ALMATY, ...o })
    expect(kk({ dateStyle: 'medium', timeStyle: 'short' })).toBe('29 жел. 2026 ж., 15:30')
    expect(kk({ weekday: 'long', day: 'numeric', month: 'long' })).toBe('сейсенбі, 29 желтоқсан')
    expect(kk({ hour: '2-digit', minute: '2-digit' })).toBe('15:30')
    expect(kk({ month: 'long', year: 'numeric' })).toBe('желтоқсан 2026')
    expect(kk({ day: 'numeric', month: 'short' })).toBe('29 жел.')
    expect(kk({ day: 'numeric', month: 'long', year: 'numeric' })).toBe('29 желтоқсан 2026 ж.')
    expect(kk({ day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })).toBe('29 желтоқсан, 15:30')
  })

  it('все 12 месяцев, полные и короткие', () => {
    MONTHS.forEach((name, m) => {
      const d = new Date(Date.UTC(2026, m, 15, 7))
      expect(localizeDate(d, 'kk-KZ', { timeZone: ALMATY, day: 'numeric', month: 'long' })).toBe(`15 ${name}`)
      expect(localizeDate(d, 'kk-KZ', { timeZone: ALMATY, day: 'numeric', month: 'short' })).toBe(`15 ${MONTHS_SHORT[m]}`)
    })
  })

  it('все 7 дней недели', () => {
    // 28.12.2026 понедельник
    WEEKDAYS.forEach((name, i) => {
      const d = new Date(Date.UTC(2026, 11, 28 + i, 7))
      expect(localizeDate(d, 'kk-KZ', { timeZone: ALMATY, weekday: 'long', day: 'numeric', month: 'long' })).toMatch(new RegExp(`^${name}, `))
    })
  })

  it('граница суток по Алматы: 31 декабря 19:30 UTC это уже 1 января, пятница', () => {
    const o = { timeZone: ALMATY, weekday: 'long', day: 'numeric', month: 'long' } as const
    expect(localizeDate(new Date('2026-12-31T18:59:00Z'), 'kk-KZ', o)).toBe('бейсенбі, 31 желтоқсан')
    expect(localizeDate(new Date('2026-12-31T19:30:00Z'), 'kk-KZ', o)).toBe('жұма, 1 қаңтар')
    expect(localizeDate(new Date('2026-12-31T19:30:00Z'), 'kk-KZ', { timeZone: ALMATY, dateStyle: 'medium', timeStyle: 'short' }))
      .toBe('1 қаң. 2027 ж., 00:30')
  })

  it('заголовок месяца из местной даты не сдвигает месяц ни в одном поясе', () => {
    for (const tz of ['Asia/Almaty', 'UTC', 'America/Los_Angeles', 'Pacific/Kiritimati']) {
      vi.stubEnv('TZ', tz)
      MONTHS.forEach((name, m) => {
        expect(localizeDate(new Date(2026, m, 1), 'kk-KZ', { month: 'long', year: 'numeric' }), tz).toBe(`${name} 2026`)
      })
    }
  })

  it('formatDate и formatDateTime на kk тоже без ведущего нуля в числе', () => {
    expect(formatDate('2026-10-05', 'kk')).toBe('5 қаз. 2026 ж.')
    expect(formatDateTime('2026-10-05T04:03:00Z', 'kk')).toBe('5 қаз. 2026 ж., 09:03')
  })

  it('битая дата не роняет страницу', () => {
    expect(localizeDate(new Date('нет'), 'kk-KZ', { day: 'numeric', month: 'long' })).toBe('Invalid Date')
  })
})

describe('ru и en без изменений', () => {
  it('ровно те строки, что были до правки', () => {
    const z = { timeZone: ALMATY }
    const full = { day: 'numeric', month: 'long', year: 'numeric' } as const
    const created = { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' } as const
    expect(localizeDate(at, 'ru-KZ', { ...z, dateStyle: 'medium', timeStyle: 'short' })).toBe('29 дек. 2026 г., 15:30')
    expect(localizeDate(at, 'ru-KZ', { ...z, weekday: 'long', day: 'numeric', month: 'long' })).toBe('вторник, 29 декабря')
    expect(localizeDate(at, 'ru-KZ', { ...z, hour: '2-digit', minute: '2-digit' })).toBe('15:30')
    expect(localizeDate(at, 'ru-KZ', { ...z, day: 'numeric', month: 'short' })).toBe('29 дек.')
    for (const l of ['ru-RU', 'ru-KZ', 'en-GB', 'en-US']) {
      expect(localizeDate(at, l, full)).toBe(at.toLocaleDateString(l, full))
      expect(localizeDate(at, l, created)).toBe(at.toLocaleString(l, created))
      const month = new Date(2026, 11, 1)
      expect(localizeDate(month, l, { month: 'long', year: 'numeric' })).toBe(month.toLocaleDateString(l, { month: 'long', year: 'numeric' }))
    }
  })
})

describe('места вызова', () => {
  const draft = (lang: 'ru' | 'kk' | 'en') => renderToStaticMarkup(createElement(ResumeDraft, {
    s: aiAgentSetupDict[lang], lang, headingRef: null, onResume: () => {}, onNew: () => {},
    drafts: [{ id: '1', name: 'A', createdAt: at.toISOString() }, { id: '2', name: 'B', createdAt: at.toISOString() }],
  }))

  it('ResumeDraft: kk словами, ru и en прежние', () => {
    vi.stubEnv('TZ', ALMATY)
    const o = { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' } as const
    const ru = at.toLocaleString('ru-RU', o)
    const en = at.toLocaleString('en-US', o)
    breakKazakhIntl()
    expect(draft('kk')).toContain('29 желтоқсан, 15:30')
    expect(draft('kk')).not.toMatch(/M12|TUE/)
    expect(draft('ru')).toContain(ru)
    expect(draft('en')).toContain(en)
  })

  it('планировщик и список агентов не зовут Intl для дат напрямую', () => {
    for (const file of ['src/app/planner/[slug]/page.tsx', 'src/app/ai-agent/page.tsx', 'src/app/ai-agent/setup/ResumeDraft.tsx']) {
      const src = readFileSync(file, 'utf8')
      const direct = src.match(/toLocale(Date|Time)String\(|toLocaleString\((?!'ru-RU'\))|DateTimeFormat/g) ?? []
      expect(direct, file).toEqual([])
      expect(src.includes('localizeDate('), file).toBe(true)
    }
  })
})
