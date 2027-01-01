import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена базы в памяти */
// Основатель прошёл запись клиентом 01.01.2027 (№ 70): имя и телефон агент просил по одному, дважды сообщал
// «заявка передана владельцу», занятое время называл «занятостью», а на «до этой записи можно?» придумал
// времена на завтра. Настоящие исполнитель, расчёт окон и подтверждение; подменены база и отправка.
const h = vi.hoisted(() => ({ sent: [] as string[] }))
vi.mock('./channelSend', () => ({ sendIntoConversation: async (_db: unknown, _c: unknown, text: string) => { h.sent.push(text); return null } }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {} }))

import { findFalseClaims, type BookingFact, type ClaimContext } from './bookingClaims'
import { BOOKING_TOOL_LINE, bookingFactsBlock, correctionPrompt, honestReply, MOVE_MESSAGE } from './bookingReply'
import { buildBookingToolExecutor, confirmBookingDraft, loadBookingFacts } from './bookingSend'
import { confirmedText, durationText, moneyText } from './bookingTexts'
import { buildSalonBlock, loadAgentSalonInfo } from './salonContext'

const COAT = 'Маникюр с покрытием'
const SALON = {
  name: 'Салон', services: [{ name: 'Маникюр', price: '6000', duration: '60' }, { name: COAT, price: '9000', duration: '90' }, { name: 'Педикюр', price: '8000', duration: '90' }],
  masters: ['Татьяна', 'Валера'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна'] }, { name: COAT, masters: ['Татьяна'] }, { name: 'Педикюр', masters: ['Валера'] }],
}
const TWO = { ...SALON, masters: ['Татьяна', 'Динара'], masterCategories: [{ name: COAT, masters: ['Татьяна', 'Динара'] }, { name: 'Маникюр', masters: ['Татьяна', 'Динара'] }] }
const DAY = '2027-01-01'
const NOW = new Date(`${DAY}T13:29:00+05:00`)
const kz = (hm: string, day = DAY) => new Date(`${day}T${hm}:00+05:00`).toISOString()
const booked = (hm: string, minutes = 90, master: string | null = 'Татьяна', day = DAY, extra: any = {}) => ({
  id: `b-${master}-${day}-${hm}`, site_id: 's1', conversation_id: null, service_name: COAT, master_name: master, client_name: 'Салтанат', starts_at: kz(hm, day), duration_minutes: minutes, status: 'confirmed', ...extra,
})

let db: any
const conv = () => db.tables.ai_agent_conversations[0]
const drafts = () => db.tables.ai_agent_booking_drafts ?? []
const setSalon = (salon: unknown) => { db.tables.salon_sites[0].salon = salon }
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: NOW })
  h.sent = []
  const mem = new FakeDb()
  db = { tables: mem.tables, from: (t: string) => { const q: any = mem.from(t); q.lte = () => q; return q } }
  db.tables.salon_sites = [{ id: 's1', slug: 'salon', owner_profile_id: null, salon: SALON }]
  db.tables.ai_agents = [{ id: 'a1', user_id: 'u1' }]
  db.tables.ai_agent_conversations = [{ id: 'cv', agent_id: 'a1', channel: 'telegram', external_thread_id: '77010000001', collected_name: null, collected_phone: null }]
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const client = (text: string, min = 0) => ({ from: 'client' as const, text, at: NOW.getTime() + min * 60_000 })
const agent = (text: string, min = 0) => ({ from: 'agent' as const, text, at: NOW.getTime() + min * 60_000 })
type Lines = (ReturnType<typeof client> | ReturnType<typeof agent>)[]
async function call(said: string | Lines, input: any = {}) {
  const info = (await loadAgentSalonInfo(db, 's1'))!
  const lines = typeof said === 'string' ? [client(said)] : said
  return await buildBookingToolExecutor(db, { id: 'a1' }, 'cv', info).execute({ service_name: COAT, requested_date: DAY, requested_time: '18:00', ...input }, { lines }) as any
}
const ASK = 'Сегодня на маникюр с покрытием на 18:00 есть место?'
const ME = { customer_name: 'Риана', customer_phone: '87778882225' }

