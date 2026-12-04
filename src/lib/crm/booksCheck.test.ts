import { describe, expect, it } from 'vitest'
import { SQL_CHECK_IDS, booksVerdict, fromSqlRows, verifyStoredHashes } from './booksCheck'
import { GOLDEN_IDS, GOLDEN_MOVEMENTS } from './posting/golden1a'
import { movementsHash, type StoredGlEntry } from './posting/hash'

const DOC = GOLDEN_IDS.DOC_SALE
const entries: StoredGlEntry[] = GOLDEN_MOVEMENTS[DOC].map((m) => ({
  recorderId: DOC, lineNo: m.lineNo, ruleId: m.ruleId, sourceLineNo: m.sourceLineNo, drCode: m.dr, crCode: m.cr,
  amount: m.amount, qty: m.qty,
  drCounterpartyId: m.drCounterpartyId, drItemId: m.drItemId, drWarehouseId: m.drWarehouseId,
  crCounterpartyId: m.crCounterpartyId, crItemId: m.crItemId, crWarehouseId: m.crWarehouseId,
}))

describe('verifyStoredHashes', () => {
  it('accepts documents whose entries match the hash', async () => {
    const movementsHashValue = await movementsHash(GOLDEN_MOVEMENTS[DOC])
    expect(await verifyStoredHashes([{ id: DOC, movementsHash: movementsHashValue }], entries)).toEqual({
      id: 'hash_matches', ok: true, problemCount: 0, sample: [],
    })
    expect((await verifyStoredHashes([], [])).ok).toBe(true)
  })

  it('catches a changed amount, a missing entry and a document without a hash', async () => {
    const h = await movementsHash(GOLDEN_MOVEMENTS[DOC])
    const changed = entries.map((e, i) => (i === 0 ? { ...e, amount: '5580000.01' } : e))
    for (const [hash, rows] of [[h, changed], [h, entries.slice(1)], [h, []], [null, entries]] as const) {
      expect(await verifyStoredHashes([{ id: DOC, movementsHash: hash }], rows)).toEqual({
        id: 'hash_matches', ok: false, problemCount: 1, sample: [DOC],
      })
    }
  })

  it('limits the sample to five documents', async () => {
    const docs = Array.from({ length: 7 }, (_, i) => ({ id: `d${i}`, movementsHash: 'x' }))
    const r = await verifyStoredHashes(docs, [])
    expect(r.problemCount).toBe(7)
    expect(r.sample).toEqual(['d0', 'd1', 'd2', 'd3', 'd4'])
  })
})

describe('fromSqlRows and booksVerdict', () => {
  const okRows = SQL_CHECK_IDS.map((check_id) => ({ check_id, ok: true, problem_count: 0, sample: [] as unknown }))

  it('is ok only when every check passed', () => {
    expect(booksVerdict(fromSqlRows(okRows))).toEqual({ ok: true, failed: [] })
    const bad = okRows.map((r) =>
      r.check_id === 'no_negative_stock' ? { ...r, ok: false, problem_count: 2, sample: ['a', 5, 'b'] } : r,
    )
    const results = fromSqlRows(bad)
    expect(results.find((r) => r.id === 'no_negative_stock')).toEqual({
      id: 'no_negative_stock', ok: false, problemCount: 2, sample: ['a', 'b'],
    })
    expect(booksVerdict(results)).toEqual({ ok: false, failed: ['no_negative_stock'] })
  })

  it('treats a check that did not run as failed, never as passed', () => {
    const results = fromSqlRows([...okRows.slice(1), { check_id: 'mystery', ok: true, problem_count: 0, sample: null }])
    expect(results).toHaveLength(7)
    expect(booksVerdict(results)).toEqual({ ok: false, failed: ['posted_have_entries'] })
    expect(booksVerdict([])).toEqual({ ok: false, failed: [] })
  })
})
