import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({ db: null as unknown as { from: (t: string) => unknown }, available: true }))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (t: string) => h.db.from(t), auth: { admin: {} } }),
}))
vi.mock('@/lib/plannerAuth', () => ({ requirePlannerSession: async () => ({ ownerProfileId: 'u1', siteId: 's1' }) }))
vi.mock('@/lib/aiAgent/salonContext', () => ({ loadAgentSalonInfo: async () => ({ masters: [], masterCategories: [] }) }))
vi.mock('@/lib/salonSelfServe/gate', () => ({ salonSelfServeAvailableFor: async () => h.available }))

import { GET } from './route'

let fake: FakeDb
const soon = () => new Date(Date.now() + 86400_000).toISOString()

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.available = true
  fake.tables.salon_sites = [{ id: 's1', salon: { services: [] }, crm_org_id: null, status: 'draft' }]
  fake.tables.salon_bookings = [1, 2, 3].map((i) => ({ id: `b${i}`, site_id: 's1', starts_at: soon(), status: 'confirmed', service_name: 'Маникюр' }))
  fake.tables.ai_agents = []
})

const get = async () => (await GET(new NextRequest('http://localhost/api/planner/bookings'))).json()

describe('GET /api/planner/bookings nextStep', () => {
  it('3 bookings, no agent, path open to the owner: agent hint', async () => {
    expect((await get()).nextStep).toEqual({ key: 'agent', count: 3 })
  })
  it('agent linked to the salon: no hint', async () => {
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', salon_site_id: 's1' }]
    expect((await get()).nextStep).toBeNull()
  })
  it('path closed for the owner: no hint, agenda still returned', async () => {
    h.available = false
    const json = await get()
    expect(json.nextStep).toBeNull()
    expect(json.bookings).toHaveLength(3)
  })
})
