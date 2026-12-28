import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({ db: null as any, user: 'u1', email: 'test@x.kz', salonError: false }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => {
      if (t === 'salon_sites' && h.salonError) throw new Error('salon_sites is down')
      return h.db.from(t)
    },
    auth: {
      getUser: async () => ({ data: { user: { id: h.user } } }),
      admin: { getUserById: async () => ({ data: { user: { email: h.email, email_confirmed_at: '2026-12-01T00:00:00Z' } }, error: null }) },
    },
  }),
}))

import { POST } from './route'

let fake: FakeDb
const launch = (id = 'a1') => POST(
  new NextRequest(`http://localhost/api/ai-agent/agents/${id}/launch`, { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ mode: 'active' }) }),
  { params: Promise.resolve({ id }) },
)

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.email = 'test@x.kz'
  h.salonError = false
  vi.stubEnv('SALON_SELF_SERVE_ALLOW_EMAILS', 'test@x.kz')
  vi.stubEnv('SALON_SELF_SERVE_PUBLIC', '1')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake.tables.profiles = [{ id: 'u1', plan: 'pro', plan_expires_at: new Date(Date.now() + 86_400_000).toISOString() }]
  fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', business_description: '', salon_site_id: 's1', is_enabled: false, launched_at: null }]
  fake.tables.ai_agent_channel_connections = [{ agent_id: 'a1', channel: 'telegram', status: 'active' }]
  fake.tables.salon_sites = [{ id: 's1', owner_profile_id: 'u1', salon: { services: [{ name: 'Маникюр' }] } }]
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('POST /api/ai-agent/agents/[id]/launch', () => {
  it('связанный салон с услугами запускается без описания', async () => {
    expect((await launch()).status).toBe(200)
    expect(fake.tables.ai_agents[0]).toMatchObject({ is_enabled: true, status: 'active' })
    expect(fake.tables.ai_agents[0].launched_at).toBeTruthy()
  })
  it('салон без услуг знанием не считается', async () => {
    fake.tables.salon_sites[0].salon = { services: [] }
    const res = await launch()
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('needs_business')
  })
  it('салона нет и описания нет: 400', async () => {
    fake.tables.ai_agents[0].salon_site_id = null
    expect((await launch()).status).toBe(400)
  })
  it('салон не прочитался: запуск без причины не блокируем', async () => {
    h.salonError = true
    expect((await launch()).status).toBe(200)
  })
  it('без канала: 400 no_channel', async () => {
    fake.tables.ai_agent_channel_connections = []
    expect((await (await launch()).json()).error).toBe('no_channel')
  })
  it('обычный Про: 403', async () => {
    h.email = 'client@x.kz'
    expect((await launch()).status).toBe(403)
    expect(fake.tables.ai_agents[0].is_enabled).toBe(false)
  })
  it('чужой агент: 404', async () => {
    fake.tables.ai_agents[0].user_id = 'u2'
    expect((await launch()).status).toBe(404)
  })
})
