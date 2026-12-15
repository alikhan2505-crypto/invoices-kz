// src/lib/crm/posting/validate.ts
// Проверка документа до сборки проводок (план, раздел 2.6). Возвращает список замечаний с
// номером строки: их показывает и живая панель в форме, и ответ 422 сервера. Сюда же вынесен
// расход остатка по скользящей средней: проверка «хватает ли остатка» и расчёт себестоимости
// обязаны идти по одному правилу, иначе форма и сервер разойдутся.

import { D, cmp, lineAmount, lineVat, toAmount, toQty } from '../money'
import type {
  CrmDocType,
  Issue,
  IssueCode,
  PostingContext,
  PostingDoc,
  PostingLine,
  StockBalance,
  StockValuation,
} from '../types'

const DOC_TYPES: readonly CrmDocType[] = ['opening_balance', 'receipt', 'sale']

export function stockKey(accountCode: string, itemId: string, warehouseId: string): string {
  return `${accountCode}|${itemId}|${warehouseId}`
}

export function valuationFromBalances(rows: readonly StockBalance[]): StockValuation {
  const out: StockValuation = {}
  for (const r of rows) {
    out[stockKey(r.accountCode, r.itemId, r.warehouseId)] = { qty: toQty(r.qty), amount: toAmount(r.amount) }
  }
  return out
}

export interface StockPool {
  /** Себестоимость расхода; null, если остатка не хватает (остаток при этом не меняется). */
  take(key: string, qty: string): string | null
  available(key: string): string
}

/**
 * Остаток, который расходуется строка за строкой внутри документа.
 * Весь остаток уходит всей суммой (без копеечного хвоста), часть по средней с округлением.
 */
export function createStockPool(valuation: StockValuation): StockPool {
  const left = new Map<string, { qty: string; amount: string }>()
  const get = (key: string) =>
    left.get(key) ?? (Object.hasOwn(valuation, key) ? valuation[key] : { qty: '0.000', amount: '0.00' })
  return {
    available: (key) => toQty(get(key).qty),
    take(key, qty) {
      const b = get(key)
      const c = cmp(qty, b.qty)
      if (c > 0) return null
      const cost = c === 0 ? toAmount(b.amount) : toAmount(new D(qty).times(b.amount).div(b.qty))
      left.set(key, { qty: toQty(new D(b.qty).minus(qty)), amount: toAmount(new D(b.amount).minus(cost)) })
      return cost
    },
  }
}

/** Конечное число не больше `scale` знаков и не больше колонки numeric; иначе null. */
function num(x: string | null, scale: number, max: string): InstanceType<typeof D> | null {
  if (x === null || x.trim() === '') return null
  try {
    const d = new D(x)
    if (!d.isFinite() || d.decimalPlaces() > scale || d.abs().gt(max)) return null
    return d
  } catch {
    return null
  }
}

const MAX_QTY = '999999999999.999'
const MAX_PRICE = '999999999999999.9999'
const MAX_AMOUNT = '99999999999999999.99'

