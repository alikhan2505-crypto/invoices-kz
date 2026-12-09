// src/lib/crm/osvReport.ts
// Правая колонка ОСВ и выгрузка: финансовый результат месяца по оборотам счетов 6xxx и 7xxx,
// закрытие месяца по дате блокировки и таблица для Excel. Без React, чтобы проверялось тестами.

import { D, isZero, toAmount } from './money'
import type { Osv } from './osv'
import { monthBounds, shiftMonth } from './period'

export interface ResultRow {
  accountId: string
  code: string
  kind: 'income' | 'expense'
  /** всегда положительная сумма статьи */
  amount: string
}

/** Корпоративный подоходный налог (7710) в «прибыль до налога» не входит. */
const TAX_ACCOUNTS: ReadonlySet<string> = new Set(['7710'])

/**
 * Доходы = кредитовые обороты 6xxx за вычетом дебетовых, расходы = дебетовые обороты 7xxx за вычетом
 * кредитовых. Нулевые статьи не показываются.
 */
export function financialResult(osv: Osv): { rows: ResultRow[]; income: string; expense: string; profit: string } {
  const rows: ResultRow[] = []
  for (const r of osv.rows) {
    if (r.code.startsWith('6')) {
      const v = new D(r.turnoverCr).minus(r.turnoverDr)
      if (!v.isZero()) rows.push({ accountId: r.accountId, code: r.code, kind: 'income', amount: toAmount(v) })
    } else if (r.code.startsWith('7') && !TAX_ACCOUNTS.has(r.code)) {
      const v = new D(r.turnoverDr).minus(r.turnoverCr)
      if (!v.isZero()) rows.push({ accountId: r.accountId, code: r.code, kind: 'expense', amount: toAmount(v) })
    }
  }
  const sum = (kind: ResultRow['kind']) => rows.filter((x) => x.kind === kind).reduce((s, x) => s.plus(x.amount), new D(0))
  const income = sum('income')
  const expense = sum('expense')
  return { rows, income: toAmount(income), expense: toAmount(expense), profit: toAmount(income.minus(expense)) }
}

/** Месяц закрыт, если дата блокировки не раньше его последнего дня. */
export function isMonthClosed(lockDate: string | null, month: string): boolean {
  return lockDate !== null && lockDate >= monthBounds(month).to
}

/** Последний день месяца перед month: блокировка, при которой закрыто всё до month. */
export function endOfPreviousMonth(month: string): string {
  return monthBounds(shiftMonth(month, -1)).to
}

export type Sheet = (string | number | null)[][]

/** Ведомость для Excel: суммы числами (их можно складывать), нули пустыми клетками, как на экране. */
export function osvSheet(
  osv: Osv,
  nameOf: (accountId: string) => string,
  head: { title: string; account: string; name: string; opening: string; turnover: string; closing: string; dr: string; cr: string; total: string },
): Sheet {
  const n = (x: string) => (isZero(x) ? null : Number(x))
  const six = (r: Omit<Osv['totals'], never>) =>
    [r.openingDr, r.openingCr, r.turnoverDr, r.turnoverCr, r.closingDr, r.closingCr].map(n)
  return [
    [head.title],
    [],
    [head.account, head.name, head.opening, null, head.turnover, null, head.closing, null],
    [null, null, head.dr, head.cr, head.dr, head.cr, head.dr, head.cr],
    ...osv.rows.map((r) => [r.code, nameOf(r.accountId), ...six(r)]),
    [head.total, null, ...six(osv.totals)],
  ]
}
