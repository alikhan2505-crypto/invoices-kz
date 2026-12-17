import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Привязка салона к организации CRM: владелец салона обязан быть в организации owner/accountant
// (иначе он не ведёт этот учёт), а салон, визиты которого уже стали документами одной организации,
// нельзя перевести в другую или отвязать (визиты выглядели бы «ждущими» и дали бы дубли).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test-key'
})

type Row = Record<string, any>
const h = vi.hoisted(() => {
  const state = {
    admin: true,
    tables: {} as Record<string, Row[]>,
    updates: [] as Row[],
  }
  // Таблицы в памяти и цепочка supabase-js в том объёме, что нужен маршруту. Вложение
  // crm_documents!inner(org_id) разворачивается в колонку 'crm_documents.org_id' (inner join).
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let columns = ''
    let patch: Row | null = null
    let limitN = Infinity
    const run = () => {
      let rows = state.tables[table] ?? []
      if (columns.includes('crm_documents!inner')) {
        rows = rows
          .map((r) => ({ ...r, doc: (state.tables.crm_documents ?? []).find((d) => d.id === r.crm_document_id) }))
          .filter((r) => r.doc)
          .map((r) => ({ ...r, 'crm_documents.org_id': r.doc?.org_id }))
      }
      const hit = rows.filter((r) => filters.every((f) => f(r)))
      if (patch) {
        state.updates.push(patch)
        hit.forEach((r) => Object.assign(r, patch))
      }
      return hit.slice(0, limitN)
    }
    const b: any = {
      select: (c: string) => { if (!patch) columns = c; return b },
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return b },
      neq: (k: string, v: unknown) => { filters.push((r) => r[k] !== v); return b },
      not: (k: string) => { filters.push((r) => r[k] !== null && r[k] !== undefined); return b },
      update: (p: Row) => { patch = p; return b },
      limit: (n: number) => { limitN = n; return b },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then: (res: any, rej: any) => Promise.resolve({ data: run(), error: null }).then(res, rej),
    }
    return b
  }
  return { state, from }
})

vi.mock('@/lib/salonSites/adminAuth', () => ({
  requireAdmin: async () => (h.state.admin ? { userId: 'admin1' } : { error: 'admin_only', status: 403 }),
  serviceSupabase: { from: h.from },
}))

import { PATCH } from './route'

const SITE = '33333333-3333-4333-8333-333333333333'
const ORG_A = '11111111-1111-4111-8111-111111111111'
const ORG_B = '22222222-2222-4222-8222-222222222222'
const OWNER = '44444444-4444-4444-8444-444444444444'

const patch = (orgId: unknown, site = SITE) =>
  PATCH(new NextRequest(`http://localhost/api/salon-sites/${site}/crm-org`, {
    method: 'PATCH', headers: { 'content-type': 'application/json', authorization: 'Bearer t' }, body: JSON.stringify({ orgId }),
  }), { params: Promise.resolve({ id: site }) })

beforeEach(() => {
  h.state.admin = true
  h.state.updates = []
  h.state.tables = {
    salon_sites: [{ id: SITE, owner_profile_id: OWNER, crm_org_id: null }],
    crm_organizations: [{ id: ORG_A }, { id: ORG_B }],
    crm_org_members: [
      { org_id: ORG_A, user_id: OWNER, roles: ['owner'], status: 'active' },
      { org_id: ORG_B, user_id: OWNER, roles: ['accountant'], status: 'active' },
    ],
    salon_bookings: [],
    crm_documents: [],
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

const withDocumentIn = (org: string) => {
  h.state.tables.crm_documents.push({ id: 'doc1', org_id: org })
  h.state.tables.salon_bookings.push({ id: 'b1', site_id: SITE, crm_document_id: 'doc1' }, { id: 'b2', site_id: SITE, crm_document_id: null })
}

describe('PATCH /api/salon-sites/[id]/crm-org', () => {
  it('not an admin: refused, nothing written', async () => {
    h.state.admin = false
    expect((await patch(ORG_A)).status).toBe(403)
    expect(h.state.updates).toHaveLength(0)
  })

  it('binds a salon whose owner keeps the books of that organization', async () => {
    const res = await patch(ORG_A)
    expect(res.status).toBe(200)
    expect((await res.json()).site).toMatchObject({ id: SITE, crm_org_id: ORG_A })
  })

  it('an accountant owner is enough', async () => {
    expect((await patch(ORG_B)).status).toBe(200)
  })

  it.each([
    ['not a member', () => { h.state.tables.crm_org_members = [] }],
    ['a member without ledger rights', () => { h.state.tables.crm_org_members[0].roles = ['sales'] }],
    ['a disabled member', () => { h.state.tables.crm_org_members[0].status = 'disabled' }],
    ['a salon without an owner', () => { h.state.tables.salon_sites[0].owner_profile_id = null }],
  ])('owner is %s: 400 owner_not_member, nothing written', async (_n, arrange) => {
    arrange()
    const res = await patch(ORG_A)
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('owner_not_member')
    expect(h.state.updates).toHaveLength(0)
  })

  it('an unknown organization is a bad org', async () => {
    const res = await patch('55555555-5555-4555-8555-555555555555')
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('bad_org')
  })

  it('an unknown salon is not found', async () => {
    expect((await patch(ORG_A, '66666666-6666-4666-8666-666666666666')).status).toBe(404)
  })

  it('moving a salon whose visits are already documents of another organization is refused with 409', async () => {
    h.state.tables.salon_sites[0].crm_org_id = ORG_A
    withDocumentIn(ORG_A)
    const res = await patch(ORG_B)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('has_documents')
    expect(h.state.tables.salon_sites[0].crm_org_id).toBe(ORG_A)
  })

  it('unlinking such a salon is refused too', async () => {
    h.state.tables.salon_sites[0].crm_org_id = ORG_A
    withDocumentIn(ORG_A)
    const res = await patch(null)
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('has_documents')
  })

  it('re-saving the same organization with its own documents is fine', async () => {
    h.state.tables.salon_sites[0].crm_org_id = ORG_A
    withDocumentIn(ORG_A)
    expect((await patch(ORG_A)).status).toBe(200)
  })

  it('unlinking a salon without documents works', async () => {
    h.state.tables.salon_sites[0].crm_org_id = ORG_A
    const res = await patch(null)
    expect(res.status).toBe(200)
    expect(h.state.tables.salon_sites[0].crm_org_id).toBeNull()
  })

  it('a malformed org id is refused before any lookup', async () => {
    expect((await patch('nope')).status).toBe(400)
    expect(h.state.updates).toHaveLength(0)
  })
})
