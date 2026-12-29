import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ run: vi.fn(), getUserById: vi.fn() }))
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { admin: { getUserById: h.getUserById } } }) }))
vi.mock('resend', () => ({ Resend: class { emails = { send: vi.fn() } } }))
vi.mock('@/lib/planExpiry/run', () => ({ runPlanExpiry: h.run }))

import { GET } from './route'

const SECRET = 'test-cron-secret-123456'
const call = (auth: string | null) =>
  GET(new Request('http://localhost/api/cron/plan-expiry', { headers: auth ? { authorization: auth } : {} }))

beforeEach(() => {
  vi.clearAllMocks()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  process.env.CRON_SECRET = SECRET
})

describe('GET /api/cron/plan-expiry', () => {
  it('без верного секрета 401, прогон не стартует', async () => {
    expect((await call(null)).status).toBe(401)
    expect((await call('Bearer wrong-secret-value')).status).toBe(401)
    expect(h.run).not.toHaveBeenCalled()
  })
  it('успех 200, сбой прогона 502', async () => {
    h.run.mockResolvedValue({ ok: true, emails: 1 })
    expect((await call(`Bearer ${SECRET}`)).status).toBe(200)
    h.run.mockResolvedValue({ ok: false, reason: 'read_failed' })
    expect((await call(`Bearer ${SECRET}`)).status).toBe(502)
  })
  it('сбой Supabase Auth доходит до прогона исключением, а не «адреса нет»', async () => {
    vi.useFakeTimers()
    try {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      h.run.mockResolvedValue({ ok: true })
      h.getUserById.mockResolvedValue({ data: { user: null }, error: { status: 500, message: 'auth down' } })
      await call(`Bearer ${SECRET}`)
      const failed = expect(h.run.mock.calls[0][0].resolveIdentity('u1')).rejects.toThrow('auth down')
      await vi.runAllTimersAsync()
      await failed
    } finally { vi.useRealTimers() }
  })
  // Час связан с LAST_RUN_ENDS_HOUR в stage.ts: меняете расписание, меняйте и его.
  it('стоит в vercel.json раз в сутки утром по Алматы', async () => {
    const fs = await import('fs')
    const cfg = JSON.parse(fs.readFileSync('vercel.json', 'utf-8')) as { crons: Array<{ path: string; schedule: string }> }
    expect(cfg.crons.filter(c => c.path === '/api/cron/plan-expiry')).toEqual([{ path: '/api/cron/plan-expiry', schedule: '0 5 * * *' }])
  })
})
