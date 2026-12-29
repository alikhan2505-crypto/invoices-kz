import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

const h = vi.hoisted(() => ({ db: null as any, user: 'u1' as string | null, emails: {} as Record<string, string>, salonError: false }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => {
      if (t === 'salon_sites' && h.salonError) throw new Error('salon_sites is down')
      return h.db.from(t)
    },
    auth: {
      getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }),
      admin: { getUserById: async (id: string) => ({ data: { user: h.emails[id] ? { email: h.emails[id], email_confirmed_at: '2026-12-01T00:00:00Z' } : null }, error: null }) },
    },
  }),
}))

vi.mock('@/lib/aiAgent/trainingExit', () => ({ firstReviewDraftAt: async () => null }))

import { GET, POST } from './route'

const PRO = { plan: 'pro', plan_expires_at: new Date(Date.now() + 86_400_000).toISOString() }
const SALON = { name: 'Салон Динары', city: 'Алматы', address: '', phone: '+77763555177', workingHours: '10:00-20:00', services: [{ name: 'Маникюр', price: '6000' }, { name: 'Педикюр', price: '9000' }], masters: ['Лариса', 'Аида'] }
// Строка агента, как её отдаёт база: незаданные колонки со значениями по умолчанию.
const ROW = { name: 'Ассистент', tone: 'friendly', goal: 'answer_questions', collect_fields: ['name', 'phone'], business_description: '', is_enabled: false, launched_at: null, salon_site_id: null, status: 'training' }

let fake: FakeDb
const post = (body: Record<string, unknown>) => POST(new NextRequest('http://localhost/api/ai-agent/settings', { method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify(body) }))
const get = (qs = '') => GET(new NextRequest(`http://localhost/api/ai-agent/settings${qs}`, { headers: { authorization: 'Bearer t' } }))
const agents = () => fake.tables.ai_agents ?? []

beforeEach(() => {
  fake = new FakeDb()
  h.db = fake
  h.user = 'u1'
  h.salonError = false
  h.emails = { u1: 'test@x.kz', u2: 'client@x.kz' }
  vi.stubEnv('SALON_SELF_SERVE_ALLOW_EMAILS', 'test@x.kz')
  vi.stubEnv('SALON_SELF_SERVE_PUBLIC', '')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  fake.tables.profiles = [
    { id: 'u1', company_name: 'ИП Динара', phone: '87010000000', bin_iin: '1', ...PRO },
    { id: 'u2', company_name: 'ТОО Клиент', ...PRO },
  ]
  fake.tables.bank_accounts = [{ user_id: 'u2', iik: 'KZ2', bik: 'B2' }, { user_id: 'u1', iik: 'KZ1', bik: 'B1' }]
  fake.tables.salon_sites = [
    { id: 's-foreign', slug: 'foreign', owner_profile_id: 'u2', created_at: '000001', status: 'draft', crm_org_id: null, salon: { ...SALON, name: 'Чужой салон' } },
    { id: 's1', slug: 'dinara', owner_profile_id: 'u1', created_at: '000002', status: 'draft', crm_org_id: null, salon: SALON },
  ]
})
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks() })

describe('POST draft: доступ', () => {
  it('обычный Про: 403, агент не создан, даже когда салон открыт всем', async () => {
    h.user = 'u2'
    vi.stubEnv('SALON_SELF_SERVE_PUBLIC', '1')
    expect((await post({ draft: true, template: 'salon' })).status).toBe(403)
    expect(agents()).toHaveLength(0)
  })
  it('тестировщик без Про: 403', async () => {
    fake.tables.profiles[0].plan_expires_at = '2020-01-01T00:00:00Z'
    expect((await post({ draft: true, template: 'other' })).status).toBe(403)
  })
  it('незнакомый шаблон: 400', async () => {
    expect((await post({ draft: true, template: 'cafe' })).status).toBe(400)
    expect(agents()).toHaveLength(0)
  })
})

