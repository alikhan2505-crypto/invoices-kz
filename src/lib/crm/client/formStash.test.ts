import { afterEach, describe, expect, it, vi } from 'vitest'
import { clearStash, parseStash, readStash, stashKey, writeStash, type StashedForm } from './formStash'

const form: StashedForm = {
  formId: '10000000-0000-4000-8000-000000000999',
  version: 5,
  header: { docDate: '2026-11-27T12:00', counterpartyId: '', warehouseId: 'wh', vatMode: 'excl', comment: 'правка' },
  itemRows: [{ key: 'a', itemId: 'i', qty: '12,5', price: '46500', vatRateCode: 'vat16' }],
  accountRows: [{ key: 'b', accountId: 'acc', side: 'cr', counterpartyId: '', amount: '100' }],
}

afterEach(() => vi.unstubAllGlobals())

describe('form stash', () => {
  it('keeps users, organizations, documents and new documents of each type apart', () => {
    const keys = [
      stashKey('u1', 'o1', 'd1', 'sale'),
      stashKey('u2', 'o1', 'd1', 'sale'),
      stashKey('u1', 'o2', 'd1', 'sale'),
      stashKey('u1', 'o1', 'd2', 'sale'),
      stashKey('u1', 'o1', null, 'sale'),
      stashKey('u1', 'o1', null, 'receipt'),
    ]
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('reads back what was written and forgets it after clearing', () => {
    const store = new Map<string, string>()
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    const key = stashKey('u1', 'o1', null, 'sale')
    expect(readStash(key)).toBeNull()
    writeStash(key, form)
    expect(readStash(key)).toEqual(form)
    expect(readStash(stashKey('u2', 'o1', null, 'sale'))).toBeNull()
    clearStash(key)
    expect(readStash(key)).toBeNull()
  })

  it('never throws when the storage is blocked or full', () => {
    const boom = () => {
      throw new Error('blocked')
    }
    vi.stubGlobal('sessionStorage', { getItem: boom, setItem: boom, removeItem: boom })
    expect(readStash('k')).toBeNull()
    expect(() => writeStash('k', form)).not.toThrow()
    expect(() => clearStash('k')).not.toThrow()
  })

  it('treats anything that does not look like a saved form as absent', () => {
    expect(parseStash(JSON.stringify(form))).toEqual(form)
    expect(parseStash(JSON.stringify({ ...form, version: null }))).toEqual({ ...form, version: null })
    for (const bad of [
      null, '', '{', '[]', 'null', '1',
      JSON.stringify({ ...form, formId: 1 }),
      JSON.stringify({ ...form, version: '5' }),
      JSON.stringify({ ...form, header: { ...form.header, vatMode: 'incl' } }),
      JSON.stringify({ ...form, header: { ...form.header, comment: null } }),
      JSON.stringify({ ...form, itemRows: [{ ...form.itemRows[0], vatRateCode: 'vat12' }] }),
      JSON.stringify({ ...form, itemRows: {} }),
      JSON.stringify({ ...form, accountRows: [{ ...form.accountRows[0], side: 'left' }] }),
      JSON.stringify({ ...form, accountRows: [null] }),
    ]) {
      expect(parseStash(bad), String(bad)).toBeNull()
    }
  })
})
