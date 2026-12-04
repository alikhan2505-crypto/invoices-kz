// src/lib/crm/posting/golden1a.ts
// Эталон этапа 1а (план, раздел 2.7): вымышленная компания, три документа, девять проводок и
// ОСВ за ноябрь 2026. Общий для тестов движка и сквозного теста с базой. БИН вида 2711...
// датированы будущим, таких организаций нет. В рантайм приложения не импортируется.
//
// Счёт 5010 взят из спецификации; уставный капитал ТОО обычно учитывают на 5030, вопрос
// бухгалтеру записан в разделе 8 плана (п. 1).

import type { Osv } from '../osv'
import type {
  AccountInfo,
  AccountInfoMap,
  Movement,
  PostingDoc,
  PostingLine,
  StockValuation,
  SubcontoKind,
} from '../types'

export const GOLDEN_IDS = {
  ORG: '10000000-0000-4000-8000-000000000001',
  WH: '10000000-0000-4000-8000-000000000101',
  ITEM_M300: '10000000-0000-4000-8000-000000000201',
  ITEM_CEMENT: '10000000-0000-4000-8000-000000000202',
  CP_ALATAU: '10000000-0000-4000-8000-000000000301',
  CP_CEMENT: '10000000-0000-4000-8000-000000000302',
  DOC_OB: '10000000-0000-4000-8000-000000000401',
  DOC_RECEIPT: '10000000-0000-4000-8000-000000000402',
  DOC_SALE: '10000000-0000-4000-8000-000000000403',
} as const

const ID = GOLDEN_IDS

export const GOLDEN_ITEMS = [
  { id: ID.ITEM_M300, name: 'Бетон М300', kind: 'product', stockAccountCode: '1320', unitCode: 'm3', vatRateCode: 'vat16' },
  { id: ID.ITEM_CEMENT, name: 'Цемент М400', kind: 'material', stockAccountCode: '1310', unitCode: 't', vatRateCode: 'vat16' },
] as const

export const GOLDEN_COUNTERPARTIES = [
  { id: ID.CP_ALATAU, name: 'ТОО «Алатау Строй Инвест»', binIin: '271140002135' },
  { id: ID.CP_CEMENT, name: 'ТОО «Цемент Орталық»', binIin: '271140003252' },
] as const

function account(code: string, subconto: SubcontoKind[] = [], isQuantitative = false, isTechnical = false): AccountInfo {
  return { code, subconto, isQuantitative, isTechnical }
}

/** Повторяет колонки «кол., техн., субконто» посева crm_ref_coa_template. */
export const GOLDEN_ACCOUNTS: AccountInfoMap = Object.fromEntries(
  [
    account('0000', [], false, true),
    account('1010'),
    account('1030'),
    account('1210', ['counterparty']),
    account('1310', ['item', 'warehouse'], true),
    account('1320', ['item', 'warehouse'], true),
    account('1330', ['item', 'warehouse'], true),
    account('1340'),
    account('1420'),
    account('1610', ['counterparty']),
    account('2410'),
    account('2420'),
    account('3110'),
    account('3120'),
    account('3130'),
    account('3150'),
    account('3210'),
    account('3220'),
    account('3310', ['counterparty']),
    account('3350'),
    account('3510', ['counterparty']),
    account('5010'),
    account('5030'),
    account('5610'),
    account('5620'),
    account('5710'),
    account('6010'),
    account('7010'),
    account('7110'),
    account('7210'),
    account('8110'),
    account('8410'),
  ].map((a) => [a.code, a]),
)

function itemLine(l: Pick<PostingLine, 'lineNo' | 'itemId' | 'itemKind' | 'stockAccountCode' | 'qty' | 'price' | 'amount'> & Partial<PostingLine>): PostingLine {
  return { accountCode: null, side: null, counterpartyId: null, vatRateCode: 'novat', vatAmount: '0.00', ...l }
}

