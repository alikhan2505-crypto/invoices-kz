// src/lib/crm/booksCheck.ts
// «Книги сходятся» (план, раздел 2.6): семь проверок считает база (crm_books_check), восьмую
// (хеш каждого проведённого документа совпадает с его сохранёнными движениями) этот модуль.

import { movementsFromStored, movementsHash, type StoredGlEntry } from './posting/hash'

export type BooksCheckId =
  | 'posted_have_entries'
  | 'entries_belong_to_posted'
  | 'entry_period_matches_doc'
  | 'no_negative_stock'
  | 'subconto_filled'
  | 'technical_0000_zero'
  | 'posted_have_hash'
  | 'hash_matches'

export const SQL_CHECK_IDS = [
  'posted_have_entries',
  'entries_belong_to_posted',
  'entry_period_matches_doc',
  'no_negative_stock',
  'subconto_filled',
  'technical_0000_zero',
  'posted_have_hash',
] as const satisfies readonly BooksCheckId[]

export interface BooksCheckResult {
  id: BooksCheckId
  ok: boolean
  problemCount: number
  sample: string[]
}

const SAMPLE_LIMIT = 5

/**
 * Строки crm_books_check. Незнакомые id отбрасываются, а пропавшая проверка считается
 * непройденной: «проверка не выполнилась» не должна выглядеть как «всё сходится».
 */
export function fromSqlRows(
  rows: readonly { check_id: string; ok: boolean; problem_count: number; sample: unknown }[],
): BooksCheckResult[] {
  return SQL_CHECK_IDS.map((id) => {
    const r = rows.find((x) => x.check_id === id)
    if (!r) return { id, ok: false, problemCount: 0, sample: [] }
    return {
      id,
      ok: r.ok === true,
      problemCount: Number(r.problem_count) || 0,
      sample: Array.isArray(r.sample) ? r.sample.filter((s): s is string => typeof s === 'string') : [],
    }
  })
}

export async function verifyStoredHashes(
  docs: readonly { id: string; movementsHash: string | null }[],
  entries: readonly StoredGlEntry[],
): Promise<BooksCheckResult> {
  const byDoc = new Map<string, StoredGlEntry[]>()
  for (const e of entries) {
    const list = byDoc.get(e.recorderId)
    if (list) list.push(e)
    else byDoc.set(e.recorderId, [e])
  }
  const bad: string[] = []
  for (const d of docs) {
    const actual = await movementsHash(movementsFromStored(byDoc.get(d.id) ?? []))
    if (d.movementsHash !== actual) bad.push(d.id)
  }
  return {
    id: 'hash_matches',
    ok: bad.length === 0,
    problemCount: bad.length,
    sample: bad.slice(0, SAMPLE_LIMIT),
  }
}

export function booksVerdict(results: readonly BooksCheckResult[]): { ok: boolean; failed: BooksCheckId[] } {
  const failed = results.filter((r) => !r.ok).map((r) => r.id)
  return { ok: results.length > 0 && failed.length === 0, failed }
}
