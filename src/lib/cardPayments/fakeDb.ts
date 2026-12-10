/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-this-alias -- тестовая имитация supabase-js, не боевой код */
// Мини-имитация supabase-js для тестов карточной оплаты: таблицы в памяти и
// цепочки .from().select/insert/update().eq().in().lt().gte().limit().single().
// Только то, что реально используют settle.ts / renew.ts. Не для боевого кода.

type Row = Record<string, any>
type Filter = (r: Row) => boolean

let counter = 0
export function fakeUuid(): string {
  counter++
  return `00000000-0000-4000-8000-${String(counter).padStart(12, '0')}`
}

export class FakeDb {
  tables: Record<string, Row[]> = {}
  /** Принудительная ошибка для следующего запроса к таблице (проверка путей сбоя). */
  failNext: Record<string, { code?: string; message: string } | undefined> = {}

  table(name: string): Row[] {
    return (this.tables[name] ??= [])
  }

  from(name: string) {
    const db = this
    let op: 'select' | 'insert' | 'update' | 'delete' = 'select'
    let payload: Row | Row[] | null = null
    const filters: Filter[] = []
    let limitN: number | null = null
    let wantRows = false

    const run = (): { data: any; error: any } => {
      const fail = db.failNext[name]
      if (fail) { db.failNext[name] = undefined; return { data: null, error: fail } }
      const rows = db.table(name)
      if (op === 'insert') {
        const list = (Array.isArray(payload) ? payload : [payload]) as Row[]
        const made: Row[] = []
        for (const p of list) {
          // Умолчания колонок, как в миграции card_payments.sql.
          const defaults: Row = name === 'card_subscriptions' ? { status: 'active', fail_count: 0 } : name === 'card_payments' ? { status: 'pending' } : {}
          const row: Row = { id: fakeUuid(), created_at: new Date().toISOString(), ...defaults, ...p }
          // уникальность provider_payment_id, как в базе
          if (name === 'card_payments' && row.provider_payment_id && rows.some(r => r.provider_payment_id === row.provider_payment_id)) {
            return { data: null, error: { code: '23505', message: 'duplicate key' } }
          }
          rows.push(row)
          made.push(row)
        }
        return { data: wantRows ? made : null, error: null }
      }
      const matched = rows.filter(r => filters.every(f => f(r)))
      const limited = limitN != null ? matched.slice(0, limitN) : matched
      if (op === 'update') {
        for (const r of limited) Object.assign(r, payload)
        return { data: wantRows ? limited : null, error: null }
      }
      if (op === 'delete') {
        db.tables[name] = rows.filter(r => !matched.includes(r))
        return { data: null, error: null }
      }
      return { data: limited, error: null }
    }

    const q: any = {
      select: () => { wantRows = true; return q },
      insert: (p: Row | Row[]) => { op = 'insert'; payload = p; return q },
      update: (p: Row) => { op = 'update'; payload = p; return q },
      delete: () => { op = 'delete'; return q },
      eq: (c: string, v: unknown) => { filters.push(r => r[c] === v); return q },
      in: (c: string, vs: unknown[]) => { filters.push(r => vs.includes(r[c])); return q },
      lt: (c: string, v: any) => { filters.push(r => r[c] < v); return q },
      gte: (c: string, v: any) => { filters.push(r => r[c] >= v); return q },
      is: (c: string, v: unknown) => { filters.push(r => (r[c] ?? null) === v); return q },
      limit: (n: number) => { limitN = n; return q },
      single: async () => {
        const { data, error } = run()
        if (error) return { data: null, error }
        return Array.isArray(data) && data.length ? { data: data[0], error: null } : { data: null, error: { message: 'no rows' } }
      },
      maybeSingle: async () => {
        const { data, error } = run()
        if (error) return { data: null, error }
        return { data: Array.isArray(data) && data.length ? data[0] : null, error: null }
      },
      then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) => {
        try { resolve(run()) } catch (e) { reject?.(e) }
      },
    }
    return q
  }

  client() {
    return {
      from: (t: string) => this.from(t),
      rpc: async () => ({ data: null, error: null }),
      auth: { admin: { getUserById: async () => ({ data: { user: { email: 'u@example.com' } }, error: null }) } },
    }
  }
}
