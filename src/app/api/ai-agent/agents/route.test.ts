import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({ db: null as any, email: 'test@x.kz' }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => h.db.from(t),
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1' } } }),
      admin: { getUserById: async () => ({ data: { user: { email: h.email, email_confirmed_at: '2026-12-01T00:00:00Z' } }, error: null }) },
    },
  }),
}))

import { GET } from './route'

let fake: FakeDb
const get = async () => (await GET(new NextRequest('http://localhost/api/ai-agent/agents', { headers: { authorization: 'Bearer t' } }))).json()

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.email = 'test@x.kz'
  vi.stubEnv('SALON_SELF_SERVE_ALLOW_EMAILS', 'test@x.kz')
  fake.tables.profiles = [{ id: 'u1', plan: 'pro', plan_expires_at: new Date(Date.now() + 86_400_000).toISOString() }]
  fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', name: 'Салон', tone: 'friendly', goal: 'book_appointment', collect_fields: ['name', 'phone'], salon_site_id: 's1', status: 'training', is_enabled: false, launched_at: null, created_at: '1' }]
})
afterEach(() => vi.unstubAllEnvs())

describe('GET /api/ai-agent/agents: флаг мастера', () => {
  it('тестировщик видит мастер и шаблон черновика', async () => {
    expect(await get()).toMatchObject({ wizard: true, agents: [{ id: 'a1', isDraft: true, template: 'salon' }] })
  })
  it('обычный Про: мастера нет, список как раньше', async () => {
    h.email = 'client@x.kz'
    const json = await get()
    expect(json.wizard).toBe(false)
    expect(json.agents[0]).toEqual({ id: 'a1', name: 'Салон', tone: 'friendly', goal: 'book_appointment', status: 'training', createdAt: '1', isEnabled: false, isDraft: true, connections: [] })
  })
})