function accountLine(lineNo: number, accountCode: string, side: 'dr' | 'cr', amount: string): PostingLine {
  return {
    lineNo, itemId: null, itemKind: null, stockAccountCode: null, accountCode, side, counterpartyId: null,
    qty: null, price: null, amount, vatRateCode: 'novat', vatAmount: '0.00',
  }
}

/** В порядке проведения. */
export const GOLDEN_DOCS: readonly { doc: PostingDoc; docDate: string; period: string; lines: PostingLine[] }[] = [
  {
    doc: { id: ID.DOC_OB, docType: 'opening_balance', counterpartyId: null, warehouseId: ID.WH, vatMode: 'none' },
    docDate: '2026-11-01T00:00:00+05:00',
    period: '2026-11-01',
    lines: [
      itemLine({
        lineNo: 1, itemId: ID.ITEM_M300, itemKind: 'product', stockAccountCode: '1320',
        qty: '150.000', price: '37226.0000', amount: '5583900.00',
      }),
      accountLine(2, '1030', 'dr', '20000000.00'),
      accountLine(3, '5010', 'cr', '500000.00'),
      accountLine(4, '5610', 'cr', '25083900.00'),
    ],
  },
  {
    doc: { id: ID.DOC_RECEIPT, docType: 'receipt', counterpartyId: ID.CP_CEMENT, warehouseId: ID.WH, vatMode: 'excl' },
    docDate: '2026-11-10T10:00:00+05:00',
    period: '2026-11-10',
    lines: [
      itemLine({
        lineNo: 1, itemId: ID.ITEM_CEMENT, itemKind: 'material', stockAccountCode: '1310',
        qty: '60.000', price: '48000.0000', amount: '2880000.00', vatRateCode: 'vat16', vatAmount: '460800.00',
      }),
    ],
  },
  {
    doc: { id: ID.DOC_SALE, docType: 'sale', counterpartyId: ID.CP_ALATAU, warehouseId: ID.WH, vatMode: 'excl' },
    docDate: '2026-11-27T12:00:00+05:00',
    period: '2026-11-27',
    lines: [
      itemLine({
        lineNo: 1, itemId: ID.ITEM_M300, itemKind: 'product', stockAccountCode: '1320',
        qty: '120.000', price: '46500.0000', amount: '5580000.00', vatRateCode: 'vat16', vatAmount: '892800.00',
      }),
    ],
  },
]

function movement(m: Pick<Movement, 'lineNo' | 'ruleId' | 'sourceLineNo' | 'dr' | 'cr' | 'amount' | 'content'> & Partial<Movement>): Movement {
  return {
    qty: null,
    drCounterpartyId: null, drItemId: null, drWarehouseId: null,
    crCounterpartyId: null, crItemId: null, crWarehouseId: null,
    ...m,
  }
}

