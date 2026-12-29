import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({
  db: null as unknown as { from: (t: string) => unknown },
  available: true as boolean | null,
  gateCalls: 0,
  salonInfo: { services: [] as string[], masters: [] as string[], masterCategories: [] as { name: string; masters: string[] }[] },
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ from: (t: string) => h.db.from(t), auth: { admin: {} } }),
}))
vi.mock('@/lib/plannerAuth', () => ({ requirePlannerSession: async () => ({ ownerProfileId: 'u1', siteId: 's1' }) }))
vi.mock('@/lib/aiAgent/salonContext', () => ({ loadAgentSalonInfo: async () => h.salonInfo }))
vi.mock('@/lib/salonSelfServe/gate', () => ({ salonSelfServeAvailableFor: async () => { h.gateCalls++; if (h.available === null) throw new Error('gate'); return h.available } }))

import { GET, POST } from './route'

let fake: FakeDb
const soon = () => new Date(Date.now() + 86400_000).toISOString()

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.available = true
  h.gateCalls = 0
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

// Звук новой заявки (29.12): до просмотра основателем виден тем же, кому открыт путь салона.
describe('GET /api/planner/bookings soundAvailable', () => {
  it('путь открыт: true, проверка доступа одна на подсказку и звук', async () => {
    expect((await get()).soundAvailable).toBe(true)
    expect(h.gateCalls).toBe(1)
  })
  it('путь закрыт или проверка упала: false, расписание на месте', async () => {
    h.available = false
    expect((await get()).soundAvailable).toBe(false)
    h.available = null
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const json = await get()
    expect(json.soundAvailable).toBe(false)
    expect(json.bookings).toHaveLength(3)
  })
  it('подсказка не посчиталась, путь открыт: звук остаётся', async () => {
    const from = fake.from.bind(fake)
    fake.from = ((t: string) => { if (t === 'ai_agents') throw new Error('boom'); return from(t) }) as typeof fake.from
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const json = await get()
    expect(json.nextStep).toBeNull()
    expect(json.soundAvailable).toBe(true)
  })
})

// Салон основателя из прохода 28.12: категории = услуга → мастера (мастер /salon/new).
const ROSTER = {
  services: ['Маникюр', 'Педикюр', 'Окрашивание'],
  masters: ['Лариса', 'Павел'],
  masterCategories: [
    { name: 'Маникюр', masters: ['Лариса'] },
    { name: 'Окрашивание', masters: ['Лариса', 'Павел'] },
  ],
}

const post = async (body: Record<string, unknown>) => {
  const res = await POST(new NextRequest('http://localhost/api/planner/bookings', { method: 'POST', body: JSON.stringify(body) }))
  return { status: res.status, json: await res.json() }
}
const base = { serviceName: 'Маникюр', masterName: 'Лариса', date: '2026-12-30', time: '15:23', clientName: 'Салтанат' }

