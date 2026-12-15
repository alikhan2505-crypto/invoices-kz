import { describe, expect, it } from 'vitest'
import { parsePriceKzt, serviceKey, servicePriceMap } from './price'

describe('parsePriceKzt', () => {
  it.each([
    ['5 000 ₸', 5000],
    ['5000', 5000],
    ['от 5000', 5000],
    ['5\u00a0000 тг', 5000],
    ['5 000 – 8 000 ₸', 5000],
    ['1 500 000 ₸', 1500000],
    ['12000₸/час', 12000],
  ])('%s → %s', (input, expected) => {
    expect(parsePriceKzt(input)).toBe(expected)
  })

  it.each(['', 'по запросу', 'бесплатно', '0', null, undefined, 5000])('%s → null', (input) => {
    expect(parsePriceKzt(input)).toBeNull()
  })
})

describe('servicePriceMap', () => {
  it('keys by normalized name and keeps unreadable prices as null', () => {
    expect(
      servicePriceMap([
        { name: ' Маникюр  классический ', price: '5 000 ₸' },
        { name: 'Консультация', price: 'по запросу' },
        { price: '100' },
        'junk',
      ]),
    ).toEqual({ 'маникюр классический': 5000, консультация: null })
  })

  it('tolerates non-arrays', () => {
    expect(servicePriceMap(undefined)).toEqual({})
  })
})

describe('serviceKey', () => {
  it('ignores case and spacing', () => {
    expect(serviceKey('  Стрижка   Женская ')).toBe('стрижка женская')
  })
})
