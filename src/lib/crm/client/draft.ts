// src/lib/crm/client/draft.ts
// Строки формы документа ↔ строки базы и вход движка. Чистый модуль без Supabase: одна и та же
// раскладка строк уходит и в crm_save_draft, и в живую панель, поэтому номер строки в замечании
// движка, в ошибке базы и на экране один и тот же.

import { lineAmount, lineVat, parseDecimalInput, sumAmounts } from '../money'
import type { CrmDocType, Lang, PostingLine, VatMode, VatRateCode } from '../types'
import type { CrmAccount, CrmDocumentLine, CrmItem } from './types'

export interface ItemRow {
  key: string
  itemId: string
  qty: string
  price: string
  vatRateCode: VatRateCode
}

export interface AccountRow {
  key: string
  accountId: string
  side: 'dr' | 'cr'
  counterpartyId: string
  amount: string
}

/** Поле, из-за которого строку нельзя даже записать черновиком. */
export type RowProblem = 'item' | 'qty' | 'price' | 'account' | 'amount'

/** Шапка формы: значения полей как есть. */
export interface FormHeader {
  /** значение datetime-local по Алматы */
  docDate: string
  counterpartyId: string
  warehouseId: string
  vatMode: VatMode
  comment: string
}

export interface FormValues {
  header: FormHeader
  itemRows: ItemRow[]
  accountRows: AccountRow[]
}

export interface DraftLines {
  lines: CrmDocumentLine[]
  posting: PostingLine[]
  /** ключ строки формы → проблемные поля */
  problems: Map<string, RowProblem[]>
  /** номер строки документа → ключ строки формы */
  rowByLine: Map<number, string>
  /** ключ строки формы → номер строки документа */
  lineByRow: Map<string, number>
}

// numeric(19,2): 17 цифр, точка, 2 знака
const MAX_AMOUNT_LENGTH = 20

/** Сумма и НДС строки для показа; null, если количество или цена ещё не введены. */
export function rowTotals(
  row: Pick<ItemRow, 'qty' | 'price' | 'vatRateCode'>,
  lang: Lang,
): { amount: string; vatAmount: string } | null {
  const qty = parseDecimalInput(row.qty, 3, lang)
  const price = parseDecimalInput(row.price, 4, lang)
  if (qty === null || price === null) return null
  const amount = lineAmount(qty, price)
  return { amount, vatAmount: lineVat(amount, row.vatRateCode) }
}

const isBlankItem = (r: ItemRow) => r.itemId === '' && r.qty.trim() === '' && r.price.trim() === ''
const isBlankAccount = (r: AccountRow) => r.accountId === '' && r.amount.trim() === ''

