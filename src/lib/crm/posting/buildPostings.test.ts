import { describe, expect, it } from 'vitest'
import type { IssueCode, PostingContext, PostingDoc, PostingLine, StockValuation } from '../types'
import { lineAmount, lineVat } from '../money'
import { buildPostings, toRpcMovements, valuationFromBalances } from './buildPostings'
import { GOLDEN_ACCOUNTS, GOLDEN_DOCS } from './golden1a'
import { TEMPLATES_V1, describeRule } from './templates'
import { validateDocument } from './validate'

const WH = 'wh-1'
const CP = 'cp-1'
const KEY = `1330|item-1|${WH}`

const ctx = (valuation: StockValuation = {}): PostingContext => ({ accounts: GOLDEN_ACCOUNTS, valuation })

const receipt: PostingDoc = { id: 'd', docType: 'receipt', counterpartyId: CP, warehouseId: WH, vatMode: 'excl' }
const sale: PostingDoc = { ...receipt, docType: 'sale' }
const opening: PostingDoc = { id: 'd', docType: 'opening_balance', counterpartyId: null, warehouseId: WH, vatMode: 'none' }

function line(over: Partial<PostingLine> = {}): PostingLine {
  const base: PostingLine = {
    lineNo: 1, itemId: 'item-1', itemKind: 'goods', stockAccountCode: '1330', accountCode: null, side: null,
    counterpartyId: null, qty: '2.000', price: '50.0000', amount: '', vatRateCode: 'vat16', vatAmount: '',
    ...over,
  }
  if (over.amount === undefined && base.qty && base.price) base.amount = lineAmount(base.qty, base.price)
  if (over.vatAmount === undefined) base.vatAmount = lineVat(base.amount, base.vatRateCode)
  return base
}

function accountLine(over: Partial<PostingLine> = {}): PostingLine {
  return line({
    itemId: null, itemKind: null, stockAccountCode: null, accountCode: '1030', side: 'dr', qty: null, price: null,
    amount: '100.00', vatRateCode: 'novat', vatAmount: '0.00', ...over,
  })
}

function codes(doc: PostingDoc, lines: PostingLine[], c: PostingContext = ctx()): IssueCode[] {
  const r = buildPostings(doc, lines, c)
  return r.ok ? [] : r.issues.map((i) => i.code)
}

