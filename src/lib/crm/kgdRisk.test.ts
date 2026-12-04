import { describe, expect, it } from 'vitest'
import { kgdRiskFromLookup, parseKgdRisk } from './kgdRisk'

const AT = '2026-11-30T04:00:00.000Z'
const ok = { isUnreliable: false, isLiquidating: false, totalArrear: 0 }

describe('kgdRiskFromLookup', () => {
  it('has four bands', () => {
    expect(kgdRiskFromLookup(ok, AT)).toEqual({ band: 'clean', flags: [], totalArrear: 0, checkedAt: AT })
    expect(kgdRiskFromLookup({ ...ok, totalArrear: 1500 }, AT)).toMatchObject({ band: 'warning', flags: ['arrear'] })
    expect(kgdRiskFromLookup({ ...ok, isUnreliable: true, totalArrear: 5 }, AT)).toMatchObject({
      band: 'critical', flags: ['unreliable', 'arrear'],
    })
    expect(kgdRiskFromLookup({ ...ok, isLiquidating: true }, AT)).toMatchObject({ band: 'critical', flags: ['liquidating'] })
  })

  it('never calls unknown data clean, but a known problem still wins', () => {
    for (const key of ['isUnreliable', 'isLiquidating', 'totalArrear'] as const) {
      expect(kgdRiskFromLookup({ ...ok, [key]: null }, AT).band, key).toBe('unknown')
    }
    expect(kgdRiskFromLookup({ isUnreliable: null, isLiquidating: true, totalArrear: null }, AT).band).toBe('critical')
    expect(kgdRiskFromLookup({ isUnreliable: null, isLiquidating: false, totalArrear: 10 }, AT).band).toBe('warning')
  })
})

describe('parseKgdRisk', () => {
  it('round-trips a stored value', () => {
    const risk = kgdRiskFromLookup({ ...ok, totalArrear: 10 }, AT)
    expect(parseKgdRisk(JSON.parse(JSON.stringify(risk)))).toEqual(risk)
  })

  it('turns garbage into null', () => {
    const good = kgdRiskFromLookup(ok, AT)
    for (const v of [
      null, undefined, 'clean', 5, [], {},
      { ...good, band: 'green' },
      { ...good, flags: ['hacked'] },
      { ...good, flags: 'arrear' },
      { ...good, totalArrear: '5' },
      { ...good, checkedAt: 'вчера' },
    ]) {
      expect(parseKgdRisk(v)).toBeNull()
    }
  })
})
