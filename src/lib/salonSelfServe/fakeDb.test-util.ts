// Маленькая база в памяти для тестов самостоятельного салона: ровно те цепочки supabase-js,
// которыми пользуются src/lib/salonSelfServe/* и маршруты /api/salon, /api/planner/*.
type Row = Record<string, unknown>
type Res = { data: unknown; error: { message: string; code?: string } | null; count?: number }

export class FakeDb {
  tables: Record<string, Row[]> = {}
  seq = 0
  unique: Record<string, string[]> = { salon_sites: ['slug'] }
  from(table: string) {
    return new FakeQuery(this, table)
  }
}

class FakeQuery {
  private filters: ((r: Row) => boolean)[] = []
  private op: 'select' | 'insert' | 'update' | 'delete' = 'select'
  private payload: Row | null = null
  private countMode = false
  private head = false
  private orderBy: { col: string; asc: boolean }[] = []
  private lim = Infinity
  private cols: string[] | null = null

  constructor(private db: FakeDb, private table: string) {}

  select(cols?: string, opts?: { count?: string; head?: boolean }) {
    // Как PostgREST: в ответе только перечисленные колонки ('*' или пусто — все).
    this.cols = cols && cols.trim() !== '*' ? cols.split(',').map((c) => c.trim()).filter(Boolean) : null
    if (this.op === 'select') {
      this.countMode = !!opts?.count
      this.head = !!opts?.head
    }
    return this
  }

  private project(r: Row): Row {
    if (!this.cols) return { ...r }
    const out: Row = {}
    for (const c of this.cols) if (c in r) out[c] = r[c]
    return out
  }
  insert(row: Row) { this.op = 'insert'; this.payload = row; return this }
  update(patch: Row) { this.op = 'update'; this.payload = patch; return this }
  delete() { this.op = 'delete'; return this }
  eq(col: string, val: unknown) { this.filters.push((r) => r[col] === val); return this }
  neq(col: string, val: unknown) { this.filters.push((r) => r[col] !== val); return this }
  is(col: string, val: unknown) { this.filters.push((r) => (r[col] ?? null) === val); return this }
  in(col: string, vals: unknown[]) { this.filters.push((r) => vals.includes(r[col])); return this }
  gte(col: string, val: string) { this.filters.push((r) => String(r[col]) >= val); return this }
  lt(col: string, val: string) { this.filters.push((r) => String(r[col]) < val); return this }
  order(col: string, o?: { ascending?: boolean }) { this.orderBy.push({ col, asc: o?.ascending !== false }); return this }
  limit(n: number) { this.lim = n; return this }

  async single(): Promise<Res> {
    const r = await this.run()
    if (r.error) return r
    const arr = r.data as Row[]
    return arr.length === 1 ? { data: arr[0], error: null } : { data: null, error: { message: 'not a single row', code: 'PGRST116' } }
  }
  async maybeSingle(): Promise<Res> {
    const r = await this.run()
    if (r.error) return r
    return { data: (r.data as Row[])[0] ?? null, error: null }
  }
  then<T1 = Res, T2 = never>(res?: ((v: Res) => T1 | PromiseLike<T1>) | null, rej?: ((e: unknown) => T2 | PromiseLike<T2>) | null) {
    return this.run().then(res, rej)
  }

  private async run(): Promise<Res> {
    await Promise.resolve() // как настоящий запрос: отдаёт управление, чтобы параллельные цепочки чередовались
    const all = (this.db.tables[this.table] ??= [])
    if (this.op === 'insert') {
      const payload = this.payload ?? {}
      for (const col of this.db.unique[this.table] ?? []) {
        if (all.some((r) => r[col] === payload[col])) return { data: null, error: { message: 'duplicate key', code: '23505' } }
      }
      this.db.seq += 1
      const row: Row = { id: `id-${this.db.seq}`, created_at: String(this.db.seq).padStart(6, '0'), ...payload }
      all.push(row)
      return { data: [this.project(row)], error: null }
    }
    const hit = all.filter((r) => this.filters.every((f) => f(r)))
    if (this.op === 'update') {
      hit.forEach((r) => Object.assign(r, this.payload))
      return { data: hit.map((r) => this.project(r)), error: null }
    }
    if (this.op === 'delete') {
      this.db.tables[this.table] = all.filter((r) => !hit.includes(r))
      return { data: hit, error: null }
    }
    let out = [...hit]
    for (const o of [...this.orderBy].reverse()) {
      out.sort((a, b) => {
        const x = String(a[o.col]); const y = String(b[o.col])
        return (x < y ? -1 : x > y ? 1 : 0) * (o.asc ? 1 : -1)
      })
    }
    out = out.slice(0, this.lim).map((r) => this.project(r))
    if (this.countMode) return { data: this.head ? null : out, error: null, count: hit.length }
    return { data: out, error: null }
  }
}
