// src/lib/crm/osv.ts
// Оборотно-сальдовая ведомость (план, раздел 2.6). База отдаёт валовые суммы (crm_osv_raw),
// сальдирование делает этот модуль, поэтому экран, тесты и рабочий стол считают одинаково.

import { D, cmp, isZero, sumAmounts, toAmount } from './money'

export interface OsvRawRow {
  accountId: string
  code: string
  openingDr: string
  openingCr: string
  turnoverDr: string
  turnoverCr: string
}

/** opening и closing сальдированы: заполнена только одна сторона. */
export interface OsvRow extends OsvRawRow {
  closingDr: string
  closingCr: string
}

export interface Osv {
  rows: OsvRow[]
  totals: Omit<OsvRow, 'accountId' | 'code'>
  balanced: boolean
}

function net(dr: string, cr: string): { dr: string; cr: string } {
  const d = new D(dr).minus(cr)
  return d.gte(0) ? { dr: toAmount(d), cr: '0.00' } : { dr: '0.00', cr: toAmount(d.neg()) }
}

export function buildOsv(raw: readonly OsvRawRow[]): Osv {
  const rows: OsvRow[] = []
  for (const r of raw) {
    const opening = net(r.openingDr, r.openingCr)
    const closing = net(sumAmounts([r.openingDr, r.turnoverDr]), sumAmounts([r.openingCr, r.turnoverCr]))
    const row: OsvRow = {
      accountId: r.accountId,
      code: r.code,
      openingDr: opening.dr,
      openingCr: opening.cr,
      turnoverDr: toAmount(r.turnoverDr),
      turnoverCr: toAmount(r.turnoverCr),
      closingDr: closing.dr,
      closingCr: closing.cr,
    }
    const values = [row.openingDr, row.openingCr, row.turnoverDr, row.turnoverCr, row.closingDr, row.closingCr]
    if (values.some((v) => !isZero(v))) rows.push(row)
  }
  rows.sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))

  const totals = {
    openingDr: sumAmounts(rows.map((r) => r.openingDr)),
    openingCr: sumAmounts(rows.map((r) => r.openingCr)),
    turnoverDr: sumAmounts(rows.map((r) => r.turnoverDr)),
    turnoverCr: sumAmounts(rows.map((r) => r.turnoverCr)),
    closingDr: sumAmounts(rows.map((r) => r.closingDr)),
    closingCr: sumAmounts(rows.map((r) => r.closingCr)),
  }
  return {
    rows,
    totals,
    balanced:
      cmp(totals.openingDr, totals.openingCr) === 0 &&
      cmp(totals.turnoverDr, totals.turnoverCr) === 0 &&
      cmp(totals.closingDr, totals.closingCr) === 0,
  }
}

/** Свёртка движений в валовые суммы: то же, что crm_osv_raw, для тестов и предпросмотра. */
export function aggregateEntries(
  entries: readonly { period: string; dr: string; cr: string; amount: string }[],
  from: string,
  to: string,
  accountIdByCode: Record<string, string> = {},
): OsvRawRow[] {
  const byCode = new Map<string, OsvRawRow>()
  const touch = (code: string): OsvRawRow => {
    let row = byCode.get(code)
    if (!row) {
      row = {
        accountId: accountIdByCode[code] ?? code,
        code,
        openingDr: '0.00',
        openingCr: '0.00',
        turnoverDr: '0.00',
        turnoverCr: '0.00',
      }
      byCode.set(code, row)
    }
    return row
  }
  for (const e of entries) {
    if (e.period > to) continue
    const dr = touch(e.dr)
    const cr = touch(e.cr)
    if (e.period < from) {
      dr.openingDr = sumAmounts([dr.openingDr, e.amount])
      cr.openingCr = sumAmounts([cr.openingCr, e.amount])
    } else {
      dr.turnoverDr = sumAmounts([dr.turnoverDr, e.amount])
      cr.turnoverCr = sumAmounts([cr.turnoverCr, e.amount])
    }
  }
  return [...byCode.values()].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
}

export interface DeskKpis {
  cash: string
  receivables: string
  payables: string
  inventory: string
  revenue: string
  cogs: string
  grossProfit: string
}

/** Плитки рабочего стола из ОСВ месяца: сальдо на конец, выручка и себестоимость по оборотам. */
export function deskKpis(osv: Osv): DeskKpis {
  const pick = (codes: readonly string[], field: 'closingDr' | 'closingCr' | 'turnoverDr' | 'turnoverCr') =>
    sumAmounts(osv.rows.filter((r) => codes.includes(r.code)).map((r) => r[field]))
  const revenue = pick(['6010'], 'turnoverCr')
  const cogs = pick(['7010'], 'turnoverDr')
  return {
    cash: pick(['1010', '1030'], 'closingDr'),
    receivables: pick(['1210'], 'closingDr'),
    payables: pick(['3310'], 'closingCr'),
    inventory: pick(['1310', '1320', '1330'], 'closingDr'),
    revenue,
    cogs,
    grossProfit: toAmount(new D(revenue).minus(cogs)),
  }
}