describe('POST /api/planner/bookings: услуга и мастер из списка салона', () => {
  beforeEach(() => { h.salonInfo = ROSTER; fake.tables.salon_bookings = [] })

  it('услуга и мастер салона: запись создана, телефон 8… сохранён как +7…', async () => {
    const r = await post({ ...base, clientPhone: '87752121218' })
    expect(r.status).toBe(200)
    expect(fake.tables.salon_bookings).toHaveLength(1)
    expect(fake.tables.salon_bookings[0]).toMatchObject({ service_name: 'Маникюр', master_name: 'Лариса', client_phone: '+77752121218' })
  })
  it('услуга, вписанная руками мимо списка: 400, записи нет', async () => {
    const r = await post({ ...base, serviceName: 'Дете линг', masterName: null })
    expect(r.status).toBe(400)
    expect(fake.tables.salon_bookings).toHaveLength(0)
  })
  it('мастер, которого нет в салоне: 400', async () => {
    expect((await post({ ...base, masterName: 'Саша' })).status).toBe(400)
  })
  it('мастер салона, который не делает эту услугу: 400', async () => {
    expect((await post({ ...base, masterName: 'Павел' })).status).toBe(400)
  })
  it('без мастера, когда у салона есть мастера: 400 master_required, записи нет', async () => {
    const r = await post({ ...base, masterName: null })
    expect(r.status).toBe(400)
    expect(r.json.code).toBe('master_required')
    expect(fake.tables.salon_bookings).toHaveLength(0)
  })
  it('услуга, которую не делает ни один мастер: 400 и без мастера, и с мастером', async () => {
    const none = await post({ ...base, serviceName: 'Педикюр', masterName: null })
    expect(none.status).toBe(400)
    expect(none.json.code).toBe('service_without_masters')
    const withMaster = await post({ ...base, serviceName: 'Педикюр', masterName: 'Лариса' })
    expect(withMaster.status).toBe(400)
    expect(withMaster.json.code).toBe('master_not_for_service')
    expect(fake.tables.salon_bookings).toHaveLength(0)
  })
  it('салон без списка мастеров: запись без мастера создаётся, как раньше', async () => {
    h.salonInfo = { services: ['Маникюр'], masters: [], masterCategories: [] }
    const r = await post({ ...base, masterName: null })
    expect(r.status).toBe(200)
    expect(fake.tables.salon_bookings[0]).toMatchObject({ service_name: 'Маникюр', master_name: null })
  })
  it('неполный телефон: 400', async () => {
    expect((await post({ ...base, clientPhone: '+7 775 21' })).status).toBe(400)
  })
  it('в ответе GET есть список услуг салона для выпадающего списка', async () => {
    expect((await get()).services).toEqual(['Маникюр', 'Педикюр', 'Окрашивание'])
  })
})

// Находка основателя 28.12: две записи к одному мастеру на одно время сервер принимал.
describe('POST /api/planner/bookings: мастер занят', () => {
  const kz = (hm: string) => new Date(`2026-12-30T${hm}:00+05:00`).toISOString()
  const larisa15 = {
    id: 'x1', site_id: 's1', master_name: 'Лариса', service_name: 'Маникюр', client_name: 'Салтанат',
    starts_at: kz('15:00'), duration_minutes: null, status: 'confirmed',
  }
  beforeEach(() => {
    h.salonInfo = { ...ROSTER, serviceMinutes: { 'маникюр': 90 } } as typeof h.salonInfo
    fake.tables.salon_bookings = [{ ...larisa15 }]
  })

  it('пересечение с записью того же мастера: 409 master_busy с временем и клиентом, записи нет', async () => {
    const r = await post({ ...base, time: '16:00' })
    expect(r.status).toBe(409)
    expect(r.json.code).toBe('master_busy')
    expect(r.json.conflict).toMatchObject({ masterName: 'Лариса', clientName: 'Салтанат', start: '15:00', end: '16:30' })
    expect(r.json.error).toContain('15:00–16:30')
    expect(fake.tables.salon_bookings).toHaveLength(1)
  })
  it('стык после конца чужой записи: запись создана, длительность услуги сохранена', async () => {
    const r = await post({ ...base, time: '16:30' })
    expect(r.status).toBe(200)
    expect(fake.tables.salon_bookings[1]).toMatchObject({ master_name: 'Лариса', duration_minutes: 90 })
  })
  it('другой мастер в то же время: запись создана', async () => {
    const r = await post({ ...base, serviceName: 'Окрашивание', masterName: 'Павел', time: '15:00' })
    expect(r.status).toBe(200)
  })
  it('отменённая запись время не держит', async () => {
    fake.tables.salon_bookings[0].status = 'cancelled'
    expect((await post({ ...base, time: '15:00' })).status).toBe(200)
  })
  it('в ответе GET есть минуты услуг для формы', async () => {
    expect((await get()).serviceMinutes).toEqual({ 'маникюр': 90 })
  })
})
