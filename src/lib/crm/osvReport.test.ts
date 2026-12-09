import { describe, expect, it } from 'vitest'
import { buildOsv, type OsvRawRow } from './osv'
import { endOfPreviousMonth, financialResult, isMonthClosed, osvSheet } from './osvReport'

const raw = (code: string, turnoverDr: string, turnoverCr: string, openingDr = '0.00', openingCr = '0.00'): OsvRawRow =>
  ({ accountId: `id-${code}`, code, openingDr, openingCr, turnoverDr, turnoverCr })

describe('financialResult', () => {
  it('доходы 6xxx минус расходы 7xxx, налог 7710 не входит', () => {
    const osv = buildOsv([
      raw('1210', '1160.00', '0.00'),
      raw('6010', '0.00', '1000.00'),
      raw('6280', '0.00', '50.00'),
      raw('7010', '700.00', '0.00'),
      raw('7210', '120.00', '20.00'),
      raw('7710', '30.00', '0.00'),
    ])
    const r = financialResult(osv)
    expect(r.rows.map((x) => [x.code, x.kind, x.amount])).toEqual([
      ['6010', 'income', '1000.00'],
      ['6280', 'income', '50.00'],
      ['7010', 'expense', '700.00'],
      ['7210', 'expense', '100.00'],
    ])
    expect([r.income, r.expense, r.profit]).toEqual(['1050.00', '800.00', '250.00'])
  })

  it('убыток получается отрицательным, нулевые статьи скрыты', () => {
    const r = financialResult(buildOsv([raw('6010', '0.00', '100.00'), raw('7010', '150.00', '0.00'), raw('7110', '5.00', '5.00')]))
    expect(r.profit).toBe('-50.00')
    expect(r.rows.map((x) => x.code)).toEqual(['6010', '7010'])
  })
})

describe('закрытие месяца', () => {
  it('isMonthClosed и endOfPreviousMonth', () => {
    expect(isMonthClosed(null, '2026-11')).toBe(false)
    expect(isMonthClosed('2026-11-30', '2026-11')).toBe(true)
    expect(isMonthClosed('2026-12-31', '2026-11')).toBe(true)
    expect(isMonthClosed('2026-11-29', '2026-11')).toBe(false)
    expect(endOfPreviousMonth('2026-03')).toBe('2026-02-28')
    expect(endOfPreviousMonth('2026-01')).toBe('2025-12-31')
  })
})

describe('osvSheet', () => {
  it('суммы числами, нули пустые, итог последней строкой', () => {
    const osv = buildOsv([raw('1030', '0.00', '0.00', '500.00'), raw('6010', '0.00', '200.50')])
    const sheet = osvSheet(osv, (id) => `name ${id}`, {
      title: 'ОСВ', account: 'Счёт', name: 'Название', opening: 'Начало', turnover: 'Обороты', closing: 'Конец', dr: 'Дт', cr: 'Кт', total: 'Итого',
    })
    expect(sheet[4]).toEqual(['1030', 'name id-1030', 500, null, null, null, 500, null])
    expect(sheet[5]).toEqual(['6010', 'name id-6010', null, null, null, 200.5, null, 200.5])
    expect(sheet[6][0]).toBe('Итого')
    expect(sheet).toHaveLength(7)
  })
})
