// src/lib/crm/desk.ts
// Расчёты рабочего стола без React: долги по контрагентам с давностью, ряд выручки, короткие суммы.
// Всё из проводок книги, ничего не придумывается. Сроков оплаты в договорах на этапе 1а нет,
// поэтому «просрочку» не считаем: показываем, сколько дней прошло с самого старого неоплаченного
// документа (FIFO: оплаты гасят самые старые документы первыми).

import { D, formatMoney, isZero, toAmount } from './money'
import type { Lang } from './types'

/** Проводка по счёту расчётов с контрагентом. period = дата документа по Алматы, 'YYYY-MM-DD'. */
export interface CounterpartyEntry {
  period: string
  amount: string
  accountDrId: string
  accountCrId: string
  drCounterpartyId: string | null
  crCounterpartyId: string | null
}

export interface CounterpartyBalance {
  counterpartyId: string
  /** долг на дату, всегда > 0 */
  balance: string
  /** дата самого старого документа, долг по которому ещё не погашен */
  oldestOpen: string
  /** часть долга по документам старше agedDays */
  aged: string
  /** дата последнего документа, увеличившего долг */
  lastDate: string
}

/** Дни между датами 'YYYY-MM-DD' (b позже a = положительное число). */
export function daysBetween(a: string, b: string): number {
  const t = (s: string) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)))
  return Math.round((t(b) - t(a)) / 86_400_000)
}

/**
 * Долги по контрагентам на дату asOf. grows = сторона, по которой долг растёт: 'dr' для 1210
 * (нам должны), 'cr' для 3310 (мы должны). Контрагенты с нулём или авансом (обратное сальдо) не
 * попадают в список: это не долг. Сортировка по сумме, крупные сверху.
 */
export function counterpartyBalances(
  entries: readonly CounterpartyEntry[],
  accountId: string,
  grows: 'dr' | 'cr',
  asOf: string,
  agedDays = 30,
): CounterpartyBalance[] {
  const byCp = new Map<string, { up: { date: string; amount: InstanceType<typeof D> }[]; down: InstanceType<typeof D> }>()
  const touch = (id: string) => {
    let v = byCp.get(id)
    if (!v) byCp.set(id, (v = { up: [], down: new D(0) }))
    return v
  }
  for (const e of entries) {
    if (e.period > asOf) continue
    const drSide = e.accountDrId === accountId ? e.drCounterpartyId : null
    const crSide = e.accountCrId === accountId ? e.crCounterpartyId : null
    const upCp = grows === 'dr' ? drSide : crSide
    const downCp = grows === 'dr' ? crSide : drSide
    if (upCp) touch(upCp).up.push({ date: e.period, amount: new D(e.amount) })
    if (downCp) {
      const v = touch(downCp)
      v.down = v.down.plus(e.amount)
    }
  }

  const out: CounterpartyBalance[] = []
  for (const [counterpartyId, v] of byCp) {
    const totalUp = v.up.reduce((s, x) => s.plus(x.amount), new D(0))
    const balance = totalUp.minus(v.down)
    if (balance.lte(0)) continue
    v.up.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    let paid = v.down
    let aged = new D(0)
    let oldestOpen: string | null = null
    for (const x of v.up) {
      const open = paid.gte(x.amount) ? new D(0) : x.amount.minus(paid)
      paid = D.max(paid.minus(x.amount), 0)
      if (open.lte(0)) continue
      oldestOpen ??= x.date
      if (daysBetween(x.date, asOf) > agedDays) aged = aged.plus(open)
    }
    out.push({
      counterpartyId,
      balance: toAmount(balance),
      oldestOpen: oldestOpen ?? v.up[v.up.length - 1].date,
      aged: toAmount(aged),
      lastDate: v.up[v.up.length - 1].date,
    })
  }
  return out.sort((a, b) => new D(b.balance).cmp(a.balance) || (a.counterpartyId < b.counterpartyId ? -1 : 1))
}

/** Сумма поля по списку. */
export function totalOf(rows: readonly CounterpartyBalance[], field: 'balance' | 'aged'): string {
  return toAmount(rows.reduce((s, r) => s.plus(r[field]), new D(0)))
}

/** '18 852 200 ₸': целые тенге для плиток, точная сумма остаётся в ОСВ. */
export function formatTenge(x: string, lang: Lang): string {
  let whole: string
  try {
    whole = new D(x).toDecimalPlaces(0, D.ROUND_HALF_UP).toFixed(2)
  } catch {
    return String(x)
  }
  return formatMoney(whole, lang).replace(/[.,]00(?= ₸$)/, '')
}

export type ChartUnit = 'mln' | 'thousand'

/** Единица подписи графика: миллионы, если хоть один месяц от миллиона. */
export function chartUnit(values: readonly string[]): ChartUnit {
  return values.some((v) => new D(v).abs().gte(1_000_000)) ? 'mln' : 'thousand'
}

/** '32,5' (млн) или '564' (тыс): одна цифра после запятой только у миллионов. */
export function formatCompact(x: string, unit: ChartUnit, lang: Lang): string {
  const v = new D(x).div(unit === 'mln' ? 1_000_000 : 1_000)
  const s = v.toDecimalPlaces(unit === 'mln' ? 1 : 0, D.ROUND_HALF_UP).toFixed(unit === 'mln' ? 1 : 0)
  return lang === 'en' ? s : s.replace('.', ',')
}

/** Изменение b относительно a в процентах, целое; null, если сравнивать не с чем. */
export function changePercent(a: string, b: string): number | null {
  if (isZero(a) || new D(a).lte(0)) return null
  return new D(b).minus(a).div(a).times(100).toDecimalPlaces(0, D.ROUND_HALF_UP).toNumber()
}

/** Форма слова после числа: ru три формы, en две, kk одна (сан есімнен кейін көпше жалғау жоқ). */
export function plural(n: number, lang: Lang, forms: readonly string[]): string {
  if (lang === 'kk' || forms.length === 1) return forms[0]
  if (lang === 'en') return n === 1 ? forms[0] : forms[1]
  const m10 = n % 10
  const m100 = n % 100
  if (m10 === 1 && m100 !== 11) return forms[0]
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return forms[1]
  return forms[2]
}