describe('время проверяется до вопроса о контактах', () => {
  it('свободно: модели сказано это, имя и телефон одним сообщением, место не закреплено', async () => {
    const out = await call(ASK)
    expect(out).toMatchObject({ created: false, missing: ['customer_name', 'customer_phone'] })
    expect(out.message).toMatch(/сегодня в 18:00 сейчас свободно/i)
    expect(out.message).toMatch(/одним сообщением/)
    expect(out.message).toMatch(/не обещай/)
    expect(out.message).toContain('«Сегодня в 18:00 свободно. Маникюр с покрытием стоит 9 000 ₸, по времени 1,5 часа. Напишите ваше имя и номер телефона, и я отправлю заявку в салон.»')
  })
  it('известен телефон: просим только имя, номер не спрашиваем', async () => {
    conv().collected_phone = '+77778882225'
    const out = await call(ASK)
    expect(out.missing).toEqual(['customer_name'])
    expect(out.message).toContain('Напишите ваше имя, и я отправлю заявку в салон.')
    expect(out.message).toMatch(/телефон клиента уже есть/i)
  })
  it('известно имя: просим только телефон', async () => {
    conv().collected_name = 'Риана'
    const out = await call(ASK)
    expect(out.missing).toEqual(['customer_phone'])
    expect(out.message).toContain('Напишите ваш номер телефона, и я отправлю заявку в салон.')
  })
  it('имя известно по прошлой записи из этого чата: второй раз не спрашиваем, но только если запись для него же', async () => {
    conv().collected_phone = '+77778882225'
    db.tables.salon_bookings = [booked('15:00', 90, 'Татьяна', '2027-01-02', { conversation_id: 'cv', client_name: 'Риана' })]
    expect(await call('Спасибо! А можно ещё сегодня на маникюр с покрытием в 18:00?')).toMatchObject({ created: true, fact: { customerName: 'Риана' } })
    expect((await call('А можно ещё для мамы сегодня на маникюр с покрытием в 16:15?', { requested_time: '16:15' })).missing).toEqual(['customer_name'])
    db.tables.salon_bookings.push(booked('10:00', 90, 'Татьяна', '2027-01-03', { conversation_id: 'cv', client_name: 'Айгуль' }))
    db.tables.ai_agent_booking_drafts = []
    expect((await call('А можно ещё сегодня на маникюр с покрытием в 20:00?', { requested_time: '20:00' })).missing).toEqual(['customer_name'])
  })
  it('WhatsApp: телефон это номер чата', async () => {
    conv().channel = 'whatsapp'
    expect((await call(ASK)).missing).toEqual(['customer_name'])
  })
  it('занято: контакты не спрашиваем, сразу ближайшее время с обеих сторон', async () => {
    db.tables.salon_bookings = [booked('18:00')]
    const out = await call(ASK)
    expect(out).toMatchObject({ created: false, reason: 'busy', free: ['16:15', '19:45'] })
    expect(out.missing).toBeUndefined()
    expect(out.message).toContain('«Сегодня в 18:00, к сожалению, уже занято. Ближайшее свободное время: 16:15 или 19:45. Какое удобнее?»')
    expect(out.message).toContain('15:00')
    expect(out.message).not.toMatch(/Татьян|Салтанат/)
  })
  it('клиент сам просит 16:30: с перерывом не успеть, предлагаем 16:15', async () => {
    db.tables.salon_bookings = [booked('18:00')]
    const out = await call('Сегодня на маникюр с покрытием в 16:30', { requested_time: '16:30' })
    expect(out).toMatchObject({ reason: 'busy' })
    expect(out.free).toContain('16:15')
    expect(out.message).not.toMatch(/в 16:30, к сожалению, уже занято/)
  })
  it('перерыв 0 у салона: 16:30 свободно', async () => {
    setSalon({ ...SALON, breakMinutes: 0 })
    db.tables.salon_bookings = [booked('18:00')]
    expect((await call('Сегодня на маникюр с покрытием в 16:30', { requested_time: '16:30' })).message).toMatch(/16:30 сейчас свободно/)
  })
  it('мастеров двое, свободен второй: время свободно', async () => {
    setSalon(TWO)
    db.tables.salon_bookings = [booked('18:00')]
    expect((await call(ASK)).message).toMatch(/18:00 сейчас свободно/)
  })
  it('клиент просил этого мастера: он назван, и сказано, кто свободен', async () => {
    setSalon(TWO)
    db.tables.salon_bookings = [booked('18:00')]
    const out = await call('Запишите к Татьяне на маникюр с покрытием сегодня в 18:00', { master_name: 'Татьяна' })
    expect(out.reason).toBe('busy')
    expect(out.message).toMatch(/Татьяна/)
    expect(out.message).toMatch(/Динара/)
  })
  it('базу прочитать не вышло или мастера услуги неизвестны: «свободно» не говорим', async () => {
    setSalon({ ...SALON, masterCategories: [] })
    expect((await call(ASK)).message).not.toMatch(/сейчас свободно|свободно\./)
    setSalon(SALON)
    const from = db.from
    db.from = (t: string) => {
      if (t !== 'salon_bookings') return from(t)
      const q: any = { then: (r: any) => Promise.resolve({ data: null, error: { message: 'down' } }).then(r) }
      for (const m of ['select', 'eq', 'neq', 'gte', 'lt', 'lte', 'order', 'limit']) q[m] = () => q
      return q
    }
    expect((await call(ASK)).message).not.toMatch(/сейчас свободно|свободно\./)
  })
  it('в часы работы: время свободно, заявка создаётся', async () => {
    setSalon({ ...SALON, workingHours: 'Пн–Сб 10:00–20:00' })
    expect((await call(ASK)).message).toMatch(/18:00 сейчас свободно/)
    expect(await call(ASK + ' Риана, 87778882225', ME)).toMatchObject({ created: true })
    // Ровно к закрытию можно, на 15 минут позже уже нет.
    expect((await call('Сегодня на маникюр с покрытием в 18:30', { requested_time: '18:30' })).message).toMatch(/18:30 сейчас свободно/)
    expect(await call('Сегодня на маникюр с покрытием в 18:45', { requested_time: '18:45' })).toMatchObject({ reason: 'closed', free: ['17:30', '18:30'] })
  })
  it('вне часов работы: заявки нет, предложено время в часы работы', async () => {
    setSalon({ ...SALON, workingHours: 'Пн–Сб 10:00–19:00' })
    const out = await call(ASK)
    expect(out).toMatchObject({ created: false, reason: 'closed', free: ['16:30', '17:30'] })
    expect(out.message).toContain('10:00–19:00')
  })
  it('время не названо: инструмент отдаёт свободное время этого дня', async () => {
    db.tables.salon_bookings = [booked('18:00')]
    const out = await call([client(ASK), agent('Сегодня в 18:00 уже занято. Могу предложить 16:15 или 19:45. Какое удобнее?'), client('А до этой записи можно?')], { requested_time: undefined })
    expect(out.missing).toContain('requested_time')
    expect(out.message).toContain('13:30–16:15, с 19:45')
    expect(out.message).toContain('16:15 или 19:45, ещё раньше 15:00')
  })
  it('время не названо, часов и записей нет: времена не придумываем', async () => {
    const out = await call('Хочу сегодня на маникюр с покрытием', { requested_time: undefined })
    expect(out.message).toMatch(/спроси, какое время удобно/i)
    expect(out.message).not.toMatch(/\d\d:\d\d–/)
  })
})

