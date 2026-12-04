// src/lib/crm/posting/hash.ts
// Хеш движений (план, раздел 2.6). Считается одинаково в браузере и на сервере (Web Crypto есть
// в обоих) и пересчитывается из сохранённых строк crm_gl_entries: на этом держится проверка
// «Книги сходятся». Поэтому в хеш входят только значения, которые лежат в базе, и только строки:
// числа и логические значения запрещены, чтобы 1 и '1' не дали два разных «одинаковых» хеша.

import { toAmount, toQty } from '../money'
import type { Movement, RuleId } from '../types'

export function canonicalJson(v: unknown): string {
  if (v === null) return 'null'
  if (typeof v === 'string') return JSON.stringify(v)
  if (Array.isArray(v)) {
    // не map: он пропускает дыры разреженного массива
    const parts: string[] = []
    for (let i = 0; i < v.length; i++) parts.push(canonicalJson(v[i]))
    return `[${parts.join(',')}]`
  }
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`)
      .join(',')}}`
  }
  throw new TypeError(`crm/hash: only strings, null, arrays and objects are allowed, got ${typeof v}`)
}

const uuid = (x: string | null): string | null => (x === null ? null : x.toLowerCase())

export function hashPayload(m: readonly Movement[]): { v: '1'; movements: Record<string, string | null>[] } {
  return {
    v: '1',
    movements: m.map((x) => ({
      amount: toAmount(x.amount),
      cr: x.cr,
      crCounterpartyId: uuid(x.crCounterpartyId),
      crItemId: uuid(x.crItemId),
      crWarehouseId: uuid(x.crWarehouseId),
      dr: x.dr,
      drCounterpartyId: uuid(x.drCounterpartyId),
      drItemId: uuid(x.drItemId),
      drWarehouseId: uuid(x.drWarehouseId),
      lineNo: String(x.lineNo),
      qty: x.qty === null ? null : toQty(x.qty),
      ruleId: x.ruleId,
      sourceLineNo: x.sourceLineNo === null ? null : String(x.sourceLineNo),
    })),
  }
}

export async function movementsHash(m: readonly Movement[]): Promise<string> {
  const bytes = new TextEncoder().encode(canonicalJson(hashPayload(m)))
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

export function shortHash(h: string): string {
  return h.slice(0, 8)
}

/** Строка crm_gl_entries с кодами счетов вместо id. */
export interface StoredGlEntry {
  recorderId: string
  lineNo: number
  ruleId: string
  sourceLineNo: number | null
  drCode: string
  crCode: string
  amount: string
  qty: string | null
  drCounterpartyId: string | null
  drItemId: string | null
  drWarehouseId: string | null
  crCounterpartyId: string | null
  crItemId: string | null
  crWarehouseId: string | null
}

export function movementsFromStored(entries: readonly StoredGlEntry[]): Movement[] {
  return [...entries]
    .sort((a, b) => a.lineNo - b.lineNo)
    .map((e) => ({
      lineNo: e.lineNo,
      ruleId: e.ruleId as RuleId,
      sourceLineNo: e.sourceLineNo,
      dr: e.drCode,
      cr: e.crCode,
      amount: toAmount(e.amount),
      qty: e.qty === null ? null : toQty(e.qty),
      drCounterpartyId: e.drCounterpartyId,
      drItemId: e.drItemId,
      drWarehouseId: e.drWarehouseId,
      crCounterpartyId: e.crCounterpartyId,
      crItemId: e.crItemId,
      crWarehouseId: e.crWarehouseId,
      content: '',
    }))
}
