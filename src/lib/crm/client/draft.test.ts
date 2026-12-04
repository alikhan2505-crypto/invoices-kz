import { describe, expect, it } from 'vitest'
import { buildPostings } from '../posting/buildPostings'
import { movementsHash } from '../posting/hash'
import { GOLDEN_ACCOUNTS, GOLDEN_DOCS, GOLDEN_HASHES, GOLDEN_IDS as G, GOLDEN_ITEMS } from '../posting/golden1a'
import {
  badLineNumber, buildDraftLines, editableNumber, openingTotals, rowTotals, rowsFromLines,
  type AccountRow, type ItemRow,
} from './draft'
import type { CrmAccount, CrmDocumentLine, CrmItem } from './types'

const items = new Map<string, CrmItem>(
  GOLDEN_ITEMS.map((i) => [i.id, {
    id: i.id, kind: i.kind, name: i.name, sku: null, unitId: `unit-${i.unitCode}`,
    stockAccountCode: i.stockAccountCode, vatRateCode: i.vatRateCode,
  }]),
)
const accounts = new Map<string, CrmAccount>(
  Object.values(GOLDEN_ACCOUNTS).map((a) => [`acc-${a.code}`, {
    id: `acc-${a.code}`, code: a.code, nameRu: a.code, nameKk: a.code, nameEn: a.code, kind: 'AP',
    isQuantitative: a.isQuantitative, isTechnical: a.isTechnical, subconto: a.subconto,
  }]),
)
const refs = { items, accounts }
const itemRow = (over: Partial<ItemRow> = {}): ItemRow => ({
  key: 'i1', itemId: G.ITEM_M300, qty: '120', price: '46 500', vatRateCode: 'vat16', ...over,
})
const accountRow = (over: Partial<AccountRow> = {}): AccountRow => ({
  key: 'a1', accountId: 'acc-1030', side: 'dr', counterpartyId: '', amount: '20 000 000', ...over,
})

describe('buildDraftLines', () => {
  it('what a person types gives exactly the golden documents and hashes', async () => {
    const typed: Record<string, { itemRows: ItemRow[]; accountRows: AccountRow[] }> = {
      [G.DOC_OB]: {
        itemRows: [itemRow({ qty: '150', price: '37226', vatRateCode: 'vat16' })],
        accountRows: [
          accountRow(),
          accountRow({ key: 'a2', accountId: 'acc-5010', side: 'cr', amount: '500000,00' }),
          accountRow({ key: 'a3', accountId: 'acc-5610', side: 'cr', amount: '25 083 900' }),
        ],
      },
      [G.DOC_RECEIPT]: {
        itemRows: [itemRow({ itemId: G.ITEM_CEMENT, qty: '60', price: '48000' })], accountRows: [],
      },
      [G.DOC_SALE]: { itemRows: [itemRow()], accountRows: [] },
    }
    const valuation = { [`1320|${G.ITEM_M300}|${G.WH}`]: { qty: '150.000', amount: '5583900.00' } }
    for (const { doc, lines } of GOLDEN_DOCS) {
      const t = typed[doc.id]
      const draft = buildDraftLines(doc.docType, doc.vatMode, t.itemRows, t.accountRows, refs, 'ru')
      expect(draft.problems.size).toBe(0)
      expect(draft.posting).toEqual(lines)
      const result = buildPostings(doc, draft.posting, { accounts: GOLDEN_ACCOUNTS, valuation })
      expect(result.ok && (await movementsHash(result.movements))).toBe(GOLDEN_HASHES[doc.id])
    }
  })

  it('skips blank rows and keeps one numbering for goods and accounts', () => {
    const d = buildDraftLines('opening_balance', 'none', [
      itemRow({ key: 'empty', itemId: '', qty: ' ', price: '' }),
      itemRow({ key: 'goods' }),
    ], [
      accountRow({ key: 'blank', accountId: '', amount: '' }),
      accountRow({ key: 'cash' }),
    ], refs, 'ru')
    expect(d.lines.map((l) => l.lineNo)).toEqual([1, 2])
    expect([...d.rowByLine]).toEqual([[1, 'goods'], [2, 'cash']])
    expect([...d.lineByRow]).toEqual([['goods', 1], ['cash', 2]])
    expect(d.lines[0]).toMatchObject({ unitId: 'unit-m3', vatRateCode: 'novat', vatAmount: '0.00' })
  })

  it('a sale ignores account rows, and the no-VAT mode drops the chosen rate', () => {
    const d = buildDraftLines('sale', 'none', [itemRow()], [accountRow()], refs, 'ru')
    expect(d.lines).toHaveLength(1)
    expect(d.lines[0]).toMatchObject({ amount: '5580000.00', vatRateCode: 'novat', vatAmount: '0.00' })
  })

  it('reports what cannot be saved and lets an unfinished draft through', () => {
    const problems = (row: Partial<ItemRow>) =>
      buildDraftLines('sale', 'excl', [itemRow(row)], [], refs, 'ru').problems.get('i1') ?? []
    expect(problems({ itemId: '' })).toEqual(['item'])
    expect(problems({ itemId: 'deleted' })).toEqual(['item'])
    expect(problems({ qty: '1,2345' })).toEqual(['qty'])
    expect(problems({ qty: '0' })).toEqual(['qty'])
    expect(problems({ price: 'abc' })).toEqual(['price'])
    expect(problems({ qty: '999999999999', price: '999999999999999' })).toEqual(['price'])
    expect(problems({ qty: '', price: '' })).toEqual([])
    const draft = buildDraftLines('sale', 'excl', [itemRow({ qty: '', price: '' })], [], refs, 'ru')
    expect(draft.lines[0]).toMatchObject({ qty: null, price: null, amount: '0.00', vatAmount: '0.00' })

    const acc = (row: Partial<AccountRow>) =>
      buildDraftLines('opening_balance', 'none', [], [accountRow(row)], refs, 'ru').problems.get('a1') ?? []
    expect(acc({ accountId: '' })).toEqual(['account'])
    expect(acc({ amount: '1,999' })).toEqual(['amount'])
    expect(acc({ amount: '' })).toEqual([])
  })

  it('never reads an English thousands separator as a decimal comma', () => {
    const build = (row: Partial<ItemRow>, lang: 'ru' | 'en') =>
      buildDraftLines('opening_balance', 'none', [itemRow(row)], [accountRow({ amount: '1,500' })], refs, lang)
    // по-русски запятая отделяет дробь
    expect(build({ qty: '1,000', price: '1,5' }, 'ru').lines[0]).toMatchObject({ qty: '1.000', price: '1.5000' })
    // по-английски «1,000» это тысяча: отказ, а не ошибка в тысячу раз
    const en = build({ qty: '1,000', price: '1,500' }, 'en')
    expect(en.problems.get('i1')).toEqual(['qty', 'price'])
    expect(en.problems.get('a1')).toEqual(['amount'])
    expect(en.lines[0]).toMatchObject({ qty: null, price: null, amount: '0.00' })
    expect(build({ qty: '1 000', price: '1.5' }, 'en').lines[0]).toMatchObject({ qty: '1000.000', price: '1.5000' })
    expect(rowTotals({ qty: '1,000', price: '1', vatRateCode: 'novat' }, 'en')).toBeNull()
  })

  it('keeps the counterparty only on accounts that need one', () => {
    const line = (accountId: string) =>
      buildDraftLines('opening_balance', 'none', [], [accountRow({ accountId, counterpartyId: G.CP_ALATAU })], refs, 'ru').lines[0]
    expect(line('acc-1210').counterpartyId).toBe(G.CP_ALATAU)
    expect(line('acc-1030').counterpartyId).toBeNull()
  })
})