describe('POST draft: создание', () => {
  it('салон: выключенный черновик, свой салон найден сервером, сценарий записи добавлен', async () => {
    const res = await post({ draft: true, template: 'salon' })
    expect(res.status).toBe(200)
    expect(agents()[0]).toMatchObject({
      user_id: 'u1', name: 'Салон Динары', is_enabled: false, salon_site_id: 's1',
      goal: 'book_appointment', tone: 'friendly', collect_fields: ['name', 'phone'],
    })
    expect(fake.tables.ai_agent_flows).toHaveLength(1)
    expect(fake.tables.ai_agent_flows[0]).toMatchObject({ agent_id: agents()[0].id, is_start: true })
  })
  it('id чужого салона из браузера не принимается ни под каким именем', async () => {
    await post({ draft: true, template: 'salon', salon_site_id: 's-foreign', salonSiteId: 's-foreign', salonId: 's-foreign' })
    expect(agents()[0].salon_site_id).toBe('s1')
    fake.tables.salon_sites = fake.tables.salon_sites.filter((s) => s.id === 's-foreign')
    await post({ draft: true, template: 'salon', salon_site_id: 's-foreign' })
    expect(agents()[1].salon_site_id ?? null).toBeNull()
  })
  it('обычное сохранение тоже не принимает id салона', async () => {
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW }]
    const res = await post({ agentId: 'a1', name: 'X', tone: 'friendly', goal: 'answer_questions', collectFields: ['name'], salon_site_id: 's-foreign', salonSiteId: 's-foreign' })
    expect(res.status).toBe(200)
    expect(agents()[0].salon_site_id).toBeNull()
  })
  it('салона нет: агент собирает заявку, сценария записи нет', async () => {
    fake.tables.salon_sites = []
    await post({ draft: true, template: 'salon' })
    expect(agents()[0]).toMatchObject({ name: 'ИП Динара', goal: 'qualify_lead' })
    expect(agents()[0].salon_site_id ?? null).toBeNull()
    expect(fake.tables.ai_agent_flows ?? []).toHaveLength(0)
  })
  it('салон не прочитался: как «салона нет», ошибка в лог', async () => {
    h.salonError = true
    expect((await post({ draft: true, template: 'salon' })).status).toBe(200)
    expect(agents()[0]).toMatchObject({ goal: 'qualify_lead' })
    expect(console.error).toHaveBeenCalled()
  })
  it('магазин: салон не привязывается', async () => {
    await post({ draft: true, template: 'shop' })
    expect(agents()[0]).toMatchObject({ name: 'ИП Динара', goal: 'qualify_lead', collect_fields: ['name', 'phone', 'city'] })
    expect(agents()[0].salon_site_id ?? null).toBeNull()
  })
})

describe('POST draft с agentId: смена шаблона', () => {
  const draft = (over: Record<string, unknown> = {}) => { fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW, ...over }] }

  it('чужой агент: 404', async () => {
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u2', ...ROW }]
    expect((await post({ draft: true, agentId: 'a1', template: 'shop' })).status).toBe(404)
    expect(agents()[0].goal).toBe('answer_questions')
  })
  it('запущенный агент: 409, ничего не изменено', async () => {
    draft({ launched_at: '2026-12-01T00:00:00Z', is_enabled: true })
    expect((await post({ draft: true, agentId: 'a1', template: 'salon' })).status).toBe(409)
    expect(agents()[0]).toMatchObject({ goal: 'answer_questions', salon_site_id: null })
  })
  it('уже отвечает клиентам без launched_at: тоже 409', async () => {
    draft({ is_enabled: true })
    fake.tables.ai_agent_channel_connections = [{ agent_id: 'a1', channel: 'whatsapp', status: 'active' }]
    expect((await post({ draft: true, agentId: 'a1', template: 'shop' })).status).toBe(409)
  })
  it('на салон и обратно: привязка и сценарий появляются и снимаются, второй агент не создаётся', async () => {
    draft({ name: 'Моё имя', business_description: 'Мой текст' })
    expect((await post({ draft: true, agentId: 'a1', template: 'salon' })).status).toBe(200)
    expect(agents()[0]).toMatchObject({ salon_site_id: 's1', goal: 'book_appointment', name: 'Моё имя', business_description: 'Мой текст' })
    expect(fake.tables.ai_agent_flows).toHaveLength(1)
    await post({ draft: true, agentId: 'a1', template: 'services' })
    expect(agents()).toHaveLength(1)
    expect(agents()[0]).toMatchObject({ salon_site_id: null, goal: 'qualify_lead', tone: 'professional', name: 'Моё имя', business_description: 'Мой текст' })
    expect(fake.tables.ai_agent_flows).toHaveLength(0)
  })
  it('правленый сценарий записи при уходе с салона остаётся', async () => {
    draft()
    await post({ draft: true, agentId: 'a1', template: 'salon' })
    fake.tables.ai_agent_flows[0].name = 'Моя запись'
    await post({ draft: true, agentId: 'a1', template: 'shop' })
    expect(fake.tables.ai_agent_flows).toHaveLength(1)
  })
  it('с салона без планировщика на «Другое»: прошлый выбор присылает мастер', async () => {
    fake.tables.salon_sites = []
    draft()
    await post({ draft: true, agentId: 'a1', template: 'salon' })
    expect(agents()[0].goal).toBe('qualify_lead')
    await post({ draft: true, agentId: 'a1', template: 'other', from: 'cafe' })
    expect(agents()[0].goal).toBe('answer_questions')
    await post({ draft: true, agentId: 'a1', template: 'salon' })
    await post({ draft: true, agentId: 'a1', template: 'other', from: 'salon' })
    expect(agents()[0].goal).toBe('answer_questions')
  })
  it('салон привязали к заполненному черновику: старые часы уходят, остальное на месте', async () => {
    draft({ goal: 'qualify_lead', business_description: 'Телефон: +77010000000\nЧасы работы: 09:00-18:00\nМаникюр 8 000 ₸' })
    await post({ draft: true, agentId: 'a1', template: 'salon' })
    expect(agents()[0]).toMatchObject({ salon_site_id: 's1', business_description: 'Телефон: +77010000000\nМаникюр 8 000 ₸' })
  })
  it('в планировщике часов нет: часы из описания остаются', async () => {
    fake.tables.salon_sites[1].salon = { ...SALON, workingHours: ' ' }
    draft({ goal: 'qualify_lead', business_description: 'Часы работы: 09:00-18:00\nМаникюр' })
    await post({ draft: true, agentId: 'a1', template: 'salon' })
    expect(agents()[0]).toMatchObject({ salon_site_id: 's1', business_description: 'Часы работы: 09:00-18:00\nМаникюр' })
  })
  it('поменянное в расширенных настройках не затирается', async () => {
    draft({ goal: 'qualify_lead', tone: 'caring', collect_fields: ['name', 'phone', 'city', 'Размер'] })
    await post({ draft: true, agentId: 'a1', template: 'services' })
    expect(agents()[0]).toMatchObject({ tone: 'caring', collect_fields: ['name', 'phone', 'city', 'Размер'] })
  })
  it('сбой чтения салона не отвязывает уже связанный салон', async () => {
    draft({ goal: 'book_appointment', salon_site_id: 's1' })
    h.salonError = true
    expect((await post({ draft: true, agentId: 'a1', template: 'salon' })).status).toBe(200)
    expect(agents()[0]).toMatchObject({ salon_site_id: 's1', goal: 'book_appointment' })
  })
  it('без шаблона: 400', async () => {
    draft()
    expect((await post({ draft: true, agentId: 'a1' })).status).toBe(400)
  })
})

