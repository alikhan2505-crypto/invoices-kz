import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

process.env.PLANNER_SESSION_SECRET = 'test-secret'

const h = vi.hoisted(() => ({
  db: null as unknown,
  user: 'u1' as string | null,
  available: true,
  claim: vi.fn(),
}))

vi.mock('@/lib/salonSelfServe/server', () => ({
  serviceDb: () => h.db,
  userIdFromRequest: async () => h.user,
}))
vi.mock('@/lib/salonSelfServe/gate', () => ({ salonSelfServeAvailableFor: async () => h.available }))
vi.mock('@/lib/windowLimits', async (orig) => ({ ...(await orig<typeof import('@/lib/windowLimits')>()), claimWindowSlot: h.claim }))

import { GET, POST, PATCH } from './route'

let fake: FakeDb
const body = {
  name: 'Kuralova Beauty', city: 'Шымкент', phone: '+77001112233',
  services: [{ name: 'Маникюр', price: '8000', duration: '90' }], masters: [], workingHours: '',
}
const req = (method: string, b?: unknown) =>
  new NextRequest('http://localhost/api/salon', {
    method, headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
    body: b === undefined ? undefined : JSON.stringify(b),
  })

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.user = 'u1'
  h.available = true
  h.claim.mockReset().mockResolvedValue({ ok: true, used: 0 })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('GET /api/salon', () => {
  it('401 without a signed-in user', async () => {
    h.user = null
    expect((await GET(req('GET'))).status).toBe(401)
  })
  it('returns availability and no salon yet', async () => {
    const res = await GET(req('GET'))
    expect(await res.json()).toEqual({ available: true, site: null })
  })
  it('returns the own salon', async () => {
    await POST(req('POST', body))
    const res = await GET(req('GET'))
    const json = await res.json()
    expect(json.site).toMatchObject({ slug: 'kuralova-beauty', status: 'draft' })
  })
})

describe('POST /api/salon', () => {
  it('401 / 403 not_available', async () => {
    h.user = null
    expect((await POST(req('POST', body))).status).toBe(401)
    h.user = 'u1'
    h.available = false
    const res = await POST(req('POST', body))
    expect(res.status).toBe(403)
    expect(await res.json()).toEqual({ error: 'not_available' })
  })
  it('bad form: 400 with the wizard error and no slot spent', async () => {
    const res = await POST(req('POST', { ...body, name: '' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_name' })
    expect(h.claim).not.toHaveBeenCalled()
  })
  it('address typed by the user that is reserved: 400 bad_slug', async () => {
    const res = await POST(req('POST', { ...body, slug: 'admin' }))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ error: 'bad_slug' })
  })
  it('creates the salon, sets the planner cookie and returns the address built from the name', async () => {
    const res = await POST(req('POST', body))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ slug: 'kuralova-beauty' })
    expect(res.headers.get('set-cookie') ?? '').toMatch(/planner_session=/)
    expect(fake.tables.salon_sites[0]).toMatchObject({ owner_profile_id: 'u1', created_by: 'u1' })
  })
  it('phone typed with 8 is stored as +7XXXXXXXXXX', async () => {
    const res = await POST(req('POST', { ...body, phone: '87763555177' }))
    expect(res.status).toBe(200)
    expect((fake.tables.salon_sites[0].salon as { phone: string }).phone).toBe('+77763555177')
  })
  it('incomplete phone does not block creating the salon', async () => {
    const res = await POST(req('POST', { ...body, phone: '+7 776 35' }))
    expect(res.status).toBe(200)
    expect((fake.tables.salon_sites[0].salon as { phone: string }).phone).toBe('+7 776 35')
  })
  it('uses the address typed by the user', async () => {
    const res = await POST(req('POST', { ...body, slug: 'My-Salon' }))
    expect(await res.json()).toEqual({ slug: 'my-salon' })
  })
  it('second salon: 409 already_has_salon', async () => {
    await POST(req('POST', body))
    const res = await POST(req('POST', body))
    expect(res.status).toBe(409)
    expect(await res.json()).toEqual({ error: 'already_has_salon' })
  })
  it('over the hourly ceiling: 429 too_many, nothing created', async () => {
    h.claim.mockResolvedValue({ ok: false, reason: 'limit' })
    const res = await POST(req('POST', body))
    expect(res.status).toBe(429)
    expect(await res.json()).toEqual({ error: 'too_many' })
    expect(fake.tables.salon_sites ?? []).toHaveLength(0)
  })
})

describe('PATCH /api/salon', () => {
  it('no salon: 404 not_found', async () => {
    const res = await PATCH(req('PATCH', body))
    expect(res.status).toBe(404)
  })
  it('updates the own salon, address stays', async () => {
    await POST(req('POST', body))
    const res = await PATCH(req('PATCH', { ...body, name: 'Новое имя', slug: 'other' }))
    expect(res.status).toBe(200)
    expect(fake.tables.salon_sites[0]).toMatchObject({ slug: 'kuralova-beauty' })
    expect((fake.tables.salon_sites[0].salon as { name: string }).name).toBe('Новое имя')
  })
  it('phone in the form format is stored as +7XXXXXXXXXX', async () => {
    await POST(req('POST', body))
    const res = await PATCH(req('PATCH', { ...body, phone: '+7 776 355 51 77' }))
    expect(res.status).toBe(200)
    expect((fake.tables.salon_sites[0].salon as { phone: string }).phone).toBe('+77763555177')
  })
  it('bad form: 400', async () => {
    await POST(req('POST', body))
    expect((await PATCH(req('PATCH', { ...body, services: [] }))).status).toBe(400)
  })
})
