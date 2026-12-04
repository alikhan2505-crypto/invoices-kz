// src/lib/crm/client/formStash.ts
// Незаписанные изменения формы документа. Переход внутри кабинета (например, завести поставщика,
// которого не оказалось в списке) форму размонтирует, и без этого введённое пропало бы молча.
// Хранится в sessionStorage этой вкладки, отдельно для пользователя, организации и документа.

import type { CrmDocType } from '../types'
import type { AccountRow, FormValues, ItemRow } from './draft'

export interface StashedForm extends FormValues {
  /**
   * id, с которым создаётся новый документ. Его тоже храним: если ответ на первую запись потерялся,
   * возвращение к форме не должно создать второй документ.
   */
  formId: string
  /** версия документа, к которой относятся изменения; null у нового документа */
  version: number | null
}

export function stashKey(userId: string, orgId: string, docId: string | null, docType: CrmDocType): string {
  return ['crm_form', userId, orgId, docId ?? `new:${docType}`].join('|')
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const hasStrings = (v: unknown, keys: readonly string[]): boolean =>
  isObject(v) && keys.every((k) => typeof v[k] === 'string')

const isItemRow = (v: unknown): v is ItemRow =>
  hasStrings(v, ['key', 'itemId', 'qty', 'price', 'vatRateCode']) &&
  ['vat16', 'vat0', 'novat'].includes((v as ItemRow).vatRateCode)
const isAccountRow = (v: unknown): v is AccountRow =>
  hasStrings(v, ['key', 'accountId', 'side', 'counterpartyId', 'amount']) &&
  ['dr', 'cr'].includes((v as AccountRow).side)

/** Всё, что не похоже на сохранённую форму (старый формат, повреждённые данные), становится null. */
export function parseStash(raw: string | null): StashedForm | null {
  if (raw === null) return null
  let v: unknown
  try {
    v = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isObject(v) || typeof v.formId !== 'string') return null
  if (v.version !== null && !Number.isInteger(v.version)) return null
  const header = v.header
  if (!hasStrings(header, ['docDate', 'counterpartyId', 'warehouseId', 'vatMode', 'comment'])) return null
  if (!['excl', 'none'].includes((header as Record<string, string>).vatMode)) return null
  if (!Array.isArray(v.itemRows) || !v.itemRows.every(isItemRow)) return null
  if (!Array.isArray(v.accountRows) || !v.accountRows.every(isAccountRow)) return null
  return v as unknown as StashedForm
}

// Хранилище бывает недоступно (приватный режим, переполнение). Форма тогда работает как обычно,
// а о закрытии вкладки предупредит beforeunload.

export function readStash(key: string): StashedForm | null {
  try {
    return parseStash(sessionStorage.getItem(key))
  } catch {
    return null
  }
}

export function writeStash(key: string, form: StashedForm): void {
  try {
    sessionStorage.setItem(key, JSON.stringify(form))
  } catch {
    // см. выше
  }
}

export function clearStash(key: string): void {
  try {
    sessionStorage.removeItem(key)
  } catch {
    // см. выше
  }
}
