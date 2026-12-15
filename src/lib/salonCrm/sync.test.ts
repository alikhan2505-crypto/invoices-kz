import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isPending, listVisits, syncVisits, NO_PHONE_CLIENT } from './sync'

// Подставная база: таблицы в памяти и цепочка supabase-js ровно в том объёме, что нужен sync.ts.
type Row = Record<string, any>
class FakeDb {
  tables: Record<string, Row[]> = {}
  rpcCalls: { fn: string; args: any }[] = []
  rpcError: { message: string } | null = null
  seq = 0
  constructor(seed: Record<string, Row[]>) { this.tables = JSON.parse(JSON.stringify(seed)) }

  client(): SupabaseClient {
    const db = this
    return {
      from(table: string) {
        const filters: ((r: Row) => boolean)[] = []
        let mode: 'select' | 'insert' | 'update' = 'select'
        let payload: Row = {}
        let limitN = Infinity
        const b: any = {
          select: () => b,
          eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return b },
          in: (k: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[k])); return b },
          not: (k: string) => { filters.push((r) => r[k] !== null && r[k] !== undefined); return b },
          order: () => b,
          limit: (n: number) => { limitN = n; return b },
          insert: (p: Row) => { mode = 'insert'; payload = p; return b },
          update: (p: Row) => { mode = 'update'; payload = p; return b },
          single: async () => run(true),
          then: (res: any, rej: any) => Promise.resolve(run(false)).then(res, rej),
        }
        const run = (single: boolean) => {
          const rows = (db.tables[table] ??= [])
          if (mode === 'insert') {
            const row: Row = { id: `${table}-${++db.seq}`, marked_deleted: false, ...payload }
            if (table === 'crm_counterparties' && row.phone && rows.some((r) => r.org_id === row.org_id && r.phone === row.phone)) {
              return { data: null, error: { message: 'duplicate', code: '23505' } }
            }
            rows.push(row)
            return { data: single ? row : [row], error: null }
          }
          const hit = rows.filter((r) => filters.every((f) => f(r)))
          if (mode === 'update') { hit.forEach((r) => Object.assign(r, payload)); return { data: hit, error: null } }
          const out = hit.slice(0, limitN)
          return { data: single ? out[0] ?? null : out, error: null }
        }
        return b
      },
      rpc(fn: string, args: any) {
        db.rpcCalls.push({ fn, args })
        if (db.rpcError) return Promise.resolve({ data: null, error: db.rpcError })
        return Promise.resolve({ data: { result: 'saved', id: args.p_doc_id, version: 1 }, error: null })
      },
    } as unknown as SupabaseClient
  }
}

const ORG = 'org1'
const base = (over: Row = {}): Row => ({
  id: 'v1', site_id: 'site1', master_name: null, service_name: 'Маникюр', client_name: 'Айгуль', client_phone: '+7 701 123 45 67',
  starts_at: '2026-12-15T10:00:00.000Z', amount: '5000.00', source: 'ai_draft', conversation_id: 'c1', crm_document_id: null, status: 'completed', ...over,
})
const seed = (bookings: Row[], extra: Record<string, Row[]> = {}) => new FakeDb({
  salon_sites: [{ id: 'site1', crm_org_id: ORG, salon: { name: 'Жемчужина', services: [{ name: 'Маникюр', price: '5 000 ₸' }] } }],
  salon_bookings: bookings,
  crm_documents: [],
  crm_counterparties: [],
  crm_items: [],
  crm_organizations: [{ id: ORG, vat_payer: false }],
  ...extra,
})

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })

describe('listVisits', () => {
  it('splits visits into waiting and already documented', async () => {
    const db = seed([base(), base({ id: 'v2', crm_document_id: 'd2' })], { crm_documents: [{ id: 'd2', org_id: ORG, number: '7', status: 'draft' }] })
    const { salons, visits } = await listVisits(db.client(), ORG)
    expect(salons).toEqual([{ id: 'site1', name: 'Жемчужина' }])
    expect(visits.filter(isPending).map((v) => v.id)).toEqual(['v1'])
    expect(visits.find((v) => v.id === 'v2')?.document).toEqual({ id: 'd2', number: '7', status: 'draft' })
  })

  it('a document marked deleted puts the visit back in the queue', async () => {
    const db = seed([base({ crm_document_id: 'd1' })], { crm_documents: [{ id: 'd1', org_id: ORG, number: '1', status: 'marked_deleted' }] })
    const { visits } = await listVisits(db.client(), ORG)
    expect(isPending(visits[0])).toBe(true)
  })

  it('a salon not linked to the organization gives nothing', async () => {
    const db = seed([base()])
    db.tables.salon_sites[0].crm_org_id = 'other'
    expect(await listVisits(db.client(), ORG)).toEqual({ salons: [], visits: [] })
  })
})

