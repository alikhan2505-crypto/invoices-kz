// src/lib/crm/paging.ts
// Supabase молча обрезает любую выборку до max-rows (1000). Для учёта это опасно вдвойне:
// обрезанный документ провёлся бы не целиком, а обрезанные движения дали бы ложное «Книги не
// сходятся». Поэтому всё, что может вырасти, читается пачками с устойчивой сортировкой.

export const PAGE_SIZE = 1000

export interface PageResult<T> {
  data: T[] | null
  error: { message: string; code?: string } | null
}

/** page(from, to) обязан сортировать по уникальному ключу, иначе строки на стыке пачек потеряются. */
export async function fetchAllPages<T>(
  page: (from: number, to: number) => PromiseLike<PageResult<T>>,
  pageSize: number = PAGE_SIZE,
): Promise<T[]> {
  const out: T[] = []
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await page(from, from + pageSize - 1)
    if (error) throw new Error(error.message)
    const rows = data ?? []
    out.push(...rows)
    if (rows.length < pageSize) return out
  }
}

/** Для .in('id', [...]): длинный список не помещается в адрес запроса. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}
