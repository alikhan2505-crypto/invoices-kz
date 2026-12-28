import { describe, it, expect } from 'vitest'
import {
  NORMS,
  NORMS_YEARS,
  ipVosmsMonthly,
  normsFor,
  normsYearAt,
  opvrPercent,
  simplifiedIncomeLimit,
  vatRegistrationThreshold,
} from './kzNorms'
import { MRP_2026, MZP_2026 } from './mrp'

describe('kzNorms: значения по годам', () => {
  it('2026: МРП 4 325, МЗП 85 000, ОПВР 3,5% (совпадает с mrp.ts)', () => {
    const n = normsFor(2026)
    expect(n.mrp).toBe(4_325)
    expect(n.mzp).toBe(85_000)
    expect(n.mrp).toBe(MRP_2026)
    expect(n.mzp).toBe(MZP_2026)
    expect(opvrPercent(2026)).toBe(3.5)
  })

  it('2027: МРП 4 693, МЗП 110 000, ОПВР 4,5% (Закон № 14-I ст. 8, ЕНПФ)', () => {
    const n = normsFor(2027)
    expect(n.mrp).toBe(4_693)
    expect(n.mzp).toBe(110_000)
    expect(opvrPercent(2027)).toBe(4.5)
    expect(n.budgetLaw.number).toBe('14-I')
    expect(n.budgetLaw.article).toBe(8)
  })

  it('производные: ВОСМС ИП, порог НДС, предел упрощёнки', () => {
    expect(ipVosmsMonthly(2026)).toBe(5_950)
    expect(ipVosmsMonthly(2027)).toBe(7_700)
    expect(vatRegistrationThreshold(2026)).toBe(43_250_000)
    expect(vatRegistrationThreshold(2027)).toBe(46_930_000)
    expect(simplifiedIncomeLimit(2026)).toBe(2_595_000_000)
    expect(simplifiedIncomeLimit(2027)).toBe(2_815_800_000)
  })

  it('годы в реестре идут по возрастанию и у каждого свой ключ', () => {
    expect([...NORMS_YEARS]).toEqual([2026, 2027])
    for (const y of NORMS_YEARS) expect(NORMS[y].year).toBe(y)
  })
})

describe('normsYearAt: год по времени Алматы (UTC+5)', () => {
  it('31.12.2026 23:59 по Алматы ещё 2026', () => {
    expect(normsYearAt(new Date('2026-12-31T18:59:59Z'))).toBe(2026)
  })

  it('01.01.2027 00:00 по Алматы уже 2027 (по UTC ещё 31 декабря)', () => {
    expect(normsYearAt(new Date('2026-12-31T19:00:00Z'))).toBe(2027)
  })

  it('годы вне реестра прижимаются к ближайшему известному', () => {
    expect(normsYearAt(new Date('2025-06-01T00:00:00Z'))).toBe(2026)
    expect(normsYearAt(new Date('2028-06-01T00:00:00Z'))).toBe(2027)
  })
})