/** Пустые строки пропускаются; номера идут подряд: сначала товары, затем счета. */
export function buildDraftLines(
  docType: CrmDocType,
  vatMode: VatMode,
  itemRows: readonly ItemRow[],
  accountRows: readonly AccountRow[],
  refs: { items: ReadonlyMap<string, CrmItem>; accounts: ReadonlyMap<string, CrmAccount> },
  lang: Lang,
): DraftLines {
  const out: DraftLines = {
    lines: [],
    posting: [],
    problems: new Map(),
    rowByLine: new Map(),
    lineByRow: new Map(),
  }
  const push = (key: string, line: CrmDocumentLine, posting: Omit<PostingLine, 'lineNo'>, problems: RowProblem[]) => {
    out.lines.push(line)
    out.posting.push({ lineNo: line.lineNo, ...posting })
    out.rowByLine.set(line.lineNo, key)
    out.lineByRow.set(key, line.lineNo)
    if (problems.length > 0) out.problems.set(key, problems)
  }
  // Ввод остатков и режим «без НДС»: ставка строки не применяется, даже если выбрана раньше.
  const noVat = docType === 'opening_balance' || vatMode === 'none'

  for (const r of itemRows) {
    if (isBlankItem(r)) continue
    const problems: RowProblem[] = []
    const item = refs.items.get(r.itemId)
    if (!item) problems.push('item')

    const qty = parseDecimalInput(r.qty, 3, lang)
    if (qty === null ? r.qty.trim() !== '' : qty === '0.000') problems.push('qty')
    const price = parseDecimalInput(r.price, 4, lang)
    if (price === null && r.price.trim() !== '') problems.push('price')

    const vatRateCode: VatRateCode = noVat ? 'novat' : r.vatRateCode
    let totals = rowTotals({ ...r, vatRateCode }, lang) ?? { amount: '0.00', vatAmount: '0.00' }
    if (totals.amount.length > MAX_AMOUNT_LENGTH) {
      problems.push('price')
      totals = { amount: '0.00', vatAmount: '0.00' }
    }

    const line: CrmDocumentLine = {
      lineNo: out.lines.length + 1,
      itemId: item ? item.id : null,
      unitId: item ? item.unitId : null,
      accountId: null,
      side: null,
      counterpartyId: null,
      qty,
      price,
      vatRateCode,
      ...totals,
    }
    push(r.key, line, {
      itemId: line.itemId,
      itemKind: item ? item.kind : null,
      stockAccountCode: item ? item.stockAccountCode : null,
      accountCode: null,
      side: null,
      counterpartyId: null,
      qty,
      price,
      vatRateCode,
      ...totals,
    }, problems)
  }

  if (docType !== 'opening_balance') return out

  for (const r of accountRows) {
    if (isBlankAccount(r)) continue
    const problems: RowProblem[] = []
    const account = refs.accounts.get(r.accountId)
    if (!account) problems.push('account')
    const parsed = parseDecimalInput(r.amount, 2, lang)
    if (parsed === null && r.amount.trim() !== '') problems.push('amount')
    const amount = parsed ?? '0.00'
    // Контрагент хранится только там, где счёт его требует: иначе смена счёта оставит лишнюю аналитику.
    const counterpartyId = account?.subconto.includes('counterparty') && r.counterpartyId ? r.counterpartyId : null

    const line: CrmDocumentLine = {
      lineNo: out.lines.length + 1,
      itemId: null,
      unitId: null,
      accountId: account ? account.id : null,
      side: r.side,
      counterpartyId,
      qty: null,
      price: null,
      amount,
      vatRateCode: 'novat',
      vatAmount: '0.00',
    }
    push(r.key, line, {
      itemId: null,
      itemKind: null,
      stockAccountCode: null,
      accountCode: account ? account.code : null,
      side: r.side,
      counterpartyId,
      qty: null,
      price: null,
      amount,
      vatRateCode: 'novat',
      vatAmount: '0.00',
    }, problems)
  }
  return out
}

/** '37226.0000' → '37226', '1.500' → '1,5': как человек набрал бы сам. */
export function editableNumber(x: string | null, lang: Lang): string {
  if (x === null) return ''
  const trimmed = x.includes('.') ? x.replace(/0+$/, '').replace(/\.$/, '') : x
  return lang === 'en' ? trimmed : trimmed.replace('.', ',')
}

/** Строки документа из базы → строки формы. */
export function rowsFromLines(
  lines: readonly CrmDocumentLine[],
  lang: Lang,
): { itemRows: ItemRow[]; accountRows: AccountRow[] } {
  const itemRows: ItemRow[] = []
  const accountRows: AccountRow[] = []
  for (const l of lines) {
    const key = `line-${l.lineNo}`
    if (l.itemId !== null) {
      itemRows.push({
        key,
        itemId: l.itemId,
        qty: editableNumber(l.qty, lang),
        price: editableNumber(l.price, lang),
        vatRateCode: l.vatRateCode,
      })
    } else {
      accountRows.push({
        key,
        accountId: l.accountId ?? '',
        side: l.side ?? 'dr',
        counterpartyId: l.counterpartyId ?? '',
        amount: editableNumber(l.amount, lang),
      })
    }
  }
  return { itemRows, accountRows }
}

/** Ввод остатков: запасы всегда дебет, у строк счетов своя сторона. */
export function openingTotals(
  lines: readonly Pick<CrmDocumentLine, 'itemId' | 'side' | 'amount'>[],
): { dr: string; cr: string } {
  const isCredit = (l: Pick<CrmDocumentLine, 'itemId' | 'side'>) => l.itemId === null && l.side === 'cr'
  return {
    dr: sumAmounts(lines.filter((l) => !isCredit(l)).map((l) => l.amount)),
    cr: sumAmounts(lines.filter(isCredit).map((l) => l.amount)),
  }
}

/** 'CRM_BAD_LINE: line 2: ...' → 2 */
export function badLineNumber(message: string): number | null {
  const m = /^CRM_BAD_LINE: line (\d+)/.exec(message)
  return m ? Number(m[1]) : null
}
