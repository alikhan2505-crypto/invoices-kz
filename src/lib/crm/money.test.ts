import { describe, it, expect } from 'vitest'
import {
  D,
  toAmount,
  toPrice,
  toQty,
  lineAmount,
  vatPercent,
  lineVat,
  sumAmounts,
  cmp,
  isZero,
  parseDecimalInput,
  formatMoney,
  formatQty,
  documentTotals,
} from './money'

const NBSP = ' '
const NNBSP = ' '

describe('D (decimal.js clone)', () => {
  it('uses precision 40 and half-up rounding', () => {
    expect(D.precision).toBe(40)
    expect(D.rounding).toBe(D.ROUND_HALF_UP)
  })
})

describe('toAmount / toPrice / toQty', () => {
  it('rounds half-up to the column scale and always prints the scale', () => {
    expect(toAmount('1')).toBe('1.00')
    expect(toAmount('0.005')).toBe('0.01')
    expect(toAmount('2.675')).toBe('2.68')
    expect(toAmount('-2.675')).toBe('-2.68')
    expect(toPrice('37226')).toBe('37226.0000')
    expect(toPrice('0.00005')).toBe('0.0001')
    expect(toQty('150')).toBe('150.000')
    expect(toQty('1.0005')).toBe('1.001')
  })

  it('never prints negative zero', () => {
    expect(toAmount('-0.001')).toBe('0.00')
    expect(toQty('-0.0001')).toBe('0.000')
  })

  it('keeps full precision for numeric(19,2) maximum', () => {
    expect(toAmount('99999999999999999.99')).toBe('99999999999999999.99')
  })

  it('throws on non-finite values', () => {
    expect(() => toAmount(NaN)).toThrow(RangeError)
    expect(() => toAmount(Infinity)).toThrow(RangeError)
  })
})

describe('lineAmount', () => {
  it('is half-up, not banker rounding', () => {
    // 2.5 * 0.01 = 0.025 -> 0.03 (банковское дало бы 0.02)
    expect(lineAmount('2.5', '0.0100')).toBe('0.03')
  })

  it('computes golden line amounts', () => {
    expect(lineAmount('150', '37226')).toBe('5583900.00')
    expect(lineAmount('120.000', '46500.0000')).toBe('5580000.00')
    expect(lineAmount('60.000', '48000.0000')).toBe('2880000.00')
  })
})

describe('vatPercent / lineVat', () => {
  it('maps rate codes', () => {
    expect(vatPercent('vat16')).toBe('16')
    expect(vatPercent('vat0')).toBe('0')
    expect(vatPercent('novat')).toBeNull()
  })

  it('computes VAT per line half-up', () => {
    expect(lineVat('5580000.00', 'vat16')).toBe('892800.00')
    expect(lineVat('1.37', 'vat16')).toBe('0.22')
    expect(lineVat('100.00', 'novat')).toBe('0.00')
    expect(lineVat('100.00', 'vat0')).toBe('0.00')
  })
})

describe('sumAmounts / cmp / isZero', () => {
  it('sums exactly', () => {
    expect(sumAmounts(['0.10', '0.20'])).toBe('0.30')
    expect(sumAmounts([])).toBe('0.00')
    expect(sumAmounts(['99999999999999999.98', '0.01'])).toBe('99999999999999999.99')
  })

  it('compares numerically, not as strings', () => {
    expect(cmp('10.00', '9.99')).toBe(1)
    expect(cmp('5583900', '5583900.00')).toBe(0)
    expect(cmp('0.01', '0.10')).toBe(-1)
  })

  it('detects zero in any scale', () => {
    expect(isZero('0')).toBe(true)
    expect(isZero('0.000')).toBe(true)
    expect(isZero('-0.00')).toBe(true)
    expect(isZero('0.01')).toBe(false)
  })
})