describe('validateDocument', () => {
  const cases: [string, PostingDoc, PostingLine[], IssueCode[]][] = [
    ['unsupported document', { ...receipt, docType: 'transfer' as never }, [line()], ['unsupported_doc_type']],
    ['no lines', receipt, [], ['no_lines']],
    ['receipt without a counterparty', { ...receipt, counterpartyId: null }, [line()], ['missing_counterparty']],
    ['receipt without a warehouse', { ...receipt, warehouseId: null }, [line()], ['missing_warehouse']],
    ['opening stock without a warehouse', { ...opening, warehouseId: null }, [line({ vatRateCode: 'novat' })], ['missing_warehouse']],
    ['line without an item', receipt, [accountLine()], ['missing_item']],
    ['service item', receipt, [line({ itemKind: 'service' })], ['service_item_not_supported']],
    ['zero quantity', receipt, [line({ qty: '0.000' })], ['qty_invalid']],
    ['quantity with four decimals', receipt, [line({ qty: '1.0001', amount: '50.01' })], ['qty_invalid']],
    ['negative price', receipt, [line({ price: '-1.0000', amount: '0.00' })], ['price_invalid']],
    ['amount differs from qty by price', receipt, [line({ amount: '100.01' })], ['amount_mismatch']],
    ['garbage amount', receipt, [line({ amount: 'abc', vatAmount: '0.00' })], ['amount_mismatch']],
    ['VAT differs from the rate', receipt, [line({ vatAmount: '15.99' })], ['vat_mismatch']],
    ['VAT in a document without VAT', { ...receipt, vatMode: 'none' }, [line()], ['vat_not_allowed']],
    ['VAT in opening stock', opening, [line()], ['vat_not_allowed']],
    ['unknown opening account', opening, [accountLine({ accountCode: '9999' })], ['unknown_account']],
    ['technical account as a line', opening, [accountLine({ accountCode: '0000' })], ['unknown_account']],
    ['prototype key as an account code', opening, [accountLine({ accountCode: 'constructor' })], ['unknown_account']],
    ['quantitative account without an item', opening, [accountLine({ accountCode: '1330' })], ['quantitative_account_line']],
    ['opening line without a side', opening, [accountLine({ side: null })], ['opening_side_missing']],
    ['opening line with zero amount', opening, [accountLine({ amount: '0.00' })], ['amount_not_positive']],
    ['opening 1210 without a counterparty', opening, [accountLine({ accountCode: '1210' })], ['missing_counterparty']],
    ['sale without stock', sale, [line()], ['insufficient_stock']],
  ]

  it.each(cases)('%s', (_name, doc, lines, expected) => {
    expect(codes(doc, lines)).toEqual(expected)
  })

  it('reports the line number and the expected value', () => {
    expect(validateDocument(receipt, [line({ lineNo: 4, vatAmount: '1.00' })], ctx())).toEqual([
      { code: 'vat_mismatch', lineNo: 4, params: { expected: '16.00' } },
    ])
  })

  it('explains how much stock is missing, counting earlier lines of the same item', () => {
    const c = ctx({ [KEY]: { qty: '3.000', amount: '300.00' } })
    expect(validateDocument(sale, [line({ lineNo: 1 }), line({ lineNo: 2 })], c)).toEqual([
      { code: 'insufficient_stock', lineNo: 2, params: { available: '1.000', requested: '2.000' } },
    ])
  })

  it('needs no warehouse when opening balances have only account lines', () => {
    expect(codes({ ...opening, warehouseId: null }, [accountLine()])).toEqual([])
  })
})

describe('sale of services (salon → CRM)', () => {
  const svc = (over: Partial<PostingLine> = {}) =>
    line({ itemKind: 'service', stockAccountCode: '1330', qty: '1.000', price: '5000.0000', ...over })
  const saleNoWh: PostingDoc = { ...sale, warehouseId: null }

  it('posts revenue and VAT, with no cost and no warehouse', () => {
    const r = buildPostings(saleNoWh, [svc()], ctx())
    expect(r.ok && r.movements.map((m) => [m.ruleId, m.dr, m.cr, m.amount])).toEqual([
      ['sale.v1.revenue_net', '1210', '6010', '5000.00'],
      ['sale.v1.output_vat', '1210', '3130', '800.00'],
    ])
  })

  it('a service without VAT gives revenue only', () => {
    const r = buildPostings({ ...saleNoWh, vatMode: 'none' }, [svc({ vatRateCode: 'novat' })], ctx())
    expect(r.ok && r.movements.map((m) => m.ruleId)).toEqual(['sale.v1.revenue_net'])
  })

  it('a service next to goods still needs a warehouse and stock for the goods', () => {
    expect(codes(saleNoWh, [svc(), line({ lineNo: 2 })])).toContain('missing_warehouse')
  })

  it('services are still refused in a receipt', () => {
    expect(codes(receipt, [svc()])).toEqual(['service_item_not_supported'])
  })

  it('goods sales keep their cost movement', () => {
    const c = ctx({ [KEY]: { qty: '2.000', amount: '70.00' } })
    const r = buildPostings(sale, [line()], c)
    expect(r.ok && r.movements.map((m) => m.ruleId)).toContain('sale.v1.cogs')
  })
})

