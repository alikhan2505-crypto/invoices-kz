// src/lib/crm/posting/buildPostings.ts
// Документ → движения (план, разделы 2.5 и 2.6). Чистая функция: её вызывает и живая панель
// в браузере, и сервер при проведении, поэтому «что видишь, то и проведётся».

import { cmp, toAmount, toQty } from '../money'
import type {
  AccountInfo,
  Issue,
  Movement,
  PostingContext,
  PostingDoc,
  PostingLine,
  PostingResult,
  PostingRule,
  RpcMovement,
  RuleSide,
} from '../types'
import { TEMPLATES_V1 } from './templates'
import { createStockPool, stockKey, validateDocument } from './validate'

export { valuationFromBalances } from './validate'

function ruleApplies(rule: PostingRule, l: PostingLine): boolean {
  return rule.when.every((c) => {
    switch (c) {
      case 'itemLine':
        return l.itemId !== null
      case 'stockLine':
        return l.itemId !== null && l.itemKind !== 'service'
      case 'accountLineDr':
        return l.itemId === null && l.side === 'dr'
      case 'accountLineCr':
        return l.itemId === null && l.side === 'cr'
      case 'vatPositive':
        return cmp(l.vatAmount, '0') > 0
      case 'amountPositive':
        return cmp(l.amount, '0') > 0
    }
  })
}

function accountCode(s: RuleSide, l: PostingLine): string | null {
  switch (s.account.kind) {
    case 'fixed':
      return s.account.code
    case 'itemStock':
      return l.stockAccountCode
    case 'lineAccount':
      return l.accountCode
  }
}

/** Аналитики стороны: только те виды, которых требует счёт. */
function analytics(s: RuleSide, a: AccountInfo, doc: PostingDoc, l: PostingLine) {
  const counterparty = s.counterparty === 'doc' ? doc.counterpartyId : s.counterparty === 'line' ? l.counterpartyId : null
  return {
    counterpartyId: a.subconto.includes('counterparty') ? counterparty : null,
    itemId: a.subconto.includes('item') && s.item ? l.itemId : null,
    warehouseId: a.subconto.includes('warehouse') && s.warehouse ? doc.warehouseId : null,
  }
}

export function buildPostings(
  doc: PostingDoc,
  lines: readonly PostingLine[],
  ctx: PostingContext,
): PostingResult {
  const issues: Issue[] = validateDocument(doc, lines, ctx)
  if (issues.length > 0) return { ok: false, issues }

  const templates = ctx.templates ?? TEMPLATES_V1
  const rules = templates.rules.filter((r) => r.docType === doc.docType)
  const pool = createStockPool(ctx.valuation)
  const movements: Movement[] = []

  for (const l of [...lines].sort((a, b) => a.lineNo - b.lineNo)) {
    for (const rule of rules) {
      if (!ruleApplies(rule, l)) continue

      const drCode = accountCode(rule.dr, l)
      const crCode = accountCode(rule.cr, l)
      const dr = drCode !== null && Object.hasOwn(ctx.accounts, drCode) ? ctx.accounts[drCode] : null
      const cr = crCode !== null && Object.hasOwn(ctx.accounts, crCode) ? ctx.accounts[crCode] : null
      if (!dr || !cr) {
        issues.push({
          code: 'unknown_account',
          lineNo: l.lineNo,
          params: { account: (!dr ? drCode : crCode) ?? '' },
        })
        continue
      }

      let amount: string
      switch (rule.amount) {
        case 'lineAmount':
          amount = toAmount(l.amount)
          break
        case 'lineVat':
          amount = toAmount(l.vatAmount)
          break
        case 'movingAverageCost': {
          const key = stockKey(cr.code, l.itemId ?? '', doc.warehouseId ?? '')
          const cost = pool.take(key, toQty(l.qty ?? '0'))
          if (cost === null) {
            issues.push({ code: 'insufficient_stock', lineNo: l.lineNo })
            continue
          }
          amount = cost
          break
        }
      }

      const d = analytics(rule.dr, dr, doc, l)
      const c = analytics(rule.cr, cr, doc, l)
      movements.push({
        lineNo: movements.length + 1,
        ruleId: rule.id,
        sourceLineNo: l.lineNo,
        dr: dr.code,
        cr: cr.code,
        amount,
        qty: rule.qty === 'lineQty' && (dr.isQuantitative || cr.isQuantitative) ? toQty(l.qty ?? '0') : null,
        drCounterpartyId: d.counterpartyId,
        drItemId: d.itemId,
        drWarehouseId: d.warehouseId,
        crCounterpartyId: c.counterpartyId,
        crItemId: c.itemId,
        crWarehouseId: c.warehouseId,
        content: rule.content,
      })
    }
  }

  if (issues.length > 0) return { ok: false, issues }
  return { ok: true, movements, templateVersion: templates.version }
}

export function toRpcMovements(m: readonly Movement[]): RpcMovement[] {
  return m.map((x) => ({
    line_no: x.lineNo,
    rule_id: x.ruleId,
    source_line_no: x.sourceLineNo,
    dr: x.dr,
    cr: x.cr,
    amount: x.amount,
    qty: x.qty,
    dr_counterparty_id: x.drCounterpartyId,
    dr_item_id: x.drItemId,
    dr_warehouse_id: x.drWarehouseId,
    cr_counterparty_id: x.crCounterpartyId,
    cr_item_id: x.crItemId,
    cr_warehouse_id: x.crWarehouseId,
    content: x.content,
  }))
}
