import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({ db: null as any, state: null as any }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => Object.assign(h.db.from(t), { upsert: async () => ({ error: null }) }) }) }))
vi.mock('@/lib/aiAgent/oauthState', () => ({ verifyOAuthState: () => h.state }))
vi.mock('@/lib/aiAgent/connection', () => ({ getKey: () => Buffer.alloc(32) }))
vi.mock('@/lib/kaspiPay/crypto', () => ({ encryptAtRest: () => 'enc' }))
vi.mock('@/lib/aiAgent/launchMark', () => ({ markLaunchedIfLive: async () => {} }))

import { GET } from './route'

const call = async (qs: string) => (await GET(new NextRequest(`http://localhost/api/ai-agent/instagram/callback?${qs}`))).headers.get('location')

beforeEach(() => {
  const fake = new FakeDb()
  fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1' }]
  h.db = fake
  h.state = { userId: 'u1', agentId: 'a1', returnTo: 'setup' }
  vi.stubEnv('NEXT_PUBLIC_APP_URL', 'https://app.test')
  vi.stubEnv('NEXT_PUBLIC_INSTAGRAM_APP_ID', 'app')
  vi.stubEnv('INSTAGRAM_APP_SECRET', 'secret')
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ access_token: 't', user_id: '1', username: 'x', success: true })))
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('возврат из Instagram в мастер', () => {
  it('подключилось: шаг «Каналы»', async () => {
    expect(await call('code=c&state=s')).toBe('https://app.test/ai-agent/setup?agent=a1&step=4&instagram_connected=1')
  })
  it('отказ в окне Instagram: тоже шаг «Каналы»', async () => {
    expect(await call('error=access_denied&state=s')).toBe('https://app.test/ai-agent/setup?agent=a1&step=4&instagram_error=1')
  })
  it('в мастере выбран «Салон» без планировщика: выбор возвращается в адресе', async () => {
    h.state = { userId: 'u1', agentId: 'a1', returnTo: 'setup-salon' }
    expect(await call('code=c&state=s')).toBe('https://app.test/ai-agent/setup?agent=a1&step=4&template=salon&instagram_connected=1')
    expect(await call('error=access_denied&state=s')).toBe('https://app.test/ai-agent/setup?agent=a1&step=4&template=salon&instagram_error=1')
  })
  it('признак берётся только из подписанного state, не из запроса; поддельный state ведёт в настройки', async () => {
    expect(await call('code=c&state=s&returnTo=setup-salon&template=salon')).toBe('https://app.test/ai-agent/setup?agent=a1&step=4&instagram_connected=1')
    h.state = null
    expect(await call('code=c&state=forged&returnTo=setup-salon')).toBe('https://app.test/ai-agent/settings?instagram_error=1')
  })
  it('подключение из настроек возвращает в настройки, как раньше', async () => {
    h.state = { userId: 'u1', agentId: 'a1' }
    expect(await call('code=c&state=s')).toBe('https://app.test/ai-agent/settings?agent=a1&instagram_connected=1')
  })
})
