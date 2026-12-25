import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'
import { CABINET_HINTS_ADMIN_ONLY } from '@/lib/cabinetHints/config'

const h = vi.hoisted(() => ({ db: null as unknown, user: 'admin' as string | null, email: null as string | null }))
vi.mock('@/lib/cabinetHints/server', () => ({
  hintsDb: () => h.db,
  hintsUserId: async () => h.user,
  hintsUser: async () => (h.user ? { id: h.user, email: h.email ?? `${h.user}@example.kz` } : null),
}))

import { GET, POST } from './route'

const INV = '11111111-2222-4333-8444-555555555555'
let fake: FakeDb

const get = (qs: string) =>
  GET(new NextRequest(`http://localhost/api/cabinet-hints?${qs}`, { headers: { authorization: 'Bearer t' } }))
const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/cabinet-hints', {
    method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body),
  }))

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.user = 'admin'
  h.email = null
  fake.tables.profiles = [
    { id: 'admin', plan: 'free', is_admin: true },
    { id: 'u1', plan: 'free', is_admin: false },
  ]
  fake.tables.invoices = [
    { id: 'a1', user_id: 'admin', status: 'draft' },
    { id: 'a2', user_id: 'admin', status: 'draft' },
    { id: 'a3', user_id: 'admin', status: 'draft' },
    { id: 'b1', user_id: 'u1', status: 'draft' },
    { id: 'b2', user_id: 'u1', status: 'draft' },
    { id: 'b3', user_id: 'u1', status: 'draft' },
    { id: INV, user_id: 'admin', status: 'sent', viewed_at: null, client_bin: '123456789012', client_name: 'ТОО' },
  ]
})

describe('GET /api/cabinet-hints', () => {
  it('401 without a user', async () => {
    h.user = null
    expect((await get('page=history')).status).toBe(401)
  })
  it('400 on an unknown page or a bad invoice id', async () => {
    expect((await get('page=dashboard')).status).toBe(400)
    expect((await get('page=invoice&invoice=nope')).status).toBe(400)
  })
  it('admin: avr on history by real data', async () => {
    const res = await get('page=history')
    expect(res.headers.get('cache-control')).toContain('no-store')
    expect((await res.json()).hint).toMatchObject({ key: 'avr', preview: false })
  })
  it('non-admin while gated: nothing even when the data fits', async () => {
    h.user = 'u1'
    expect((await (await get('page=history')).json()).hint).toEqual(CABINET_HINTS_ADMIN_ONLY ? null : expect.objectContaining({ key: 'avr' }))
  })
  it('admin preview on the own invoice', async () => {
    const json = await (await get(`page=invoice&invoice=${INV}&preview=reminder_overdue`)).json()
    expect(json.hint).toMatchObject({ key: 'reminder', variant: 'overdue', invoiceId: INV, preview: true })
  })
  it('preview of a hint from another page, or by a non-admin: nothing', async () => {
    expect((await (await get(`page=invoice&invoice=${INV}&preview=avr`)).json()).hint).toBeNull()
    fake.tables.profiles[1].is_admin = false
    h.user = 'u1'
    expect((await (await get('page=history&preview=avr')).json()).hint).toBeNull()
  })
  it('invoice page: bin_watch for the own invoice with a BIN', async () => {
    const json = await (await get(`page=invoice&invoice=${INV}`)).json()
    expect(json.hint).toMatchObject({ key: 'bin_watch', variant: null, bin: '123456789012', preview: false })
  })
  it('invoice page, WhatsApp login without a real address: bin_watch with no_email', async () => {
    h.email = 'wa77011234567@wa.invalid'
    const json = await (await get(`page=invoice&invoice=${INV}`)).json()
    expect(json.hint).toMatchObject({ key: 'bin_watch', variant: 'no_email' })
  })
  it('WhatsApp login but a real address in the profile: plain bin_watch (the cron writes there)', async () => {
    h.email = 'wa77011234567@wa.invalid'
    fake.tables.profiles[0].email = 'real@example.kz'
    const json = await (await get(`page=invoice&invoice=${INV}`)).json()
    expect(json.hint).toMatchObject({ key: 'bin_watch', variant: null })
  })
})

describe('POST /api/cabinet-hints', () => {
  it('400 on a bad hint or event', async () => {
    expect((await post({ hint: 'x', event: 'view' })).status).toBe(400)
    expect((await post({ hint: 'avr', event: 'open' })).status).toBe(400)
  })
  it('admin view writes the row', async () => {
    const res = await post({ hint: 'bin_watch', event: 'view', invoice: INV })
    expect(res.status).toBe(204)
    expect(fake.tables.cabinet_hints).toEqual([expect.objectContaining({ user_id: 'admin', hint: 'bin_watch', invoice_id: INV })])
  })
  it('non-admin while gated: 204 and nothing written', async () => {
    if (!CABINET_HINTS_ADMIN_ONLY) return
    h.user = 'u1'
    expect((await post({ hint: 'avr', event: 'view' })).status).toBe(204)
    expect(fake.tables.cabinet_hints ?? []).toHaveLength(0)
  })
  it('a bad invoice id is stored as null', async () => {
    await post({ hint: 'reminder', event: 'click', invoice: 'drop table' })
    expect(fake.tables.cabinet_hints?.[0]).toMatchObject({ invoice_id: null, clicked_at: expect.any(String) })
  })
})
