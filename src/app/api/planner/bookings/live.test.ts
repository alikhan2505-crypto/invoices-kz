// Лёгкий ответ для фонового опроса (29.12): записи и заявки одним вызовом, без чтения салона, профиля и агента.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

vi.hoisted(() => { process.env.PLANNER_SESSION_SECRET = 'planner-test-secret' })
const h = vi.hoisted(() => ({ db: null as unknown as { from: (t: string) => unknown }, queries: [] as string[] }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (t: string) => { h.queries.push(t); return h.db.from(t) }, auth: { admin: {} } }),
}))

import { GET } from './route'
import { GET as GET_DRAFTS } from '../booking-drafts/route'
import { PLANNER_COOKIE_NAME } from '@/lib/plannerAuth'
import { signPlannerCookie } from '@/lib/plannerSession'

let fake: FakeDb
const at = (days: number) => new Date(Date.now() + days * 86400_000).toISOString()
const booking = (id: string, siteId = 's1', days = 1) => ({
  id, site_id: siteId, master_name: 'Лариса', service_name: 'Маникюр', client_name: 'Салтанат', client_phone: null, starts_at: at(days),
  duration_minutes: 60, status: 'confirmed', conversation_id: null, source: 'manual', amount: null,
})
const draft = (id: string, siteId = 's1', status = 'pending_approval') => ({
  id, site_id: siteId, service_name: 'Маникюр', master_name: null, starts_at: at(1), duration_minutes: null, customer_name: 'Алия',
  customer_phone: null, notes: null, status, error_message: null, conversation_id: 'c1', created_at: at(0),
})

function request(path: string, siteId: string | null = 's1') {
  const headers: Record<string, string> = siteId
    ? { cookie: `${PLANNER_COOKIE_NAME}=${signPlannerCookie({ ownerProfileId: 'u1', siteId })}` }
    : {}
  return new NextRequest(`http://localhost/api/planner/${path}`, { headers })
}
async function live(query = '', siteId: string | null = 's1') {
  const res = await GET(request(`bookings?view=live${query}`, siteId))
  return { status: res.status, json: await res.json() }
}
// База не отвечает на запросы к этой таблице.
function breakTable(...names: string[]) {
  const from = fake.from.bind(fake)
  fake.from = ((t: string) => {
    if (!names.includes(t)) return from(t)
    const q: Record<string, unknown> = { then: (ok: (v: unknown) => void) => ok({ data: null, error: { message: `boom ${t}` } }) }
    for (const m of ['select', 'eq', 'in', 'gte', 'lt', 'order']) q[m] = () => q
    return q
  }) as typeof fake.from
}

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.queries = []
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake.tables.salon_sites = [{ id: 's1', salon: { services: [{ name: 'Маникюр' }], masters: ['Лариса'] }, crm_org_id: 'o1', status: 'published' }]
  fake.tables.salon_bookings = [booking('b1'), booking('b2', 's2'), booking('old', 's1', -91), booking('far', 's1', 62)]
  fake.tables.ai_agent_booking_drafts = [draft('d1'), draft('d2', 's2'), draft('d3', 's1', 'rejected')]
  fake.tables.ai_agent_conversations = [{ id: 'c1', channel: 'whatsapp' }]
})

describe('GET /api/planner/bookings?view=live', () => {
  it('фоновый опрос: не больше трёх запросов к базе, салон, профиль и агент не читаются', async () => {
    const { json } = await live()
    expect(h.queries.sort()).toEqual(['ai_agent_booking_drafts', 'ai_agent_conversations', 'salon_bookings'])
    expect(Object.keys(json).sort()).toEqual(['at', 'bookings', 'drafts', 'salonId', 'tag'])
  })

  it('заявок нет: два запроса', async () => {
    fake.tables.ai_agent_booking_drafts = []
    await live()
    expect(h.queries.sort()).toEqual(['ai_agent_booking_drafts', 'salon_bookings'])
  })

  it('записи и заявки те же, что в полных ответах', async () => {
    const { json } = await live()
    expect(json.bookings.map((b: { id: string }) => b.id)).toEqual(['b1'])
    expect(json.drafts).toMatchObject([{ id: 'd1', channel: 'whatsapp' }])
    expect(json.bookings).toEqual((await (await GET(request('bookings'))).json()).bookings)
    expect(json.drafts).toEqual((await (await GET_DRAFTS(request('booking-drafts'))).json()).drafts)
  })

  it('ничего не изменилось: короткий ответ; изменилось: снова полные списки', async () => {
    const { json } = await live()
    expect((await live(`&seen=${json.tag}`)).json).toEqual({ unchanged: true, at: expect.any(String), salonId: 's1' })
    fake.tables.salon_bookings[0].status = 'cancelled'
    const next = (await live(`&seen=${json.tag}`)).json
    expect(next.bookings[0].status).toBe('cancelled')
    expect(next.tag).not.toBe(json.tag)
    fake.tables.ai_agent_booking_drafts.push(draft('d4'))
    expect((await live(`&seen=${next.tag}`)).json.drafts).toHaveLength(2)
  })

  // Без времени создания старая запись, вошедшая в окно выборки, звучала бы как новая.
  it('для звука: время создания у записей и заявок, время ответа, салон из куки', async () => {
    fake.tables.salon_bookings[0].created_at = at(-3)
    const before = Date.now()
    const { json } = await live()
    expect(json.bookings[0].created_at).toBe(fake.tables.salon_bookings[0].created_at)
    expect(json.drafts[0].created_at).toBeTruthy()
    expect(Date.parse(json.at)).toBeGreaterThanOrEqual(before)
    expect(json.salonId).toBe('s1')
  })

  it('салон только из подписанной куки: параметры запроса и чужой отпечаток доступ не расширяют', async () => {
    const other = (await live('', 's2')).json
    const { json } = await live(`&siteId=s2&site_id=s2&seen=${other.tag}`)
    expect(json.bookings.map((b: { id: string }) => b.id)).toEqual(['b1'])
    expect(json.drafts.map((d: { id: string }) => d.id)).toEqual(['d1'])
  })

  it('без куки и с поддельной кукой: 401, к базе не ходим', async () => {
    expect((await live('', null)).status).toBe(401)
    const forged = new NextRequest('http://localhost/api/planner/bookings?view=live', { headers: { cookie: `${PLANNER_COOKIE_NAME}=x.y` } })
    expect((await GET(forged)).status).toBe(401)
    expect(h.queries).toEqual([])
  })

  it('не прочиталась половина: вторая доходит, отпечатка нет; не прочиталось ничего: 502 без текста базы', async () => {
    breakTable('salon_bookings')
    const half = await live()
    expect(half.status).toBe(200)
    expect(half.json).toMatchObject({ bookings: null, drafts: [{ id: 'd1' }] })
    expect(half.json.tag).toBeUndefined()
    breakTable('salon_bookings', 'ai_agent_booking_drafts')
    const none = await live()
    expect(none.status).toBe(502)
    expect(JSON.stringify(none.json)).not.toContain('boom')
  })

  it('без параметра ответ прежний: старый код открытых вкладок работает', async () => {
    const json = await (await GET(request('bookings'))).json()
    // at, salonId и soundAvailable добавлены 29.12 для звука: старый код лишние поля не читает.
    expect(Object.keys(json).sort()).toEqual([
      'at', 'bookings', 'crmLinked', 'masterCategories', 'masters', 'nextStep', 'salonId', 'serviceMinutes', 'servicePrices', 'services',
      'soundAvailable',
    ])
    expect(json.crmLinked).toBe(true)
  })
})