export const GOLDEN_MOVEMENTS: Record<string, readonly Movement[]> = {
  [ID.DOC_OB]: [
    movement({
      lineNo: 1, ruleId: 'opening_balance.v1.stock', sourceLineNo: 1, dr: '1320', cr: '0000', amount: '5583900.00',
      qty: '150.000', drItemId: ID.ITEM_M300, drWarehouseId: ID.WH, content: 'Ввод начальных остатков: запасы',
    }),
    movement({
      lineNo: 2, ruleId: 'opening_balance.v1.account_dr', sourceLineNo: 2, dr: '1030', cr: '0000',
      amount: '20000000.00', content: 'Ввод начальных остатков: дебетовое сальдо',
    }),
    movement({
      lineNo: 3, ruleId: 'opening_balance.v1.account_cr', sourceLineNo: 3, dr: '0000', cr: '5010',
      amount: '500000.00', content: 'Ввод начальных остатков: кредитовое сальдо',
    }),
    movement({
      lineNo: 4, ruleId: 'opening_balance.v1.account_cr', sourceLineNo: 4, dr: '0000', cr: '5610',
      amount: '25083900.00', content: 'Ввод начальных остатков: кредитовое сальдо',
    }),
  ],
  [ID.DOC_RECEIPT]: [
    movement({
      lineNo: 1, ruleId: 'receipt.v1.goods_net', sourceLineNo: 1, dr: '1310', cr: '3310', amount: '2880000.00',
      qty: '60.000', drItemId: ID.ITEM_CEMENT, drWarehouseId: ID.WH, crCounterpartyId: ID.CP_CEMENT,
      content: 'Поступление запасов',
    }),
    movement({
      lineNo: 2, ruleId: 'receipt.v1.goods_vat', sourceLineNo: 1, dr: '1420', cr: '3310', amount: '460800.00',
      crCounterpartyId: ID.CP_CEMENT, content: 'НДС по поступлению',
    }),
  ],
  [ID.DOC_SALE]: [
    movement({
      lineNo: 1, ruleId: 'sale.v1.revenue_net', sourceLineNo: 1, dr: '1210', cr: '6010', amount: '5580000.00',
      drCounterpartyId: ID.CP_ALATAU, content: 'Выручка от реализации',
    }),
    movement({
      lineNo: 2, ruleId: 'sale.v1.output_vat', sourceLineNo: 1, dr: '1210', cr: '3130', amount: '892800.00',
      drCounterpartyId: ID.CP_ALATAU, content: 'НДС с реализации',
    }),
    movement({
      lineNo: 3, ruleId: 'sale.v1.cogs', sourceLineNo: 1, dr: '7010', cr: '1320', amount: '4467120.00',
      qty: '120.000', crItemId: ID.ITEM_M300, crWarehouseId: ID.WH, content: 'Себестоимость реализации',
    }),
  ],
}

/** Посчитаны независимо (Python hashlib по описанию формата) и зафиксированы: если хеш изменился, изменился формат, и старые документы «не сойдутся». */
export const GOLDEN_HASHES: Record<string, string> = {
  [ID.DOC_OB]: '00cd61a97a34fbe998c8ef020e3c16338394b9f02d6729a129323921a1d4ad39',
  [ID.DOC_RECEIPT]: 'cda90fe4f5b90b1172fa6f28ecc82b6566bd73467035bcd7e25470bb6bc2adf2',
  [ID.DOC_SALE]: 'ea0a84760c3934529ef6494e8a43720a37cab1255f22059d916d81429f4e00be',
}

const Z = '0.00'
function osvRow(code: string, turnoverDr: string, turnoverCr: string, closingDr: string, closingCr: string) {
  return { code, openingDr: Z, openingCr: Z, turnoverDr, turnoverCr, closingDr, closingCr }
}

/** Без accountId: в базе это uuid, в тесте движка код счёта. */
export const GOLDEN_OSV_NOV_2026 = {
  rows: [
    osvRow('0000', '25583900.00', '25583900.00', Z, Z),
    osvRow('1030', '20000000.00', Z, '20000000.00', Z),
    osvRow('1210', '6472800.00', Z, '6472800.00', Z),
    osvRow('1310', '2880000.00', Z, '2880000.00', Z),
    osvRow('1320', '5583900.00', '4467120.00', '1116780.00', Z),
    osvRow('1420', '460800.00', Z, '460800.00', Z),
    osvRow('3130', Z, '892800.00', Z, '892800.00'),
    osvRow('3310', Z, '3340800.00', Z, '3340800.00'),
    osvRow('5010', Z, '500000.00', Z, '500000.00'),
    osvRow('5610', Z, '25083900.00', Z, '25083900.00'),
    osvRow('6010', Z, '5580000.00', Z, '5580000.00'),
    osvRow('7010', '4467120.00', Z, '4467120.00', Z),
  ],
  totals: {
    openingDr: Z,
    openingCr: Z,
    turnoverDr: '65448520.00',
    turnoverCr: '65448520.00',
    closingDr: '35397500.00',
    closingCr: '35397500.00',
  } satisfies Osv['totals'],
}

export const GOLDEN_BALANCES_AFTER: StockValuation = {
  [`1310|${ID.ITEM_CEMENT}|${ID.WH}`]: { qty: '60.000', amount: '2880000.00' },
  [`1320|${ID.ITEM_M300}|${ID.WH}`]: { qty: '30.000', amount: '1116780.00' },
}
