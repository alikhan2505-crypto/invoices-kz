import { describe, it, expect, vi, beforeEach } from 'vitest'

// Минимальный in-memory двойник Supabase для planner_sessions / salon_sites:
// достаточно eq/gt-фильтров, select/delete и maybeSingle.
const h = vi.hoisted(() => ({
  sessions: [] as Array<Record<string, unknown>>,
  sites: [] as Array<Record<string, unknown>>,
}))

function builder(table: string) {
  const filters: Array<(r: Record<string, unknown>) => boolean> = []
  let op: 'select' | 'delete' = 'select'
  const rows = () => (table === 'planner_sessions' ? h.sessions : h.sites)
  const api = {
    select() { return api },
    delete() { op = 'delete'; return api },
    eq(col: string, val: unknown) { filters.push((r) => r[col] === val); return api },
    gt(col: string, val: unknown) { filters.push((r) => String(r[col]) > String(val)); return api },
    async maybeSingle() {
      const list = rows()
      const hit = list.find((r) => filters.every((f) => f(r)))
      if (!hit) return { data: null, error: null }
      if (op === 'delete') list.splice(list.indexOf(hit), 1)
      return { data: hit, error: null }
    },
  }
  return api
}

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => builder(t) }) }))
vi.mock('@/lib/plannerSession', () => ({ signPlannerCookie: () => 'signed-cookie' }))

import { NextRequest, NextResponse } from 'next/server'
import { bindLoginScreen } from '@/lib/planner/loginScreen'
import { GET } from './route'

const FUTURE = () => new Date(Date.now() + 60_000).toISOString()
const PAST = () => new Date(Date.now() - 60_000).toISOString()

/** Кука, которую login/init ставит экрану вместе с этим кодом: «имя=значение». */
function screenCookie(code: string): string {
  const res = NextResponse.json({})
  bindLoginScreen(res, code, 300)
  return res.headers.get('set-cookie')!.split(';')[0]
}
const call = (code: string, cookie: string | null = screenCookie(code)) =>
  GET(new NextRequest(`https://invoices.kz/api/planner/login/status?code=${code}`, { headers: cookie ? { cookie } : {} }))

beforeEach(() => {
  process.env.PLANNER_SESSION_SECRET = 'test-secret'
  h.sessions.length = 0
  h.sites.length = 0
  h.sites.push({ id: 'site-1', slug: 'salon' })
})

describe('GET /api/planner/login/status', () => {
  it('pending code answers pending, no cookie', async () => {
    h.sessions.push({ code: 'c1', status: 'pending', site_id: 'site-1', owner_profile_id: null, expires_at: FUTURE() })
    const r = await call('c1')
    expect((await r.json()).status).toBe('pending')
    expect(r.headers.get('set-cookie')).toBeNull()
  })

  it('confirmed code sets the cookie once, then the row is gone', async () => {
    h.sessions.push({ code: 'c2', status: 'confirmed', site_id: 'site-1', owner_profile_id: 'owner-1', expires_at: FUTURE() })
    const first = await call('c2')
    expect((await first.json()).status).toBe('confirmed')
    expect(first.headers.get('set-cookie')).toContain('signed-cookie')
    expect(h.sessions).toHaveLength(0)

    const replay = await call('c2')
    expect((await replay.json()).status).toBe('expired')
    expect(replay.headers.get('set-cookie')).toBeNull()
  })

  it('a confirmed but expired code never mints a cookie', async () => {
    h.sessions.push({ code: 'c3', status: 'confirmed', site_id: 'site-1', owner_profile_id: 'owner-1', expires_at: PAST() })
    const r = await call('c3')
    expect((await r.json()).status).toBe('expired')
    expect(r.headers.get('set-cookie')).toBeNull()
  })

  it('unknown or empty code gives expired / 400', async () => {
    expect((await (await call('nope')).json()).status).toBe('expired')
    expect((await call('')).status).toBe(400)
  })
})

// Код виден всем, кто смотрит на экран: сфотографировавший QR не должен забрать вход владельца (01.01.2027).
describe('вход получает только экран, который запросил QR', () => {
  const confirmed = (code: string) => ({ code, status: 'confirmed', site_id: 'site-1', owner_profile_id: 'owner-1', expires_at: FUTURE() })
  const nameOf = (code: string) => screenCookie(code).split('=')[0]
  const valueOf = (code: string) => screenCookie(code).split('=')[1]

  it.each<[string, (code: string) => string | null]>([
    ['без куки', () => null],
    ['с кукой от своего кода', () => screenCookie('own-code-of-the-stranger')],
    ['со значением от своего кода под именем чужого', (c) => `${nameOf(c)}=${valueOf('own-code-of-the-stranger')}`],
    ['с пустой подписью', (c) => `${nameOf(c)}=`],
    ['с обрезанной подписью', (c) => `${nameOf(c)}=${valueOf(c).slice(0, -1)}`],
  ])('чужой %s входа не получает и код не портит, настоящий экран входит после него', async (_n, cookie) => {
    h.sessions.push(confirmed('code-on-the-salon-screen'))
    const stranger = await call('code-on-the-salon-screen', cookie('code-on-the-salon-screen'))
    expect(stranger.headers.get('set-cookie')).toBeNull()
    expect(h.sessions).toHaveLength(1)

    const screen = await call('code-on-the-salon-screen')
    expect((await screen.json()).status).toBe('confirmed')
    expect(screen.headers.get('set-cookie')).toContain('signed-cookie')
  })

  it('чужой видит один и тот же ответ, что бы ни было с кодом', async () => {
    const answers = []
    for (const row of [null, { ...confirmed('c'), status: 'pending' }, confirmed('c'), { ...confirmed('c'), expires_at: PAST() }]) {
      h.sessions.splice(0, h.sessions.length, ...(row ? [row] : []))
      const r = await call('c', null)
      answers.push(`${r.status} ${await r.text()}`)
    }
    expect(new Set(answers)).toEqual(new Set(['200 {"status":"expired"}']))
  })

  it('две вкладки и обновлённый QR: у каждого кода своя кука, они не мешают друг другу', async () => {
    const [first, second] = ['first-tab-code-000000', 'second-tab-code-00000']
    const jar = `${screenCookie(first)}; ${screenCookie(second)}`
    h.sessions.push(confirmed(first), { ...confirmed(second), status: 'pending' })
    expect((await (await call(second, jar)).json()).status).toBe('pending')
    expect((await (await call(first, jar)).json()).status).toBe('confirmed')
    h.sessions[0].status = 'confirmed'
    expect((await (await call(second, jar)).json()).status).toBe('confirmed')
  })

  it('протухший код: настоящий экран получает expired и обновит QR', async () => {
    h.sessions.push({ ...confirmed('old'), status: 'pending', expires_at: PAST() })
    const r = await call('old')
    expect((await r.json()).status).toBe('expired')
    expect(r.headers.get('set-cookie')).toBeNull()
  })
})