describe('buildPostings', () => {
  it('receipt with VAT gives stock and recoverable VAT', () => {
    const r = buildPostings(receipt, [line()], ctx())
    expect(r.ok && r.movements).toEqual([
      {
        lineNo: 1, ruleId: 'receipt.v1.goods_net', sourceLineNo: 1, dr: '1330', cr: '3310', amount: '100.00',
        qty: '2.000', drCounterpartyId: null, drItemId: 'item-1', drWarehouseId: WH,
        crCounterpartyId: CP, crItemId: null, crWarehouseId: null, content: 'Поступление запасов',
      },
      {
        lineNo: 2, ruleId: 'receipt.v1.goods_vat', sourceLineNo: 1, dr: '1420', cr: '3310', amount: '16.00',
        qty: null, drCounterpartyId: null, drItemId: null, drWarehouseId: null,
        crCounterpartyId: CP, crItemId: null, crWarehouseId: null, content: 'НДС по поступлению',
      },
    ])
    expect(r.ok && r.templateVersion).toBe('crm-v1-2026-11')
  })

  it('receipt without VAT gives a single movement', () => {
    const r = buildPostings({ ...receipt, vatMode: 'none' }, [line({ vatRateCode: 'novat' })], ctx())
    expect(r.ok && r.movements.map((m) => m.ruleId)).toEqual(['receipt.v1.goods_net'])
  })

  it('a zero rate creates no VAT movement', () => {
    const r = buildPostings(receipt, [line({ vatRateCode: 'vat0' })], ctx())
    expect(r.ok && r.movements.map((m) => m.ruleId)).toEqual(['receipt.v1.goods_net'])
  })

  it('a free sale has cost but no revenue', () => {
    const c = ctx({ [KEY]: { qty: '2.000', amount: '70.00' } })
    const r = buildPostings(sale, [line({ price: '0.0000' })], c)
    expect(r.ok && r.movements.map((m) => [m.ruleId, m.amount])).toEqual([['sale.v1.cogs', '70.00']])
  })

  it('moving average: 3 pcs for 100.00, sell 1 then 2, nothing is left', () => {
    const start = { [KEY]: { qty: '3.000', amount: '100.00' } }
    const first = buildPostings(sale, [line({ qty: '1.000' })], ctx(start))
    expect(first.ok && first.movements.at(-1)).toMatchObject({ ruleId: 'sale.v1.cogs', amount: '33.33', qty: '1.000' })

    const second = buildPostings(sale, [line({ qty: '2.000' })], ctx({ [KEY]: { qty: '2.000', amount: '66.67' } }))
    expect(second.ok && second.movements.at(-1)).toMatchObject({ amount: '66.67' })

    // то же двумя строками одного документа: остаток расходуется последовательно
    const both = buildPostings(sale, [line({ lineNo: 1, qty: '1.000' }), line({ lineNo: 2, qty: '2.000' })], ctx(start))
    expect(both.ok && both.movements.filter((m) => m.ruleId === 'sale.v1.cogs').map((m) => m.amount)).toEqual([
      '33.33',
      '66.67',
    ])
  })

  it('does not change the valuation it was given', () => {
    const valuation = { [KEY]: { qty: '3.000', amount: '100.00' } }
    buildPostings(sale, [line()], ctx(valuation))
    expect(valuation).toEqual({ [KEY]: { qty: '3.000', amount: '100.00' } })
  })

  it('numbers movements from 1 in line order, whatever the input order', () => {
    const r = buildPostings(
      receipt,
      [line({ lineNo: 7, itemId: 'b' }), line({ lineNo: 2, itemId: 'a' })],
      ctx(),
    )
    expect(r.ok && r.movements.map((m) => [m.lineNo, m.sourceLineNo])).toEqual([[1, 2], [2, 2], [3, 7], [4, 7]])
  })

  it('opening balances: the counterparty goes only to accounts that require it', () => {
    const r = buildPostings(
      opening,
      [
        accountLine({ lineNo: 1, accountCode: '1210', counterpartyId: CP }),
        accountLine({ lineNo: 2, accountCode: '1030', counterpartyId: CP }),
        accountLine({ lineNo: 3, accountCode: '3310', side: 'cr', counterpartyId: CP }),
      ],
      ctx(),
    )
    expect(r.ok && r.movements.map((m) => [m.dr, m.cr, m.drCounterpartyId, m.crCounterpartyId])).toEqual([
      ['1210', '0000', CP, null],
      ['1030', '0000', null, null],
      ['0000', '3310', null, CP],
    ])
  })

  it('reports an account missing in the organization instead of posting without it', () => {
    const { ['3130']: _removed, ...accounts } = GOLDEN_ACCOUNTS
    const c = { accounts, valuation: { [KEY]: { qty: '2.000', amount: '70.00' } } }
    const r = buildPostings(sale, [line()], c)
    expect(r).toEqual({ ok: false, issues: [{ code: 'unknown_account', lineNo: 1, params: { account: '3130' } }] })
  })
})

