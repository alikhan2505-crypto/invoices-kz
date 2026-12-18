import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

process.env.PLANNER_SESSION_SECRET = 'test-secret'

const h = vi.hoisted(() => ({ db: null as unknown, user: 'u1' as string | null }))
vi.mock('@/lib/salonSelfServe/server', () => ({ serviceDb: () => h.db, userIdFromRequest: async () => h.user }))

import { POST } from './route'

let fake: FakeDb
const post = (slug: unknown) => POST(new NextRequest('http://localhost/api/planner/session/cabinet', {
  method: 'POST', headers: { authorization: 'Bearer t', 'content-type': 'application/json' }, body: JSON.stringify({ slug }),
}))

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.user = 'u1'
  fake.tables.salon_sites = [
    { id: 's1', slug: 'mine', owner_profile_id: 'u1', created_at: '000001' },
    { id: 's2', slug: 'theirs', owner_profile_id: 'u2', created_at: '000002' },
  ]
})

describe('POST /api/planner/session/cabinet', () => {
  it('401 without a user', async () => {
    h.user = null
    expect((await post('mine')).status).toBe(401)
  })
  it('own salon: planner cookie and the address', async () => {
    const res = await post('Mine')
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ slug: 'mine' })
    expect(res.headers.get('set-cookie') ?? '').toMatch(/planner_session=/)
  })
  it('someone else salon or garbage: 404 like a missing one, no cookie', async () => {
    for (const slug of ['theirs', 'nope', 42]) {
      const res = await post(slug)
      expect(res.status).toBe(404)
      expect(res.headers.get('set-cookie')).toBeNull()
    }
  })
})