describe('form helpers', () => {
  it('rowTotals needs both numbers', () => {
    expect(rowTotals({ qty: '120', price: '46500', vatRateCode: 'vat16' }, 'ru')).toEqual({ amount: '5580000.00', vatAmount: '892800.00' })
    expect(rowTotals({ qty: '', price: '1', vatRateCode: 'vat16' }, 'ru')).toBeNull()
  })

  it('openingTotals puts stock on the debit side', () => {
    expect(openingTotals(GOLDEN_DOCS[0].lines)).toEqual({ dr: '25583900.00', cr: '25583900.00' })
    expect(openingTotals([])).toEqual({ dr: '0.00', cr: '0.00' })
  })

  it('a saved document goes back to the same rows', () => {
    for (const { doc } of GOLDEN_DOCS) {
      const source = GOLDEN_DOCS.find((d) => d.doc.id === doc.id)!
      const lines: CrmDocumentLine[] = source.lines.map((l) => ({
        lineNo: l.lineNo, itemId: l.itemId, unitId: l.itemId ? items.get(l.itemId)!.unitId : null,
        accountId: l.accountCode ? `acc-${l.accountCode}` : null, side: l.side, counterpartyId: l.counterpartyId,
        qty: l.qty, price: l.price, amount: l.amount, vatRateCode: l.vatRateCode, vatAmount: l.vatAmount,
      }))
      for (const lang of ['ru', 'en'] as const) {
        const rows = rowsFromLines(lines, lang)
        expect(buildDraftLines(doc.docType, doc.vatMode, rows.itemRows, rows.accountRows, refs, lang).lines).toEqual(lines)
      }
    }
  })

  it('editableNumber and badLineNumber', () => {
    expect(editableNumber('37226.0000', 'ru')).toBe('37226')
    expect(editableNumber('1.500', 'ru')).toBe('1,5')
    expect(editableNumber('1.500', 'en')).toBe('1.5')
    expect(editableNumber('100', 'ru')).toBe('100')
    expect(editableNumber(null, 'ru')).toBe('')
    expect(badLineNumber('CRM_BAD_LINE: line 3: violates check')).toBe(3)
    expect(badLineNumber('CRM_BAD_LINE: line ?: bad json')).toBeNull()
    expect(badLineNumber('other')).toBeNull()
  })
})