describe('helpers', () => {
  it('valuationFromBalances normalizes the scale', () => {
    expect(
      valuationFromBalances([{ accountCode: '1330', itemId: 'item-1', warehouseId: WH, qty: '3', amount: '100' }]),
    ).toEqual({ [KEY]: { qty: '3.000', amount: '100.00' } })
  })

  it('toRpcMovements renames every key', () => {
    const r = buildPostings(receipt, [line()], ctx())
    if (!r.ok) throw new Error('expected movements')
    expect(toRpcMovements(r.movements)[0]).toEqual({
      line_no: 1, rule_id: 'receipt.v1.goods_net', source_line_no: 1, dr: '1330', cr: '3310', amount: '100.00',
      qty: '2.000', dr_counterparty_id: null, dr_item_id: 'item-1', dr_warehouse_id: WH,
      cr_counterparty_id: CP, cr_item_id: null, cr_warehouse_id: null, content: 'Поступление запасов',
    })
  })

  it('every rule has labels in three languages and unique ids', () => {
    const ids = TEMPLATES_V1.rules.map((r) => r.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const r of TEMPLATES_V1.rules) {
      for (const lang of ['ru', 'kk', 'en'] as const) {
        expect(describeRule(r.id, lang).length, `${r.id} ${lang}`).toBeGreaterThan(3)
        expect(describeRule(r.id, lang)).not.toMatch(/[—–]/)
      }
    }
    expect(describeRule('unknown.rule', 'ru')).toBe('unknown.rule')
  })
})

describe('VAT and the organization', () => {
  it('an organization that does not pay VAT cannot show it separately; unknown status is not judged', () => {
    const { doc, lines } = GOLDEN_DOCS[1]
    const ctx = (orgVatPayer?: boolean) => ({ accounts: GOLDEN_ACCOUNTS, valuation: {}, orgVatPayer })
    expect(buildPostings(doc, lines, ctx(false))).toEqual({
      ok: false, issues: [{ code: 'org_not_vat_payer', lineNo: null }],
    })
    expect(buildPostings(doc, lines, ctx(true)).ok).toBe(true)
    expect(buildPostings(doc, lines, ctx()).ok).toBe(true)
    // ввод остатков НДС не выделяет, режим шапки ему безразличен
    expect(buildPostings({ ...GOLDEN_DOCS[0].doc, vatMode: 'excl' }, GOLDEN_DOCS[0].lines, ctx(false)).ok).toBe(true)
    // с режимом «без НДС» неплательщик проводит как обычно, весь счёт поставщика идёт в стоимость
    const gross = [{ ...lines[0], price: '55680.0000', amount: '3340800.00', vatRateCode: 'novat' as const, vatAmount: '0.00' }]
    const r = buildPostings({ ...doc, vatMode: 'none' }, gross, ctx(false))
    expect(r.ok && r.movements.map((m) => [m.dr, m.cr, m.amount])).toEqual([['1310', '3310', '3340800.00']])
  })
})