describe('заявка создана', () => {
  const made = () => call(`${ASK} Риана, 87778882225`, ME)
  it('образец ответа: имя, услуга, сегодня, цена, салон напишет сюда; контакты больше не спрашивать', async () => {
    const out = await made()
    expect(out.created).toBe(true)
    expect(out.message).toContain('«Риана, спасибо! Маникюр с покрытием сегодня в 18:00, 9 000 ₸. Салон подтвердит время, и я сразу напишу вам сюда.»')
    expect(out.message).toMatch(/не спрашивай/)
  })
  it.each([['website', /ответ придёт в этот чат/], ['api', /Салон подтвердит время\.»/]])('канал %s: обещаем только то, что придёт', async (channel, text) => {
    conv().channel = channel
    const { message } = await made()
    expect(message).toMatch(text)
    expect(message).not.toContain('сразу напишу')
  })
  it('инструмент вызван снова («87…» следом): заявка одна, пересказывать её не надо', async () => {
    await made()
    const out = await call([client(ASK), client('Риана'), client('87778882225', 1)], ME)
    expect(drafts()).toHaveLength(1)
    expect(out.message).toMatch(/уже (?:есть|отправлена)/)
    expect(out.message).toMatch(/не пересказывай/)
  })
})

describe('слово «владелец» клиенту и модели не уходит', () => {
  const row = (state: BookingFact['state'], extra: Partial<BookingFact> = {}): BookingFact => ({ service: COAT, master: null, startsAt: kz('18:00'), customerName: 'Риана', state, ...extra })
  const facts = (...rows: BookingFact[]) => ({ rows, services: [COAT], loaded: true })
  const NO = /владел|owner/i
  it('правила, факты, исправления, запасные слова', () => {
    const states = (['pending', 'confirmed', 'rejected', 'cancelled'] as const).map(s => row(s, { moved: true }))
    const words = { lines: [client(ASK)] }
    for (const text of [
      BOOKING_TOOL_LINE, MOVE_MESSAGE, bookingFactsBlock(facts(...states)), correctionPrompt(facts(...states), ['Вы записаны'], [], { change: false, open: true, own: true }), correctionPrompt(facts(), [], [], { change: true, open: false }),
      ...(['ru', 'en'] as const).flatMap(l => [honestReply(l, { facts: facts(row('pending')), words }), honestReply(l, { facts: facts(row('confirmed')), words }), honestReply(l, { facts: facts(), words })]),
    ]) expect(text).not.toMatch(NO)
  })
  it('ответы инструмента', async () => {
    db.tables.salon_bookings = [booked('15:00')]
    for (const out of [await call(ASK), await call(ASK, { requested_time: '15:00' }), await call(`${ASK} Риана, 87778882225`, ME)]) expect(JSON.stringify(out)).not.toMatch(NO)
  })
})

