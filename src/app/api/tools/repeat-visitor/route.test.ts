import { beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({ on: false, db: null as unknown }))
vi.mock('@/lib/tools-i18n/afterDocRepeat', async (orig) => {
  const real = await orig<typeof import('@/lib/tools-i18n/afterDocRepeat')>()
  return { ...real, get AFTER_DOC_REPEAT_ON() { return h.on } }
})
vi.mock('@/lib/toolEvents/serviceDb', () => ({ toolEventsDb: () => h.db }))

import { GET } from './route'

const V = 'a1b2c3d4-e5f6-4a00-8000-000000000001'
const get = (qs: string, ip = '10.0.0.1') =>
  GET(new NextRequest(`http://localhost/api/tools/repeat-visitor?${qs}`, { headers: { 'x-forwarded-for': ip } }))

beforeEach(() => {
  const f = new FakeDb()
  f.tables.tool_events = [{ visitor: V, event: 'doc', tool: 'avr', created_at: new Date(Date.now() - 3 * 86400_000).toISOString() }]
  h.db = f
  h.on = false
})

describe('GET /api/tools/repeat-visitor', () => {
  it('выключено: всегда «нет», в базу не ходит', async () => {
    h.db = { from: () => { throw new Error('no db') } }
    const res = await get(`visitor=${V}`)
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ repeat: false })
  })

  it('включено: документ три дня назад даёт «да»', async () => {
    h.on = true
    expect(await (await get(`visitor=${V}`)).json()).toEqual({ repeat: true })
  })

  it('включено: незнакомый или кривой id даёт «нет»', async () => {
    h.on = true
    expect(await (await get('visitor=zzzzzzzz-unknown')).json()).toEqual({ repeat: false })
    expect(await (await get('visitor=%3Cscript%3E')).json()).toEqual({ repeat: false })
    expect(await (await get('')).json()).toEqual({ repeat: false })
  })

  it('частые запросы с одного IP режутся ответом «нет»', async () => {
    h.on = true
    let last: unknown = null
    for (let i = 0; i < 31; i++) last = await (await get(`visitor=${V}`, '10.9.9.9')).json()
    expect(last).toEqual({ repeat: false })
  })
})
