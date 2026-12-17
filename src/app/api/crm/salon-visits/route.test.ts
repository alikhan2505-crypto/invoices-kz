import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest, NextResponse } from 'next/server'

// «Из салона»: только админ и только участник организации с правом на проводки; организация плательщик
// НДС получает 409, а тело запроса проверяется до любой работы с базой.
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost'
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon'
})
const h = vi.hoisted(() => ({
  auth: null as unknown,
  role: ['owner'] as string[] | null,
  vat: false as boolean | null,
  sync: vi.fn(),
  list: vi.fn(),
}))

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({}) }))
vi.mock('@/lib/crm/server/auth', () => ({
  UUID_RE: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
  requireCrmUser: async () => h.auth,
  requireOrgRole: async () => h.role,
}))
vi.mock('@/lib/salonCrm/sync', () => ({
  listVisits: h.list,
  orgIsVatPayer: async () => h.vat,
  syncVisits: h.sync,
}))

import { GET, POST } from './route'

const ORG = '11111111-1111-4111-8111-111111111111'
const V1 = '22222222-2222-4222-8222-222222222222'
const get = (org = ORG) => GET(new NextRequest(`http://localhost/api/crm/salon-visits?org=${org}`))
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/crm/salon-visits', {
    method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer tok' }, body: JSON.stringify(body),
  }))

beforeEach(() => {
  h.auth = { user: { id: 'u1' }, admin: {} }
  h.role = ['owner']
  h.vat = false
  h.sync.mockReset()
  h.sync.mockResolvedValue([{ visitId: V1, ok: true, documentId: V1 }])
  h.list.mockReset()
  h.list.mockResolvedValue({
    salons: [{ id: 's', name: 'S' }],
    pending: [{ id: V1, documentId: null, document: null }],
    done: [{ id: 'x', documentId: 'd', document: { id: 'd' } }],
    truncated: false,
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('/api/crm/salon-visits', () => {
  it('not a CRM admin: the auth answer is returned as is', async () => {
    h.auth = NextResponse.json({ error: 'forbidden' }, { status: 403 })
    expect((await get()).status).toBe(403)
    expect((await post({ org: ORG, visitIds: [V1] })).status).toBe(403)
    expect(h.sync).not.toHaveBeenCalled()
  })

  it('an admin who is not a ledger member of the organization gets 403', async () => {
    h.role = null
    expect((await get()).status).toBe(403)
    expect((await post({ org: ORG, visitIds: [V1] })).status).toBe(403)
  })

  it('GET splits visits into pending and done and reports VAT status', async () => {
    const body = await (await get()).json()
    expect(body.vatPayer).toBe(false)
    expect(body.pending.map((v: { id: string }) => v.id)).toEqual([V1])
    expect(body.done.map((v: { id: string }) => v.id)).toEqual(['x'])
    expect(body.truncated).toBe(false)
  })

  it('GET passes the cut-off flag when more visits wait than the page holds', async () => {
    h.list.mockResolvedValue({ salons: [], pending: [], done: [], truncated: true })
    expect((await (await get()).json()).truncated).toBe(true)
  })

  it.each([
    ['no ids', { org: ORG, visitIds: [] }],
    ['not uuids', { org: ORG, visitIds: ['nope'] }],
    ['too many', { org: ORG, visitIds: Array.from({ length: 51 }, () => V1) }],
    ['no org', { visitIds: [V1] }],
  ])('POST with %s is a 400 and touches nothing', async (_n, body) => {
    expect((await post(body)).status).toBe(400)
    expect(h.sync).not.toHaveBeenCalled()
  })

  it('a VAT-payer organization is refused with 409', async () => {
    h.vat = true
    const res = await post({ org: ORG, visitIds: [V1] })
    expect(res.status).toBe(409)
    expect((await res.json()).error).toBe('vat_payer')
    expect(h.sync).not.toHaveBeenCalled()
  })

  it('POST creates drafts once per distinct visit', async () => {
    const res = await post({ org: ORG, visitIds: [V1, V1] })
    expect(res.status).toBe(200)
    expect(h.sync.mock.calls[0][2]).toEqual([V1])
    expect((await res.json()).results[0]).toMatchObject({ ok: true })
  })
})