describe('syncVisits', () => {
  it('creates the client by phone and the service by name, saves a draft whose id is the visit id, and links it', async () => {
    const db = seed([base()])
    const [r] = await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1'])
    expect(r).toEqual({ visitId: 'v1', ok: true, documentId: 'v1' })
    expect(db.tables.crm_counterparties).toHaveLength(1)
    expect(db.tables.crm_counterparties[0]).toMatchObject({ kind: 'person', name: 'Айгуль', phone: '77011234567', org_id: ORG })
    expect(db.tables.crm_items[0]).toMatchObject({ kind: 'service', name: 'Маникюр', sale_price: 5000, vat_rate_code: 'novat' })
    const call = db.rpcCalls[0]
    expect(call.fn).toBe('crm_save_draft')
    expect(call.args.p_doc_id).toBe('v1')
    expect(call.args.p_expected_version).toBeNull()
    expect(call.args.p_header).toMatchObject({ org_id: ORG, doc_type: 'sale', warehouse_id: null, vat_mode: 'none' })
    expect(call.args.p_lines[0]).toMatchObject({ amount: '5000.00', tab: 'services' })
    expect(db.tables.salon_bookings[0].crm_document_id).toBe('v1')
  })

  it('two visits of one client and one service reuse the same counterparty and item', async () => {
    const db = seed([base(), base({ id: 'v2', client_phone: '87011234567' })])
    const out = await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1', 'v2'])
    expect(out.every((r) => r.ok)).toBe(true)
    expect(db.tables.crm_counterparties).toHaveLength(1)
    expect(db.tables.crm_items).toHaveLength(1)
  })

  it('an existing service item in the books is reused, case and spacing ignored', async () => {
    const db = seed([base()], { crm_items: [{ id: 'it1', org_id: ORG, kind: 'service', name: ' маникюр ', marked_deleted: false }] })
    await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1'])
    expect(db.tables.crm_items).toHaveLength(1)
    expect(db.rpcCalls[0].args.p_lines[0].item_id).toBe('it1')
  })

  it('a visit without a phone goes to the shared no-phone client', async () => {
    const db = seed([base({ client_phone: null }), base({ id: 'v2', client_phone: null, client_name: 'Дана' })])
    await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1', 'v2'])
    expect(db.tables.crm_counterparties).toHaveLength(1)
    expect(db.tables.crm_counterparties[0]).toMatchObject({ name: NO_PHONE_CLIENT, phone: null })
  })

  it('a visit that already has a document is skipped, and an unknown id is not found', async () => {
    const db = seed([base({ crm_document_id: 'd1' })], { crm_documents: [{ id: 'd1', org_id: ORG, number: '1', status: 'posted' }] })
    const out = await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1', 'zzz'])
    expect(out).toEqual([
      { visitId: 'v1', ok: false, error: 'already' },
      { visitId: 'zzz', ok: false, error: 'not_found' },
    ])
    expect(db.rpcCalls).toHaveLength(0)
  })

  it('after a deleted document the visit gets a NEW document id', async () => {
    const db = seed([base({ crm_document_id: 'v1' })], { crm_documents: [{ id: 'v1', org_id: ORG, number: '1', status: 'marked_deleted' }] })
    const [r] = await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1'])
    expect(r.ok && r.documentId).not.toBe('v1')
    expect(db.tables.salon_bookings[0].crm_document_id).toBe((r as any).documentId)
  })

  it('a closed period fails that visit only and links nothing', async () => {
    const db = seed([base(), base({ id: 'v2' })])
    db.rpcError = { message: 'CRM_PERIOD_LOCKED: period is closed' }
    const out = await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1'])
    expect(out).toEqual([{ visitId: 'v1', ok: false, error: 'period_locked' }])
    expect(db.tables.salon_bookings.every((b) => b.crm_document_id === null)).toBe(true)
  })

  it('an unknown database error becomes a generic one without leaking its text', async () => {
    const db = seed([base()])
    db.rpcError = { message: 'relation "x" does not exist' }
    const out = await syncVisits({ admin: db.client(), crm: db.client() }, ORG, ['v1'])
    expect(out).toEqual([{ visitId: 'v1', ok: false, error: 'internal' }])
  })
})
