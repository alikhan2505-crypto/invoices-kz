// Общее для формы и просмотра документа: справочники, текст ошибки и сообщение, которое должно
// пережить перезагрузку документа после действия.

import { CrmRpcError, listCounterparties, listItems, listUnits, listWarehouses } from '@/lib/crm/client/data'
import { badLineNumber } from '@/lib/crm/client/draft'
import type { CrmCounterparty, CrmItem, CrmUnit, CrmWarehouse } from '@/lib/crm/client/types'
import type { Lang } from '@/lib/crm/types'
import { fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT, ledgerError, type LedgerError } from '@/lib/i18n/crmLedger'
import type { Tone } from '../../ui'

export interface DocRefs {
  items: CrmItem[]
  counterparties: CrmCounterparty[]
  warehouses: CrmWarehouse[]
  units: CrmUnit[]
}

export async function loadDocRefs(orgId: string): Promise<DocRefs> {
  const [items, counterparties, warehouses, units] = await Promise.all([
    listItems(orgId),
    listCounterparties(orgId),
    listWarehouses(orgId),
    listUnits(orgId),
  ])
  return { items, counterparties, warehouses, units }
}

export interface Flash {
  tone: Tone
  text: string
  /** вид ошибки, если это ошибка */
  error?: LedgerError
  /** предложить «Обновить документ»: показанное могло устареть */
  reload?: boolean
}

const RELOAD: ReadonlySet<LedgerError> = new Set(['stale', 'deleted', 'immutable', 'network', 'internal', 'invalid_movements'])

/** Ответ сервера с кодом ошибки → сообщение рядом с кнопками. */
export function errorFlash(code: string | null, lang: Lang, message = ''): Flash {
  const key = ledgerError(code)
  const text = fill(CRM_LEDGER_TEXT[lang].error[key], { n: badLineNumber(message) ?? '?' })
  return { tone: 'bad', text, error: key, reload: RELOAD.has(key) }
}

/** Исключение из запроса: ошибка RPC со своим кодом, иначе нет связи. */
export function exceptionFlash(e: unknown, lang: Lang): Flash {
  return e instanceof CrmRpcError && e.code !== null
    ? errorFlash(e.code, lang, e.message)
    : errorFlash('network', lang)
}

// Новый документ после записи открывается по своему адресу, и сообщение о результате нужно
// показать уже там. Живёт в памяти вкладки: в адресе его мог бы подделать кто угодно.
let pending: { docId: string; flash: Flash } | null = null

export function setPendingFlash(docId: string, flash: Flash) {
  pending = { docId, flash }
}

export function peekPendingFlash(docId: string): Flash | null {
  return pending?.docId === docId ? pending.flash : null
}

export function clearPendingFlash() {
  pending = null
}
