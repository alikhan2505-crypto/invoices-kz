// src/lib/crm/money.ts
// Деньги CRM на decimal.js (спецификация 3.5, план 2.1 и 2.6). Источник истины
// numeric в Postgres: суммы numeric(19,2), цена numeric(19,4), количество
// numeric(15,3). Округление half-up: ROUND_HALF_UP в decimal.js совпадает с
// round(numeric) в Postgres (от нуля). Значения ходят строками и никогда не
// переводятся в Number, поэтому 99 999 999 999 999 999,99 не теряет копеек.

import Decimal from 'decimal.js'
import type { Lang, VatRateCode } from './types'

export const D: typeof Decimal = Decimal.clone({ precision: 40, rounding: Decimal.ROUND_HALF_UP })

function fixed(x: Decimal.Value, dp: number): string {
  const d = new D(x)
  if (!d.isFinite()) throw new RangeError(`crm/money: not a finite number: ${String(x)}`)
  const r = d.toDecimalPlaces(dp, D.ROUND_HALF_UP)
  // toFixed печатает «-0.00» для отрицательного нуля; учёту такое не нужно
  return (r.isZero() ? new D(0) : r).toFixed(dp)
}

/** Сумма: round 2, ровно 2 знака. */
export function toAmount(x: Decimal.Value): string {
  return fixed(x, 2)
}

/** Цена: round 4, ровно 4 знака. */
export function toPrice(x: Decimal.Value): string {
  return fixed(x, 4)
}

/** Количество: round 3, ровно 3 знака. */
export function toQty(x: Decimal.Value): string {
  return fixed(x, 3)
}

/** Сумма строки = round(qty × price, 2). */
export function lineAmount(qty: string, price: string): string {
  return toAmount(new D(qty).times(price))
}

/** '16' | '0' | null (без НДС). */
export function vatPercent(code: VatRateCode): string | null {
  switch (code) {
    case 'vat16':
      return '16'
    case 'vat0':
      return '0'
    case 'novat':
      return null
  }
}

/** НДС строки = round(amount × pct / 100, 2); без НДС → '0.00'. Построчно, как требует ЭСФ. */
export function lineVat(amount: string, code: VatRateCode): string {
  const pct = vatPercent(code)
  if (pct === null) return '0.00'
  return toAmount(new D(amount).times(pct).div(100))
}

export function sumAmounts(xs: readonly string[]): string {
  let s = new D(0)
  for (const x of xs) s = s.plus(x)
  return toAmount(s)
}

export function cmp(a: string, b: string): -1 | 0 | 1 {
  const c = new D(a).cmp(b)
  return c < 0 ? -1 : c > 0 ? 1 : 0
}

export function isZero(x: string): boolean {
  return new D(x).isZero()
}

// Цифр до запятой, которые вмещает колонка с этим масштабом:
// 2 → numeric(19,2), 3 → numeric(15,3), 4 → numeric(19,4).
const INT_DIGITS: Record<2 | 3 | 4, number> = { 2: 17, 3: 12, 4: 15 }

/**
 * Разбор числа из поля ввода. Снимает пробелы (обычный, U+00A0, U+202F и прочие),
 * запятая = точка. Кроме английского: там «1,000» это тысяча, а не единица, поэтому запятая
 * не угадывается, а отклоняется (и набранное на другом языке не меняет смысл). Больше `scale` знаков после запятой, знак, экспонента,
 * мусор или переполнение колонки → null. Результат ровно со `scale` знаками.
 */
export function parseDecimalInput(s: string, scale: 2 | 3 | 4, lang: Lang = 'ru'): string | null {
  if (lang === 'en' && s.includes(',')) return null
  const t = s.replace(/[\s  ]/g, '').replace(/,/g, '.')
  const m = /^(\d*)(?:\.(\d*))?$/.exec(t)
  if (!m) return null
  const intPart = m[1]
  const frac = m[2] ?? ''
  if (intPart === '' && frac === '') return null
  if (frac.length > scale) return null
  const intDigits = intPart.replace(/^0+(?=\d)/, '')
  if (intDigits.length > INT_DIGITS[scale]) return null
  return fixed(`${intPart || '0'}.${frac || '0'}`, scale)
}

function groupDigits(intDigits: string, sep: string): string {
  let out = ''
  for (let i = 0; i < intDigits.length; i++) {
    if (i > 0 && (intDigits.length - i) % 3 === 0) out += sep
    out += intDigits[i]
  }
  return out
}

function separators(lang: Lang): { group: string; decimal: string } {
  return lang === 'en' ? { group: ',', decimal: '.' } : { group: ' ', decimal: ',' }
}

function splitFixed(s: string): { neg: boolean; int: string; frac: string } {
  const neg = s.startsWith('-')
  const body = neg ? s.slice(1) : s
  const [int, frac = ''] = body.split('.')
  return { neg, int, frac }
}

/**
 * ru/kk: '1 234 567,89 ₸' (группы и пробел перед ₸ = U+00A0); en: '1,234,567.89 ₸'.
 * Без перевода в Number. Нечисловое значение возвращается как есть, чтобы
 * отображение не роняло страницу.
 */
export function formatMoney(x: string, lang: Lang, opts?: { currency?: boolean }): string {
  let s: string
  try {
    s = toAmount(x)
  } catch {
    return String(x)
  }
  const { group, decimal } = separators(lang)
  const { neg, int, frac } = splitFixed(s)
  const body = `${neg ? '-' : ''}${groupDigits(int, group)}${decimal}${frac}`
  return opts?.currency === false ? body : `${body} ₸`
}

/** Количество без хвостовых нулей: '150', '1,5' (en: '1.5'); группы как у денег. */
export function formatQty(x: string, lang: Lang): string {
  let s: string
  try {
    s = toQty(x)
  } catch {
    return String(x)
  }
  const { group, decimal } = separators(lang)
  const { neg, int, frac } = splitFixed(s)
  const f = frac.replace(/0+$/, '')
  return `${neg ? '-' : ''}${groupDigits(int, group)}${f ? decimal + f : ''}`
}

/** Итоги документа = Σ строк (НДС построчно, не от итога). */
export function documentTotals(
  lines: readonly { amount: string; vatAmount: string }[],
): { amount: string; vatAmount: string; total: string } {
  const amount = sumAmounts(lines.map((l) => l.amount))
  const vatAmount = sumAmounts(lines.map((l) => l.vatAmount))
  return { amount, vatAmount, total: sumAmounts([amount, vatAmount]) }
}
