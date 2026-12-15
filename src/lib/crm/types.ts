// src/lib/crm/types.ts
// Общие типы движка учёта CRM (этап 1а). Контракт между треками: план
// docs/superpowers/plans/2026-11-29-crm-stage-1a.md, разделы 2.1, 2.4, 2.6.
// Только типы: модуль ничего не исполняет и ничего не импортирует, поэтому его
// можно подключать откуда угодно (браузер, маршруты, тесты стенда).

export type CrmDocType = 'opening_balance' | 'receipt' | 'sale'
export type VatMode = 'excl' | 'none'
export type VatRateCode = 'vat16' | 'vat0' | 'novat'
export type ItemKind = 'goods' | 'material' | 'product' | 'service'
export type SubcontoKind = 'counterparty' | 'item' | 'warehouse'
export type Lang = 'ru' | 'kk' | 'en'
export type StockAccountCode = '1310' | '1320' | '1330'

export type RuleId =
  | 'opening_balance.v1.stock'
  | 'opening_balance.v1.account_dr'
  | 'opening_balance.v1.account_cr'
  | 'receipt.v1.goods_net'
  | 'receipt.v1.goods_vat'
  | 'sale.v1.revenue_net'
  | 'sale.v1.output_vat'
  | 'sale.v1.cogs'

/** Одно движение регистра бухгалтерии: одна запись = Дт и Кт. */
export interface Movement {
  /** 1..n по порядку */
  lineNo: number
  /** например 'sale.v1.cogs' */
  ruleId: RuleId
  /** line_no строки документа */
  sourceLineNo: number | null
  /** код счёта, 4 цифры */
  dr: string
  cr: string
  /** ровно 2 знака, '4467120.00' */
  amount: string
  /** ровно 3 знака или null */
  qty: string | null
  drCounterpartyId: string | null
  drItemId: string | null
  drWarehouseId: string | null
  crCounterpartyId: string | null
  crItemId: string | null
  crWarehouseId: string | null
  /** ru-текст правила; в хеш НЕ входит */
  content: string
}

/** Ключи jsonb для crm_apply_posting (snake_case). */
export interface RpcMovement {
  line_no: number
  rule_id: string
  source_line_no: number | null
  dr: string
  cr: string
  amount: string
  qty: string | null
  dr_counterparty_id: string | null
  dr_item_id: string | null
  dr_warehouse_id: string | null
  cr_counterparty_id: string | null
  cr_item_id: string | null
  cr_warehouse_id: string | null
  content: string
}

// ---------------------------------------------------------------------------
// Вход движка проводок

export interface PostingDoc {
  id: string
  docType: CrmDocType
  counterpartyId: string | null
  warehouseId: string | null
  vatMode: VatMode
}

export interface PostingLine {
  lineNo: number
  itemId: string | null
  itemKind: ItemKind | null
  stockAccountCode: StockAccountCode | null
  accountCode: string | null
  side: 'dr' | 'cr' | null
  counterpartyId: string | null
  qty: string | null
  price: string | null
  amount: string
  vatRateCode: VatRateCode
  vatAmount: string
}

export interface AccountInfo {
  code: string
  subconto: SubcontoKind[]
  isQuantitative: boolean
  isTechnical: boolean
}

/** ключ = код счёта */
export type AccountInfoMap = Record<string, AccountInfo>

export interface StockBalance {
  accountCode: string
  itemId: string
  warehouseId: string
  qty: string
  amount: string
}

/** ключ `${accountCode}|${itemId}|${warehouseId}` */
export type StockValuation = Record<string, { qty: string; amount: string }>

export type IssueCode =
  | 'unsupported_doc_type'
  | 'no_lines'
  | 'missing_counterparty'
  | 'missing_warehouse'
  | 'missing_item'
  | 'service_item_not_supported'
  | 'qty_invalid'
  | 'price_invalid'
  | 'amount_mismatch'
  | 'vat_mismatch'
  | 'vat_not_allowed'
  | 'org_not_vat_payer'
  | 'unknown_account'
  | 'quantitative_account_line'
  | 'opening_side_missing'
  | 'amount_not_positive'
  | 'insufficient_stock'

export interface Issue {
  code: IssueCode
  lineNo: number | null
  params?: Record<string, string>
}

// ---------------------------------------------------------------------------
// Шаблоны проводок (данные в posting/templates.ts)

/** Откуда правило берёт код счёта стороны. */
export type RuleAccountSource =
  | { kind: 'fixed'; code: string }
  /** item.stockAccountCode строки (1310 / 1320 / 1330) */
  | { kind: 'itemStock' }
  /** line.accountCode строки ввода остатков */
  | { kind: 'lineAccount' }

/**
 * Сторона правила. Аналитики заполняются только теми видами, которые есть в
 * субконто счёта (crm_account_subconto), поэтому лишних не бывает; обязательная
 * аналитика без источника даёт issue до сборки движений.
 */
export interface RuleSide {
  account: RuleAccountSource
  /** 'doc' = doc.counterpartyId, 'line' = line.counterpartyId */
  counterparty: 'doc' | 'line' | null
  /** line.itemId */
  item: boolean
  /** doc.warehouseId */
  warehouse: boolean
}

export type RuleCondition =
  /** строка с номенклатурой */
  | 'itemLine'
  /** строка с номенклатурой, которая ведётся на складе (не услуга): у услуги нет остатка и себестоимости */
  | 'stockLine'
  /** строка счёта (без номенклатуры), side = dr */
  | 'accountLineDr'
  /** строка счёта (без номенклатуры), side = cr */
  | 'accountLineCr'
  /** line.vatAmount > 0 */
  | 'vatPositive'
  /** line.amount > 0 */
  | 'amountPositive'

export type RuleAmountSource = 'lineAmount' | 'lineVat' | 'movingAverageCost'

export interface PostingRule {
  id: RuleId
  docType: CrmDocType
  /** все условия должны выполняться */
  when: readonly RuleCondition[]
  dr: RuleSide
  cr: RuleSide
  amount: RuleAmountSource
  /** 'lineQty': количество строки, если хотя бы одна сторона количественная */
  qty: 'lineQty' | 'none'
  /** подпись для расшифровки ОСВ */
  label: Record<Lang, string>
  /** ru-текст для колонки crm_gl_entries.content */
  content: string
}

export interface TemplateSet {
  version: string
  rules: readonly PostingRule[]
}

export interface PostingContext {
  accounts: AccountInfoMap
  valuation: StockValuation
  /**
   * false: НДС отдельно не выделяется, иначе он попал бы на 1420 к возмещению, а не в стоимость.
   * Истории статуса в 1а нет: когда появится, здесь должен быть статус на дату документа.
   */
  orgVatPayer?: boolean
  templates?: TemplateSet
}

export type PostingResult =
  | { ok: true; movements: Movement[]; templateVersion: string }
  | { ok: false; issues: Issue[] }
