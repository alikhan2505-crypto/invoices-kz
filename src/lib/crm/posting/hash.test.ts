import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import type { Movement } from '../types'
import { GOLDEN_IDS, GOLDEN_MOVEMENTS } from './golden1a'
import {
  canonicalJson,
  hashPayload,
  movementsFromStored,
  movementsHash,
  shortHash,
  type StoredGlEntry,
} from './hash'

const sale = GOLDEN_MOVEMENTS[GOLDEN_IDS.DOC_SALE]

function stored(m: Movement, over: Partial<StoredGlEntry> = {}): StoredGlEntry {
  return {
    recorderId: 'doc', lineNo: m.lineNo, ruleId: m.ruleId, sourceLineNo: m.sourceLineNo, drCode: m.dr, crCode: m.cr,
    amount: m.amount, qty: m.qty,
    drCounterpartyId: m.drCounterpartyId, drItemId: m.drItemId, drWarehouseId: m.drWarehouseId,
    crCounterpartyId: m.crCounterpartyId, crItemId: m.crItemId, crWarehouseId: m.crWarehouseId,
    ...over,
  }
}

describe('canonicalJson', () => {
  it('sorts keys and keeps array order', () => {
    expect(canonicalJson({ b: '1', a: null })).toBe('{"a":null,"b":"1"}')
    expect(canonicalJson(['b', 'a', { y: 'ё"', x: [] }])).toBe('["b","a",{"x":[],"y":"ё\\""}]')
  })

  it('forbids anything but strings, null, arrays and objects', () => {
    for (const v of [1, true, undefined, { a: 1 }, ['x', undefined], new Array(1)]) {
      expect(() => canonicalJson(v)).toThrow(TypeError)
    }
  })
})

describe('movementsHash', () => {
  it('equals the node:crypto sha256 of the same canonical string', async () => {
    const expected = createHash('sha256').update(canonicalJson(hashPayload(sale)), 'utf8').digest('hex')
    expect(await movementsHash(sale)).toBe(expected)
    expect(expected).toMatch(/^[0-9a-f]{64}$/)
    expect(shortHash(expected)).toBe(expected.slice(0, 8))
  })

  it('ignores the content text, number formatting and uuid case', async () => {
    const h = await movementsHash(sale)
    const same = sale.map((m) => ({
      ...m,
      content: 'другой текст',
      amount: m.amount.replace(/\.00$/, ''),
      crItemId: m.crItemId?.toUpperCase() ?? null,
    }))
    expect(await movementsHash(same)).toBe(h)
  })

  it('changes when anything that is stored changes', async () => {
    const h = await movementsHash(sale)
    const change = (over: Partial<Movement>) => movementsHash(sale.map((m, i) => (i === 2 ? { ...m, ...over } : m)))
    const variants = await Promise.all([
      change({ amount: '4467120.01' }),
      change({ qty: '120.001' }),
      change({ qty: null }),
      change({ dr: '7110' }),
      change({ ruleId: 'sale.v1.revenue_net' }),
      change({ sourceLineNo: 2 }),
      change({ sourceLineNo: null }),
      change({ crWarehouseId: null }),
      movementsHash(sale.slice(0, 2)),
      movementsHash([]),
    ])
    expect(new Set([h, ...variants]).size).toBe(variants.length + 1)
  })

  it('is the same when recalculated from stored entries in any order', async () => {
    for (const movements of Object.values(GOLDEN_MOVEMENTS)) {
      const rows = movements.map((m) => stored(m, { amount: m.amount.replace(/\.00$/, '') })).reverse()
      expect(await movementsHash(movementsFromStored(rows))).toBe(await movementsHash(movements))
    }
  })
})
