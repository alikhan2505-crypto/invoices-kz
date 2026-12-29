import { describe, expect, it } from 'vitest'
import { formatDate } from './date'
import { invoiceFlowDict } from './i18n/invoiceFlow'
import { invoiceNoteText, withoutDueNote } from './invoiceNote'

const DUE = '2027-01-10'
const NBSP = '\u00a0'
const RU = 'Принимается оплата до 10 янв. 2027 г.'
const KK = 'Төлем 10 қаң. 2027 ж. дейін қабылданады'
const EN = 'Payment accepted until 10 Jan 2027'
// Intl ставит в датах неразрывные пробелы; для сравнения строк они не важны.
const text = (note: unknown, due: string | null = DUE, lang?: 'ru' | 'kk' | 'en') =>
  invoiceNoteText({ note, due_date: due }, lang).replaceAll(NBSP, ' ')

describe('invoiceNoteText: своего текста нет', () => {
  it.each([null, undefined, '', '  \n '])('пусто (%j): только срок', (note) => {
    expect(text(note)).toBe(RU)
  })

  it('срок на языке экрана', () => {
    expect([text(null, DUE, 'ru'), text(null, DUE, 'kk'), text(null, DUE, 'en')]).toEqual([RU, KK, EN])
  })

  // Всё, что сайт сам записывал в примечание: три фразы, дата в любом из трёх языков, любой месяц.
  it('автоматическая фраза с любой старой датой заменяется одной строкой с актуальным сроком', () => {
    for (const phrase of ['ru', 'kk', 'en'] as const) for (const date of ['ru', 'kk', 'en'] as const) for (let m = 1; m <= 12; m++) {
      const stored = invoiceFlowDict[phrase].paymentDueNote(formatDate(`2026-${String(m).padStart(2, '0')}-05`, date))
      expect(text(stored), stored).toBe(RU)
      expect(text(stored, DUE, 'kk'), stored).toBe(KK)
    }
  })

  it.each([
    'Принимается оплата до 20 августа 2026 года',
    'Принимается оплата до 20.08.2026',
    'Принимается оплата до 2026-08-20.',
    'Төлем 2026 ж. 20 там. дейін қабылданады',
    'Төлем 2026 M08 20 дейін қабылданады.',
    '  Payment accepted until 1 Sept 2026\n',
    `Принимается оплата до 20${NBSP}авг.${NBSP}2026${NBSP}г.`,
  ])('другие записи даты: %j', (stored) => {
    expect(text(stored)).toBe(RU)
  })
})

describe('invoiceNoteText: есть свой текст', () => {
  it('срок отдельной строкой, свой текст ниже целиком', () => {
    expect(text('Доставка бесплатно.\r\nЗвоните: 8 700 000 00 00')).toBe(`${RU}\nДоставка бесплатно.\nЗвоните: 8 700 000 00 00`)
  })

  it('приписка после автоматической фразы: срок один раз, приписка на месте', () => {
    expect(text('Принимается оплата до 20 авг. 2026 г. QA')).toBe(`${RU} QA`)
    expect(text('Принимается оплата до 20 авг. 2026 г.\nДоставка 3 дня')).toBe(`${RU}\nДоставка 3 дня`)
    expect(text('Принимается оплата до 20 авг. 2026 г.Доставка')).toBe(`${RU}Доставка`)
    expect(text('Принимается оплата до 20 авг. 2026 гвоздей')).toBe(`${RU} гвоздей`)
    expect(text('Төлем 20 там. 2026 ж. дейін қабылданады. Рахмет', DUE, 'en')).toBe(`${EN}. Рахмет`)
  })

  it('свой текст перед автоматической фразой: старой даты не остаётся, срок один раз', () => {
    expect(text('Без НДС. Принимается оплата до 20 авг. 2026 г.')).toBe(`Без НДС. ${RU}`)
  })

  it('похожее, но не наша фраза, остаётся своим текстом', () => {
    for (const own of ['Принимается оплата до конца месяца', 'Оплата в течение 3х дней', 'Төлем картамен қабылданады']) {
      expect(text(own)).toBe(`${RU}\n${own}`)
    }
  })

  it('спецсимволы замены и разметка проходят как обычный текст', () => {
    expect(text("Принимается оплата до 20 авг. 2026 г. $& $1 $' <b>x</b>")).toBe(`${RU} $& $1 $' <b>x</b>`)
  })

  it('повторный вызов ничего не добавляет', () => {
    const once = invoiceNoteText({ note: 'Без НДС', due_date: DUE })
    expect(invoiceNoteText({ note: once, due_date: DUE })).toBe(once)
  })
})

describe('withoutDueNote: срока больше нет, наша фраза уходит', () => {
  const P = 'Принимается оплата до 20 авг. 2026 г.'
  it.each([
    [P, ''], [` ${P}. \n`, ''], ['Төлем 20 там. 2026 ж. дейін қабылданады', ''], ['Payment accepted until 20 Aug 2026.', ''],
    [null, ''], ['', ''], [' \n ', ''],
  ])('только фраза или пусто: %j', (note, left) => { expect(withoutDueNote(note)).toBe(left) })

  it.each([
    [`${P} QA`, 'QA'],
    [`${P}\nДоставка 3 дня\nБез НДС`, 'Доставка 3 дня\nБез НДС'],
    [`${P}\r\n\r\nДоставка`, 'Доставка'],
    [`${P}, доставка 3 дня`, 'доставка 3 дня'],
    ['Payment accepted until 20 Aug 2026. No VAT', 'No VAT'],
    [`${P} — доставка`, 'доставка'],
    [`${P}\n- бумага\n- ручки`, '- бумага\n- ручки'],
    [`${P} -10% скидка`, '-10% скидка'],
    [`Без НДС. ${P}`, 'Без НДС.'],
    [`Без НДС, ${P}`, 'Без НДС'],
    [`Без НДС. ${P} Доставка`, 'Без НДС. Доставка'],
    [`Без НДС\n\n${P}\n\nДоставка`, 'Без НДС\nДоставка'],
    [`${P}\nТөлем 20 там. 2026 ж. дейін қабылданады\nQA`, 'QA'],
  ])('свой текст цел, без пустых строк и висящих знаков: %j', (note, left) => { expect(withoutDueNote(note)).toBe(left) })

  it('нашей фразы нет: текст не трогаем совсем', () => {
    for (const own of ['Оплата в течение 3х дней', ' Без НДС.\n\nДоставка ', 'Принимается оплата до конца месяца']) expect(withoutDueNote(own)).toBe(own)
  })
})

describe('invoiceNoteText: срока нет', () => {
  it('только примечание, как записано', () => {
    expect(text('Оплата в течение 3х дней', null)).toBe('Оплата в течение 3х дней')
    expect(text('Принимается оплата до 20 авг. 2026 г.', null)).toBe('Принимается оплата до 20 авг. 2026 г.')
    expect(text(null, null)).toBe('')
    expect(text('x', '')).toBe('x')
  })
})