describe('сообщение о подтверждении', () => {
  const o = { service: COAT, startsAt: kz('16:00'), now: NOW.getTime() }
  it.each([
    [{ ...o, name: 'Габит', master: 'Татьяна' }, 'Габит, вы записаны! 😊 Маникюр с покрытием, сегодня, 1 января, в 16:00. Ваш мастер Татьяна будет вас ждать.'],
    [{ ...o, name: 'Габит', master: null }, 'Габит, вы записаны! 😊 Маникюр с покрытием, сегодня, 1 января, в 16:00. Ждём вас!'],
    [{ ...o, name: null, master: 'Татьяна' }, 'Вы записаны! 😊 Маникюр с покрытием, сегодня, 1 января, в 16:00. Ваш мастер Татьяна будет вас ждать.'],
    [{ ...o, name: 'Габит', master: null, startsAt: kz('16:00', '2027-01-02') }, 'Габит, вы записаны! 😊 Маникюр с покрытием, завтра, 2 января, в 16:00. Ждём вас!'],
    [{ ...o, name: 'Габит', master: null, startsAt: kz('16:00', '2027-01-08') }, 'Габит, вы записаны! 😊 Маникюр с покрытием, 8 января, в 16:00. Ждём вас!'],
  ])('%#', (input, text) => expect(confirmedText(input)).toBe(text))
  it('уходит клиенту с мастером, которого выбрал сотрудник', async () => {
    await call(`${ASK} Риана, 87778882225`, ME)
    expect(await confirmBookingDraft(db, drafts()[0].id, { masterName: 'Татьяна' })).toMatchObject({ ok: true })
    expect(h.sent).toEqual(['Риана, вы записаны! 😊 Маникюр с покрытием, сегодня, 1 января, в 18:00. Ваш мастер Татьяна будет вас ждать.'])
  })
  it('записывали другого человека: к собеседнику его именем не обращаемся', async () => {
    conv().collected_name = 'Риана'
    await call('Запишите дочку Дану на маникюр с покрытием сегодня в 18:00, 87778882225', { customer_name: 'Дана', customer_phone: '87778882225' })
    await confirmBookingDraft(db, drafts()[0].id, { masterName: 'Татьяна' })
    expect(h.sent[0]).toBe('Запись подтверждена! 😊 Дана: маникюр с покрытием, сегодня, 1 января, в 18:00. Мастер Татьяна будет ждать.')
  })
  it('после него Татьяна не просьба клиента, а время визита не его выбор', async () => {
    const lines = [client(ASK, -60), agent(confirmedText({ ...o, name: 'Риана', master: 'Татьяна' }), -30), client('Спасибо! И ещё на маникюр завтра в 12:00', 0)]
    Object.assign(conv(), { collected_phone: '+77778882225', collected_name: 'Риана' })
    expect(await call(lines, { service_name: 'Маникюр', requested_date: '2027-01-02', requested_time: '12:00', master_name: 'Татьяна' })).toMatchObject({ created: true, fact: { master: null } })
    expect(drafts()[0].notes).not.toContain('Агент предлагал')
    // Час прошлого визита без слов клиента не берётся.
    const again = await call([...lines.slice(0, 2), client('Спасибо! Хочу ещё педикюр завтра')], { service_name: 'Педикюр', requested_date: '2027-01-02', requested_time: '16:00' })
    expect(again.missing).toContain('requested_time')
  })
})