describe('GET: данные для мастера', () => {
  it('обычный Про: мастера нет, лишних данных нет', async () => {
    h.user = 'u2'
    fake.tables.ai_agents = [{ id: 'b1', user_id: 'u2', ...ROW, salon_site_id: 's-foreign' }]
    const json = await (await get('?agentId=b1')).json()
    expect(json.wizard).toBe(false)
    // Связан ли салон, знают и настройки обычного Про: совет про Kaspi Shop салону не нужен.
    expect(json.agent.salonLinked).toBe(true)
    expect(json.agent).not.toHaveProperty('template')
    expect(json).not.toHaveProperty('salon')
    expect(json).not.toHaveProperty('prefill')
  })
  it('без агента и ?new=1: флаг мастера', async () => {
    expect((await (await get()).json())).toMatchObject({ agent: null, wizard: true })
    expect((await (await get('?new=1')).json())).toMatchObject({ agent: null, wizard: true })
    h.user = 'u2'
    expect((await (await get('?new=1')).json()).wizard).toBe(false)
  })
  it('тестировщик: шаблон, свой салон и подстановка из профиля', async () => {
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW, goal: 'book_appointment', salon_site_id: 's1' }]
    const json = await (await get('?agentId=a1')).json()
    expect(json).toMatchObject({
      wizard: true,
      agent: { template: 'salon', salonLinked: true },
      salon: { name: 'Салон Динары', phone: '+77763555177', address: '', hours: '10:00-20:00', services: 2, masters: 2 },
      prefill: { companyName: 'ИП Динара', phone: '87010000000', requisites: 'ready' },
      salonReadFailed: false,
    })
  })
  it('адрес салона дополняется городом, если его там нет', async () => {
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW, salon_site_id: 's1' }]
    const address = async (a: string) => { fake.tables.salon_sites[1].salon = { ...SALON, address: a }; return (await (await get('?agentId=a1')).json()).salon.address }
    expect(await address('Абая 10')).toBe('Алматы, Абая 10')
    expect(await address('г. Алматы, Абая 10')).toBe('г. Алматы, Абая 10')
  })
  it('реквизиты: нет БИН это профиль, нет счёта это банки', async () => {
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW }]
    const requisites = async () => (await (await get('?agentId=a1')).json()).prefill.requisites
    expect(await requisites()).toBe('ready')
    fake.tables.bank_accounts[1].bik = ' '
    expect(await requisites()).toBe('bank')
    fake.tables.profiles[0].bin_iin = ''
    expect(await requisites()).toBe('company')
  })
  it('связанный салон не прочитался: это не «салон пуст»', async () => {
    h.salonError = true
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW, salon_site_id: 's1' }]
    expect(await (await get('?agentId=a1')).json()).toMatchObject({ agent: { salonLinked: true }, salon: null, salonReadFailed: true })
  })
  it('салон есть, но ещё не связан; реквизиты не заполнены', async () => {
    fake.tables.bank_accounts = []
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW }]
    const json = await (await get('?agentId=a1')).json()
    expect(json).toMatchObject({ agent: { template: 'other', salonLinked: false }, salon: { services: 2 }, prefill: { requisites: 'bank' } })
  })
  it('салон не прочитался: страница работает, салона нет', async () => {
    h.salonError = true
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', ...ROW }]
    const res = await get('?agentId=a1')
    expect(res.status).toBe(200)
    expect((await res.json()).salon).toBeNull()
  })
})