export function validateDocument(
  doc: PostingDoc,
  lines: readonly PostingLine[],
  ctx: PostingContext,
): Issue[] {
  const issues: Issue[] = []
  const add = (code: IssueCode, lineNo: number | null = null, params?: Record<string, string>) =>
    issues.push(params ? { code, lineNo, params } : { code, lineNo })

  if (!DOC_TYPES.includes(doc.docType)) {
    add('unsupported_doc_type', null, { docType: String(doc.docType) })
    return issues
  }
  if (lines.length === 0) {
    add('no_lines')
    return issues
  }

  const isOpening = doc.docType === 'opening_balance'
  const hasItems = lines.some((l) => l.itemId !== null)
  if (!isOpening && !doc.counterpartyId) add('missing_counterparty')
  // Реализация одних услуг идёт без склада: у услуги нет остатка (салон → CRM, 12.2026).
  const onlyServices = doc.docType === 'sale' && lines.every((l) => l.itemKind === 'service')
  if ((!isOpening || hasItems) && !doc.warehouseId && !onlyServices) add('missing_warehouse')
  if (!isOpening && doc.vatMode === 'excl' && ctx.orgVatPayer === false) add('org_not_vat_payer')

  const sorted = [...lines].sort((a, b) => a.lineNo - b.lineNo)
  const pool = createStockPool(ctx.valuation)

  for (const l of sorted) {
    const before = issues.length

    if (l.itemId === null) {
      if (!isOpening) {
        add('missing_item', l.lineNo)
        continue
      }
      validateAccountLine(l, ctx, add)
      continue
    }

    // Услуги проводятся только реализацией: поступление услуг и ввод остатков по ним не поддержаны.
    const isService = l.itemKind === 'service'
    if (isService && doc.docType !== 'sale') {
      add('service_item_not_supported', l.lineNo)
      continue
    }
    if (!isService) {
      if (!l.stockAccountCode || !l.itemKind) {
        add('missing_item', l.lineNo)
        continue
      }
      if (!Object.hasOwn(ctx.accounts, l.stockAccountCode)) {
        add('unknown_account', l.lineNo, { account: l.stockAccountCode })
      }
    }

    const qty = num(l.qty, 3, MAX_QTY)
    const price = num(l.price, 4, MAX_PRICE)
    if (!qty || qty.lte(0)) add('qty_invalid', l.lineNo)
    if (!price || price.lt(0)) add('price_invalid', l.lineNo)

    const amount = num(l.amount, 2, MAX_AMOUNT)
    if (!amount || amount.lt(0)) {
      add('amount_mismatch', l.lineNo)
    } else if (qty && price && qty.gt(0) && price.gte(0)) {
      const expected = lineAmount(l.qty as string, l.price as string)
      if (cmp(l.amount, expected) !== 0) add('amount_mismatch', l.lineNo, { expected })
    }

    const vat = num(l.vatAmount, 2, MAX_AMOUNT)
    if (isOpening || doc.vatMode === 'none') {
      if (l.vatRateCode !== 'novat' || !vat || !vat.isZero()) add('vat_not_allowed', l.lineNo)
    } else if (amount && amount.gte(0)) {
      const expected = lineVat(l.amount, l.vatRateCode)
      if (!vat || cmp(l.vatAmount, expected) !== 0) add('vat_mismatch', l.lineNo, { expected })
    }

    // Остаток проверяем только у строк без других замечаний: иначе одна опечатка даёт два текста.
    if (doc.docType === 'sale' && !isService && issues.length === before && doc.warehouseId && l.stockAccountCode) {
      const key = stockKey(l.stockAccountCode, l.itemId, doc.warehouseId)
      const available = pool.available(key)
      if (pool.take(key, toQty(l.qty as string)) === null) {
        add('insufficient_stock', l.lineNo, { available, requested: toQty(l.qty as string) })
      }
    }
  }

  return issues
}

function validateAccountLine(
  l: PostingLine,
  ctx: PostingContext,
  add: (code: IssueCode, lineNo: number | null, params?: Record<string, string>) => void,
): void {
  const account = l.accountCode !== null && Object.hasOwn(ctx.accounts, l.accountCode)
    ? ctx.accounts[l.accountCode]
    : null
  if (!account || account.isTechnical) {
    // 0000 второй стороной ставит само правило; строка «0000 с 0000» бессмысленна
    add('unknown_account', l.lineNo, { account: l.accountCode ?? '' })
  } else if (account.isQuantitative) {
    add('quantitative_account_line', l.lineNo, { account: account.code })
  } else if (account.subconto.includes('counterparty') && !l.counterpartyId) {
    add('missing_counterparty', l.lineNo)
  }
  if (l.side !== 'dr' && l.side !== 'cr') add('opening_side_missing', l.lineNo)

  const amount = num(l.amount, 2, MAX_AMOUNT)
  if (!amount || amount.lte(0)) add('amount_not_positive', l.lineNo)

  const vat = num(l.vatAmount, 2, MAX_AMOUNT)
  if (l.vatRateCode !== 'novat' || !vat || !vat.isZero()) add('vat_not_allowed', l.lineNo)
}