describe('проверка слов ответа', () => {
  const row: BookingFact = { service: COAT, master: null, startsAt: kz('18:00'), customerName: 'Риана', state: 'pending' }
  const ctx = (rows: BookingFact[], extra: Partial<ClaimContext> = {}): ClaimContext => ({ facts: { rows, services: ['Маникюр', COAT], masters: ['Татьяна'], loaded: true }, aboutBooking: true, newRequestOpen: false, now: NOW.getTime(), ...extra })
  const lies = (text: string, c: ClaimContext) => findFalseClaims(text, c).map(x => x.text)
  const open = ctx([], { strict: true, newRequestOpen: true, client: [ASK] })
  const waiting = ctx([row])

  it.each([
    'Привет! 😊 Сегодня в 18:00 свободно. Маникюр с покрытием стоит 9 000 ₸, по времени 1,5 часа. Напишите ваше имя и номер телефона, и я отправлю заявку в салон.',
    'Сегодня в 18:00 свободно. Напишите ваше имя, и я отправлю заявку в салон.',
    'Сегодня в 18:00, к сожалению, уже занято. Ближайшее свободное время: 16:15 или 19:45. Какое удобнее?',
    'Сегодня в 18:00, к сожалению, уже занято. Могу записать вас сегодня на 16:15 или на 19:45. Какое время удобнее?',
    'Да, сегодня до 18:00 свободно. Могу записать вас на 15:00 или на 16:15. Какое время удобнее?',
    'Да, сегодня можно в 15:00 или в 16:15. Какое время вам подходит?',
  ])('до заявки честно: %s', text => expect(lies(text, open)).toEqual([]))
  it.each([
    'Риана, спасибо! Маникюр с покрытием сегодня в 18:00, 9 000 ₸. Салон подтвердит время, и я сразу напишу вам сюда.',
    'Риана, спасибо! Салон подтвердит время, ответ придёт в этот чат: загляните сюда чуть позже.',
    'Салон подтвердит время.',
  ])('заявка ждёт: «%s» правда, а без заявки нет', text => {
    expect(lies(text, waiting)).toEqual([])
    expect(lies(text, open)).not.toEqual([])
  })
  // 01.01.2027: «Он свяжется с вами в ближайшее время для подтверждения. До встречи!» ушло, пока заявка ждала.
  it.each(['До встречи!', 'Ждём вас!', 'Ждём вас в салоне!', 'Увидимся!', 'Ваш мастер Татьяна будет вас ждать.', 'Вас будет ждать Татьяна.', 'Риана, вы записаны!', 'Место за вами закреплено.'])('до подтверждения нельзя, после можно: %s', text => {
    expect(lies(text, waiting)).toEqual([text])
    expect(lies(text, ctx([{ ...row, master: 'Татьяна', state: 'confirmed' }]))).toEqual([])
  })
  it('условие и порядок остаются: «если салон подтвердит, ждём вас»', () => {
    expect(lies('Как только салон подтвердит, ждём вас.', waiting)).toEqual([])
  })
})

