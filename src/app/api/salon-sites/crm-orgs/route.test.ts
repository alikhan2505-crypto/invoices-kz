import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Список организаций для привязки салона. С ?site=<id> только те, где владелец салона активный
// owner/accountant: в остальные привязать всё равно нельзя (PATCH ответит owner_not_member).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test-key'
})

type Row = Record<string, any>
const h = vi.hoisted(() => {
  const state = { admin: true, tables: {} as Record<string, Row[]> }
  const from = (table: string) => {
    const filters: ((r: Row) => boolean)[] = []
    let orderKey: string | null = null
    const run = () => {
      const hit = (state.tables[table] ?? []).filter((r) => filters.every((f) => f(r)))
      return orderKey ? [...hit].sort((a, b) => String(a[orderKey!]).localeCompare(String(b[orderKey!]))) : hit
    }
    const b: any = {
      select: () => b,
      eq: (k: string, v: unknown) => { filters.push((r) => r[k] === v); return b },
      in: (k: string, vs: unknown[]) => { filters.push((r) => vs.includes(r[k])); return b },
      order: (k: string) => { orderKey = k; return b },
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

import { GET } from './route'

const SITE = '33333333-3333-4333-8333-333333333333'
const OWNER = '44444444-4444-4444-8444-444444444444'
const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '77777777-7777-4777-8777-777777777777'

const get = (query = '') => GET(new NextRequest(`http://localhost/api/salon-sites/crm-orgs${query}`, { headers: { authorization: 'Bearer t' } }))

beforeEach(() => {
  h.state.admin = true
  h.state.tables = {
    crm_organizations: [
      { id: A, name: 'Альфа', vat_payer: false },
      { id: B, name: 'Бета', vat_payer: true },
      { id: C, name: 'Гамма', vat_payer: false },
    ],
    salon_sites: [{ id: SITE, owner_profile_id: OWNER }],
    crm_org_members: [
      { org_id: A, user_id: OWNER, roles: ['owner'], status: 'active' },
      { org_id: B, user_id: OWNER, roles: ['sales'], status: 'active' },
      { org_id: C, user_id: OWNER, roles: ['accountant'], status: 'disabled' },
    ],
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/salon-sites/crm-orgs', () => {
  it('not an admin: refused', async () => {
    h.state.admin = false
    expect((await get()).status).toBe(403)
  })

  it('without ?site every organization is listed, as before', async () => {
    const body = await (await get()).json()
    expect(body.orgs).toEqual([
      { id: A, name: 'Альфа', vatPayer: false },
      { id: B, name: 'Бета', vatPayer: true },
      { id: C, name: 'Гамма', vatPayer: false },
    ])
  })

  it("with ?site only organizations where the salon's owner is an active owner or accountant", async () => {
    const body = await (await get(`?site=${SITE}`)).json()
    expect(body.orgs).toEqual([{ id: A, name: 'Альфа', vatPayer: false }])
  })

  it('a salon without an owner gets an empty list', async () => {
    h.state.tables.salon_sites[0].owner_profile_id = null
    expect((await (await get(`?site=${SITE}`)).json()).orgs).toEqual([])
  })

  it('an owner with no ledger membership gets an empty list', async () => {
    h.state.tables.crm_org_members = []
    expect((await (await get(`?site=${SITE}`)).json()).orgs).toEqual([])
  })

  it('an unknown or malformed salon is not found', async () => {
    expect((await get('?site=66666666-6666-4666-8666-666666666666')).status).toBe(404)
    expect((await get('?site=nope')).status).toBe(404)
  })
})
