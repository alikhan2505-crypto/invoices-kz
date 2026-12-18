import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({ db: null as unknown, user: 'u1' as string | null }))
vi.mock('@/lib/salonSelfServe/server', () => ({ serviceDb: () => h.db, userIdFromRequest: async () => h.user }))

import { GET } from './route'

let fake: FakeDb
const get = () => GET(new NextRequest('http://localhost/api/salon/journey', { headers: { authorization: 'Bearer t' } }))

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.user = 'u1'
})

describe('GET /api/salon/journey', () => {
  it('401 without a user', async () => {
    h.user = null
    expect((await get()).status).toBe(401)
  })
  it('no salon: the planner is the next step', async () => {
    const json = await (await get()).json()
    expect(json.steps[0]).toEqual({ key: 'planner', state: 'next' })
  })
  it('salon with bookings and no agent: the agent is next', async () => {
    fake.tables.salon_sites = [{ id: 's1', slug: 'x', salon: {}, status: 'draft', crm_org_id: null, owner_profile_id: 'u1', created_at: '000001' }]
    fake.tables.salon_bookings = [{ site_id: 's1' }]
    const json = await (await get()).json()
    const byKey = Object.fromEntries(json.steps.map((s: { key: string; state: string }) => [s.key, s.state]))
    expect(byKey).toMatchObject({ planner: 'done', first_booking: 'done', agent: 'next' })
  })
})