describe('слова клиента для сотрудника', () => {
  const old = [client('А стрижка есть?', -1500), client('сегодня на 3 часа дня.', -1499), client('пострайтесь записать пожалуйста.', -1498)]
  const settled = (extra: any = {}) => {
    db.tables.ai_agent_booking_drafts = [{ id: 'd0', conversation_id: 'cv', site_id: 's1', agent_id: 'a1', service_name: 'Маникюр', master_name: null, starts_at: kz('15:00', '2026-12-31'), customer_name: 'Алия', customer_phone: '1', status: 'confirmed', booking_id: null, created_at: client('', -1497).at && new Date(client('', -1497).at).toISOString(), ...extra }]
  }
  const notes = () => drafts()[drafts().length - 1].notes
  const make = (...lines: Lines) => call([...old, ...lines], ME)
  it('прежний, уже решённый разговор и строки с одним именем или телефоном не попадают', async () => {
    settled()
    expect((await make(client(ASK, -3), client('Риана', -2), client('87778882225', -1))).created).toBe(true)
    expect(notes()).toBe(`Клиент писал: «${ASK}»`)
  })
  it.each(['rejected', 'confirmed'])('решённая заявка (%s) на давно прошедший день тоже отделяет', async status => {
    settled({ status, starts_at: kz('15:00', '2026-12-29') })
    await make(client(`${ASK} Риана 8 777 888 22 25`))
    expect(notes()).not.toContain('стрижка')
  })
  it('ждущая заявка разговор не закрывает', async () => {
    settled({ status: 'pending_approval' })
    await make(client(`${ASK} Риана, 87778882225`))
    expect(notes()).toContain('стрижка')
  })
  it('мастер, аллергия, другой номер и имя тёзки мастера остаются', async () => {
    settled()
    await make(client(ASK, -6), client('Риана, 8 (777) 888-22-25', -5), client('у меня аллергия на акрил', -4), client('Риана, можно к Татьяне', -3), client('87010000000 это мамин', -2))
    expect(notes()).toBe(`Клиент писал: «${ASK} / у меня аллергия на акрил / Риана, можно к Татьяне / 87010000000 это мамин»`)
    db.tables.ai_agent_booking_drafts = []
    await call([client(ASK, -3), client('Татьяна', -2), client('87778882225', -1)], { customer_name: 'Татьяна', customer_phone: '87778882225' })
    expect(notes()).toContain('/ Татьяна»')
  })
  it('кроме имени и телефона ничего нет: слов нет вовсе, прежние не стираются', async () => {
    settled()
    conv().collected_phone = '+77778882225'
    await call([client(ASK, -1600), agent('Сегодня в 18:00 свободно. Как вас зовут?', -1), client('Риана')], ME)
    expect(notes()).toBeNull()
  })
  it('факты помнят, когда решена последняя заявка', async () => {
    settled({ starts_at: kz('15:00', '2026-12-20') })
    const facts = await loadBookingFacts(db, 'cv')
    expect(facts.rows).toEqual([])
    expect(facts.settledAt).toBe(client('', -1497).at)
  })
})

describe('блок салона', () => {
  const block = async (hours?: string) => {
    const info = (await loadAgentSalonInfo(db, 's1'))!
    return buildSalonBlock({ ...info, ...(hours ? { hoursText: hours } : {}) })
  }
  it('цены и длительность как говорят люди', async () => {
    expect(await block()).toContain('Маникюр с покрытием: 9 000 ₸, 1,5 часа')
    expect([30, 45, 60, 75, 90, 120, 150, 300, 21].map(durationText)).toEqual(['30 минут', '45 минут', '1 час', '1 час 15 минут', '1,5 часа', '2 часа', '2,5 часа', '5 часов', '21 минута'])
    expect([moneyText('9000'), moneyText('15000'), moneyText('800')]).toEqual(['9 000 ₸', '15 000 ₸', '800 ₸'])
  })
  it('свободное время сегодня и завтра посчитано кодом', async () => {
    db.tables.salon_bookings = [booked('18:00')]
    const text = await block()
    expect(text).toMatch(/сегодня[^\n]*13:30–16:15, с 19:45; ближе всего к занятому 16:15 или 19:45, ещё раньше 15:00/)
    expect(text).toMatch(/завтра[^\n]*время не называй/)
  })
  it('часы работы берутся из описания агента, если у салона их нет', async () => {
    expect(await block('10:00–20:00')).toMatch(/завтра[^\n]*10:00–18:30/)
  })
  // Прежде в промпт попадали только записи, которые ещё не начались.
  it('запись, которая уже идёт, видна и время занимает; законченная нет', async () => {
    db.tables.salon_bookings = [booked('13:00'), booked('09:00', 60)]
    const text = await block()
    expect(text).toContain('13:00–14:30 (Татьяна)')
    expect(text).not.toContain('09:00–10:00')
    expect(text).toMatch(/сегодня[^\n]*с 14:45/)
  })
  it('записей больше пятидесяти: окна считаются по всем', async () => {
    db.tables.salon_bookings = [...Array.from({ length: 60 }, (_, i) => booked(`${String(10 + (i % 10)).padStart(2, '0')}:00`, 60, `Мастер ${i}`)), booked('18:00')]
    expect(await block()).toMatch(/сегодня[^\n]*13:30–16:15/)
  })
})