describe('parseDecimalInput', () => {
  it('accepts grouped input with plain space, U+00A0 and U+202F, comma as decimal point', () => {
    expect(parseDecimalInput('1 234 567,89', 2)).toBe('1234567.89')
    expect(parseDecimalInput(`1${NBSP}234${NBSP}567,89`, 2)).toBe('1234567.89')
    expect(parseDecimalInput(`1${NNBSP}234${NNBSP}567,89`, 2)).toBe('1234567.89')
    expect(parseDecimalInput(' 12.5 ', 2)).toBe('12.50')
  })

  it('normalizes to the requested scale', () => {
    expect(parseDecimalInput('150', 3)).toBe('150.000')
    expect(parseDecimalInput('1,5', 3)).toBe('1.500')
    expect(parseDecimalInput('37226', 4)).toBe('37226.0000')
    expect(parseDecimalInput('0', 2)).toBe('0.00')
  })

  it('rejects more decimals than the scale', () => {
    // запятая = точка, поэтому '1,234' это 1.234, три знака при scale 2
    expect(parseDecimalInput('1,234', 2)).toBeNull()
    expect(parseDecimalInput('1.0001', 3)).toBeNull()
  })

  it('rejects garbage, signs, exponents and empty input', () => {
    expect(parseDecimalInput('abc', 2)).toBeNull()
    expect(parseDecimalInput('', 2)).toBeNull()
    expect(parseDecimalInput('   ', 2)).toBeNull()
    expect(parseDecimalInput('-5', 2)).toBeNull()
    expect(parseDecimalInput('+5', 2)).toBeNull()
    expect(parseDecimalInput('1e5', 2)).toBeNull()
    expect(parseDecimalInput('1.2.3', 2)).toBeNull()
    expect(parseDecimalInput('1,2,3', 2)).toBeNull()
    expect(parseDecimalInput('.', 2)).toBeNull()
  })

  it('rejects values that overflow the matching column', () => {
    // scale 2 = numeric(19,2): 17 цифр до запятой
    expect(parseDecimalInput('99999999999999999.99', 2)).toBe('99999999999999999.99')
    expect(parseDecimalInput('100000000000000000', 2)).toBeNull()
    // scale 3 = numeric(15,3): 12 цифр
    expect(parseDecimalInput('999999999999.999', 3)).toBe('999999999999.999')
    expect(parseDecimalInput('1000000000000', 3)).toBeNull()
    // scale 4 = numeric(19,4): 15 цифр
    expect(parseDecimalInput('999999999999999', 4)).toBe('999999999999999.0000')
    expect(parseDecimalInput('1000000000000000', 4)).toBeNull()
  })
})

describe('formatMoney', () => {
  it('ru/kk: NBSP groups, comma decimals, NBSP before the tenge sign', () => {
    expect(formatMoney('1234567.89', 'ru')).toBe(`1${NBSP}234${NBSP}567,89${NBSP}₸`)
    expect(formatMoney('1234567.89', 'kk')).toBe(`1${NBSP}234${NBSP}567,89${NBSP}₸`)
  })

  it('en: comma groups, dot decimals', () => {
    expect(formatMoney('1234567.89', 'en')).toBe(`1,234,567.89${NBSP}₸`)
  })

  it('does not lose precision on numeric(19,2) maximum', () => {
    expect(formatMoney('99999999999999999.99', 'ru')).toBe(
      `99${NBSP}999${NBSP}999${NBSP}999${NBSP}999${NBSP}999,99${NBSP}₸`,
    )
  })

  it('omits the currency on request, pads cents, handles small and negative values', () => {
    expect(formatMoney('5583900', 'ru', { currency: false })).toBe(`5${NBSP}583${NBSP}900,00`)
    expect(formatMoney('0', 'en')).toBe(`0.00${NBSP}₸`)
    expect(formatMoney('999.5', 'ru', { currency: false })).toBe('999,50')
    expect(formatMoney('-1234.5', 'en', { currency: false })).toBe('-1,234.50')
  })
})

describe('formatQty', () => {
  it('drops trailing zeros', () => {
    expect(formatQty('150.000', 'ru')).toBe('150')
    expect(formatQty('1.500', 'ru')).toBe('1,5')
    expect(formatQty('1.500', 'en')).toBe('1.5')
    expect(formatQty('0.125', 'kk')).toBe('0,125')
  })

  it('groups thousands like money', () => {
    expect(formatQty('12345.5', 'ru')).toBe(`12${NBSP}345,5`)
    expect(formatQty('12345.5', 'en')).toBe('12,345.5')
  })
})

describe('documentTotals', () => {
  it('sums line by line', () => {
    expect(
      documentTotals([
        { amount: '5580000.00', vatAmount: '892800.00' },
        { amount: '1.37', vatAmount: '0.22' },
        { amount: '100.00', vatAmount: '0.00' },
      ]),
    ).toEqual({ amount: '5580101.37', vatAmount: '892800.22', total: '6472901.59' })
  })

  it('is zero for no lines', () => {
    expect(documentTotals([])).toEqual({ amount: '0.00', vatAmount: '0.00', total: '0.00' })
  })
})

describe('parseDecimalInput and languages', () => {
  it('reads a comma as a decimal separator except in English, where it is refused', () => {
    expect(parseDecimalInput('1,5', 3)).toBe('1.500')
    expect(parseDecimalInput('1,5', 3, 'ru')).toBe('1.500')
    expect(parseDecimalInput('1,5', 3, 'kk')).toBe('1.500')
    for (const s of ['1,000', '1,5', '1,234,567.89', ',5']) expect(parseDecimalInput(s, 3, 'en'), s).toBeNull()
    expect(parseDecimalInput('1 234 567.89', 2, 'en')).toBe('1234567.89')
  })
})
