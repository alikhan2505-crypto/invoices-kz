// Приёмка этапа 1а, пункт 4 на уровне движка: эталон даёт ровно указанные проводки и ОСВ.
import { describe, expect, it } from 'vitest'
import { D, toAmount, toQty } from '../money'
import { aggregateEntries, buildOsv, deskKpis } from '../osv'
import { almatyDate } from '../period'
import type { Movement, StockValuation } from '../types'
import { buildPostings } from './buildPostings'
import {
  GOLDEN_ACCOUNTS,
  GOLDEN_BALANCES_AFTER,
  GOLDEN_DOCS,
  GOLDEN_HASHES,
  GOLDEN_MOVEMENTS,
  GOLDEN_OSV_NOV_2026,
} from './golden1a'
import { movementsHash } from './hash'
import { stockKey } from './validate'

/** Независимая от движка свёртка остатков по количественным счетам. */
function balances(movements: readonly Movement[]): StockValuation {
  const out: StockValuation = {}
  const add = (code: string, item: string | null, wh: string | null, m: Movement, sign: 1 | -1) => {
    if (!GOLDEN_ACCOUNTS[code].isQuantitative || !item || !wh || !m.qty) return
    const key = stockKey(code, item, wh)
    const b = out[key] ?? { qty: '0', amount: '0' }
    out[key] = {
      qty: toQty(new D(b.qty).plus(new D(m.qty).times(sign))),
      amount: toAmount(new D(b.amount).plus(new D(m.amount).times(sign))),
    }
  }
  for (const m of movements) {
    add(m.dr, m.drItemId, m.drWarehouseId, m, 1)
    add(m.cr, m.crItemId, m.crWarehouseId, m, -1)
  }
  return out
}

describe('golden example of stage 1a', () => {
  it('posts three documents one after another exactly as specified', async () => {
    const all: (Movement & { period: string })[] = []
    for (const { doc, docDate, period, lines } of GOLDEN_DOCS) {
      expect(almatyDate(docDate)).toBe(period)
      const r = buildPostings(doc, lines, { accounts: GOLDEN_ACCOUNTS, valuation: balances(all) })
      if (!r.ok) throw new Error(`${doc.docType}: ${JSON.stringify(r.issues)}`)
      expect(r.movements).toEqual(GOLDEN_MOVEMENTS[doc.id])
      expect(await movementsHash(r.movements), doc.docType).toBe(GOLDEN_HASHES[doc.id])
      all.push(...r.movements.map((m) => ({ ...m, period })))
    }

    expect(balances(all)).toEqual(GOLDEN_BALANCES_AFTER)

    const osv = buildOsv(aggregateEntries(all, '2026-11-01', '2026-11-30'))
    expect(osv.rows.map(({ accountId: _id, ...row }) => row)).toEqual(GOLDEN_OSV_NOV_2026.rows)
    expect(osv.totals).toEqual(GOLDEN_OSV_NOV_2026.totals)
    expect(osv.balanced).toBe(true)

    expect(deskKpis(osv)).toEqual({
      cash: '20000000.00',
      receivables: '6472800.00',
      payables: '3340800.00',
      inventory: '3996780.00',
      revenue: '5580000.00',
      cogs: '4467120.00',
      grossProfit: '1112880.00',
    })
  })
})
