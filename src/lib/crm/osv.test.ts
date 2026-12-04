import { describe, expect, it } from 'vitest'
import { aggregateEntries, buildOsv, deskKpis, type OsvRawRow } from './osv'

const raw = (code: string, v: Partial<Omit<OsvRawRow, 'code' | 'accountId'>>): OsvRawRow => ({
  accountId: `id-${code}`, code, openingDr: '0.00', openingCr: '0.00', turnoverDr: '0.00', turnoverCr: '0.00', ...v,
})

describe('buildOsv', () => {
  it('nets opening and closing balances, also when the balance crosses zero', () => {
    const osv = buildOsv([
      raw('3310', { openingDr: '100.00', openingCr: '250.00', turnoverDr: '400.00', turnoverCr: '50.00' }),
      raw('1030', { openingDr: '150.00', turnoverDr: '50.00', turnoverCr: '400.00' }),
    ])
    expect(osv.rows).toEqual([
      {
        accountId: 'id-1030', code: '1030', openingDr: '150.00', openingCr: '0.00',
        turnoverDr: '50.00', turnoverCr: '400.00', closingDr: '0.00', closingCr: '200.00',
      },
      {
        accountId: 'id-3310', code: '3310', openingDr: '0.00', openingCr: '150.00',
        turnoverDr: '400.00', turnoverCr: '50.00', closingDr: '200.00', closingCr: '0.00',
      },
    ])
    expect(osv.totals).toEqual({
      openingDr: '150.00', openingCr: '150.00', turnoverDr: '450.00', turnoverCr: '450.00',
      closingDr: '200.00', closingCr: '200.00',
    })
    expect(osv.balanced).toBe(true)
  })

  it('drops rows that are zero everywhere but keeps turnovers that net to zero', () => {
    const osv = buildOsv([
      raw('1010', { openingDr: '5.00', openingCr: '5.00' }),
      raw('8110', { turnoverDr: '7.00', turnoverCr: '7.00' }),
    ])
    expect(osv.rows.map((r) => r.code)).toEqual(['8110'])
  })

  it('reports broken data as not balanced', () => {
    expect(buildOsv([raw('1030', { turnoverDr: '1.00' })]).balanced).toBe(false)
    expect(
      buildOsv([raw('1030', { openingDr: '1.00', turnoverCr: '1.00' }), raw('6010', { turnoverDr: '1.00' })]).balanced,
    ).toBe(false)
    expect(buildOsv([]).balanced).toBe(true)
  })

  it('keeps every tiyn of very large sums', () => {
    const big = '99999999999999999.99'
    const osv = buildOsv([raw('1030', { turnoverDr: big }), raw('6010', { turnoverCr: big })])
    expect(osv.totals.closingDr).toBe(big)
    expect(osv.balanced).toBe(true)
  })
})

describe('aggregateEntries', () => {
  it('splits opening and turnovers by date and ignores later entries', () => {
    const e = (period: string, amount: string) => ({ period, dr: '1030', cr: '6010', amount })
    const rows = aggregateEntries(
      [e('2026-10-31', '1.00'), e('2026-11-01', '2.00'), e('2026-11-30', '3.00'), e('2026-12-01', '100.00')],
      '2026-11-01',
      '2026-11-30',
      { '1030': 'uuid-1030' },
    )
    expect(rows).toEqual([
      { accountId: 'uuid-1030', code: '1030', openingDr: '1.00', openingCr: '0.00', turnoverDr: '5.00', turnoverCr: '0.00' },
      { accountId: '6010', code: '6010', openingDr: '0.00', openingCr: '1.00', turnoverDr: '0.00', turnoverCr: '5.00' },
    ])
  })
})

describe('deskKpis', () => {
  it('shows a loss as a negative gross profit and zeros for an empty ledger', () => {
    const osv = buildOsv([
      raw('1010', { turnoverDr: '10.00' }),
      raw('1030', { turnoverDr: '5.00' }),
      raw('6010', { turnoverCr: '15.00' }),
      raw('7010', { turnoverDr: '40.00' }),
      raw('1330', { openingDr: '60.00', turnoverCr: '40.00' }),
      raw('5030', { openingCr: '60.00' }),
    ])
    expect(deskKpis(osv)).toEqual({
      cash: '15.00', receivables: '0.00', payables: '0.00', inventory: '20.00',
      revenue: '15.00', cogs: '40.00', grossProfit: '-25.00',
    })
    expect(Object.values(deskKpis(buildOsv([])))).toEqual(Array(7).fill('0.00'))
  })
})
