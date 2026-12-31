import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена базы в памяти */
// Находка основателя 31.12.2026: заявка агента встала в расписание «Без мастера», а без мастера не
// работал и запрет двойной записи. Мастера определяет сервер по привязке «услуга → мастера», а где
// привязки нет, его выбирает сотрудник при подтверждении. Настоящие исполнитель, проверка занятости и
// подтверждение; подменены база и отправка сообщений.
const h = vi.hoisted(() => ({ sent: [] as string[] }))
vi.mock('./channelSend', () => ({ sendIntoConversation: async (_db: unknown, _c: unknown, text: string) => { h.sent.push(text); return null } }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {} }))

import { buildBookingToolExecutor, confirmBookingDraft } from './bookingSend'
import { buildSalonBlock, loadAgentSalonInfo } from './salonContext'
import { honestReply } from './bookingReply'
import type { DialogWords } from './bookingGrounding'

const SERVICES = ['Маникюр', 'Маникюр с покрытием', 'Педикюр', 'Женская стрижка', 'Окрашивание']
// Салон основателя: у стрижки и окрашивания мастеров нет.
const FOUNDER = {
  name: 'Салон', services: SERVICES.map(name => ({ name, duration: '60' })), masters: ['Татьяна', 'Валера'],
  masterCategories: [{ name: 'Маникюр', masters: ['Татьяна'] }, { name: 'Маникюр с покрытием', masters: ['Татьяна'] }, { name: 'Педикюр', masters: ['Валера'] }],
}
const TWO = { ...FOUNDER, masters: ['Татьяна', 'Динара', 'Валера'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна', 'Динара'] }, { name: 'Педикюр', masters: ['Валера'] }] }
const ADMIN = { ...FOUNDER, masters: ['Татьяна', 'Динара'], masterCategories: [{ name: 'Ногти', masters: ['Татьяна'] }, { name: 'Волосы', masters: ['Динара'] }] }
const NO_MASTERS = { ...FOUNDER, masters: [], masterCategories: [] }

let db: any
const DAY = '2027-01-15'
const kz = (hm: string, day = DAY) => new Date(`${day}T${hm}:00+05:00`).toISOString()
const booked = (master: string | null, hm: string, extra: any = {}) => ({
  id: `b-${master}-${hm}`, site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: master, client_name: 'Салтанат',
  starts_at: kz(hm), duration_minutes: 60, status: 'confirmed', ...extra,
})
const drafts = () => db.tables.ai_agent_booking_drafts ?? []
const bookings = () => db.tables.salon_bookings ?? []

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-31T11:40:00+05:00') })
  h.sent = []
  const mem = new FakeDb()
  db = {
    tables: mem.tables,
    from: (t: string) => { const q: any = mem.from(t); q.lte = () => q; return q },
  }
  db.tables.salon_sites = [{ id: 's1', slug: 'salon', owner_profile_id: null, salon: FOUNDER }]
  db.tables.ai_agents = [{ id: 'a1', user_id: 'u1' }]
  db.tables.ai_agent_conversations = [{ id: 'cv', agent_id: 'a1', channel: 'telegram', external_thread_id: 'x', collected_name: null, collected_phone: null }]
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

const useSalon = (salon: unknown) => { db.tables.salon_sites[0].salon = salon }
const CONTACTS = 'Алия, 87773555177'
async function book(text: string | DialogWords, input: any = {}) {
  const words: DialogWords = typeof text === 'string' ? { lines: [{ from: 'client', text: `${text}. ${CONTACTS}` }] } : text
  const info = (await loadAgentSalonInfo(db, 's1'))!
  return await buildBookingToolExecutor(db, { id: 'a1' }, 'cv', info).execute({
    service_name: 'Маникюр', requested_date: DAY, requested_time: '15:00', customer_name: 'Алия', customer_phone: '87773555177', ...input,
  }, words) as any
}
const ASK = 'Запишите на маникюр 15 января в 15:00'

describe('заявка агента: услугу делает один мастер', () => {
  it('мастер подставлен, модель его видит', async () => {
    const out = await book(ASK)
    expect(out).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
    expect(out.message).toContain('мастер Татьяна')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBe('Татьяна')
  })
  it('он занят: заявки нет, исход busy с интервалом, другого мастера модели не советуем', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '14:30')]
    const out = await book(ASK)
    expect(out).toMatchObject({ created: false, outcome: 'not_created', reason: 'busy' })
    expect(out.error).toContain('14:30–15:30')
    expect(out.error).not.toContain('Салтанат')
    expect(out.error).not.toMatch(/друго\p{L}+ мастер/u)
    expect(drafts()).toHaveLength(0)
  })
  it('занят другой мастер: не мешает', async () => {
    db.tables.salon_bookings = [booked('Валера', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
  })
  it('услуга названа не буква в букву: мастер всё равно находится', async () => {
    expect(await book(ASK, { service_name: 'Маникюр гель-лак' })).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
  })
  it('клиент от него отказался: подменять молча нельзя', async () => {
    const out = await book(`${ASK}, только не к Татьяне`)
    expect(out).toMatchObject({ created: false, reason: 'master', masters: ['Татьяна'] })
    expect(drafts()).toHaveLength(0)
  })
})

describe('заявка агента: услугу делают несколько', () => {
  beforeEach(() => useSalon(TWO))
  it('свободны оба: заявка без мастера, модели сказано мастера не называть', async () => {
    const out = await book(ASK)
    expect(out).toMatchObject({ created: true, fact: { master: null } })
    expect(out.message).toMatch(/мастера выберет салон/i)
    expect(drafts()[0].master_name).toBeNull()
  })
  it('свободен ровно один: он и подставлен', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: 'Динара' } })
    expect(drafts()[0].master_name).toBe('Динара')
  })
  it('заняты все: заявки нет, названы оба интервала', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '14:30'), booked('Динара', '15:15'), booked('Валера', '09:00')]
    const out = await book(ASK)
    expect(out).toMatchObject({ created: false, reason: 'busy' })
    expect(out.error).toContain('Татьяна уже есть запись 14:30–15:30')
    expect(out.error).toContain('Динара уже есть запись 15:15–16:15')
    expect(out.error).not.toContain('Валера')
    expect(drafts()).toHaveLength(0)
  })
  it('отменённая запись время не занимает', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00', { status: 'cancelled' })]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
  it('назван занятый: предложен тот, кто делает услугу и свободен', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    const out = await book('Запишите к Татьяне на маникюр 15 января в 15:00', { master_name: 'Татьяна' })
    expect(out).toMatchObject({ created: false, reason: 'busy' })
    expect(out.error).toContain('Динара')
    expect(out.error).not.toContain('Валера')
  })
  it('назван в падеже: в заявке имя из списка салона, занятость проверена', async () => {
    const text = 'Запишите к Динаре на маникюр 15 января в 15:00'
    expect(await book(text, { master_name: 'Динаре' })).toMatchObject({ created: true, fact: { master: 'Динара' } })
    db.tables.ai_agent_booking_drafts = []
    db.tables.salon_bookings = [booked('Динара', '15:00')]
    expect(await book(text, { master_name: 'Динаре' })).toMatchObject({ created: false, reason: 'busy' })
  })
  it('отказались от одного, второй свободен: подставлен второй', async () => {
    expect(await book(`${ASK}, только не к Татьяне`)).toMatchObject({ created: true, fact: { master: 'Динара' } })
  })
  it('прочитать записи не удалось: заявка есть, мастера не угадываем', async () => {
    const from = db.from
    db.from = (t: string) => {
      const q = from(t)
      if (t === 'salon_bookings') q.neq = () => ({ gte: () => ({ lt: async () => ({ data: null, error: { message: 'db down' } }) }) })
      return q
    }
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
  it('повтор той же заявки: мастер, которого клиент назвал раньше, не сменён', async () => {
    await book('Запишите к Татьяне на маникюр 15 января в 15:00', { master_name: 'Татьяна' })
    db.tables.salon_bookings = [booked('Динара', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBe('Татьяна')
  })
})

it('после заявки клиент отказался от её мастера: в той же заявке другой', async () => {
  useSalon(TWO)
  await book('Запишите к Татьяне на маникюр 15 января в 15:00', { master_name: 'Татьяна' })
  expect(await book(`${ASK}, только не к Татьяне`)).toMatchObject({ created: true, fact: { master: 'Динара' } })
  expect(drafts()).toHaveLength(1)
  expect(drafts()[0].master_name).toBe('Динара')
})

describe('заявка агента: назван мастер, который услугу не делает', () => {
  it('заявки нет, модель знает, кто делает', async () => {
    const out = await book('Запишите к Валере на маникюр 15 января в 15:00', { master_name: 'Валера' })
    expect(out).toMatchObject({ created: false, reason: 'master', masters: ['Татьяна'] })
    expect(out.error).toContain('Валера')
    expect(out.error).toContain('Татьяна')
    expect(drafts()).toHaveLength(0)
  })
  it('мастера в салоне нет вовсе: то же', async () => {
    const out = await book('Запишите к Саше на маникюр 15 января в 15:00', { master_name: 'Саша' })
    expect(out).toMatchObject({ created: false, reason: 'master', masters: ['Татьяна'] })
  })
  it('модель передала мастером имя самой клиентки: это не выбор', async () => {
    expect(await book(ASK, { master_name: 'Алия' })).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
  })
  it('модель молчит: запасной ответ называет мастера, а не «напишите через пару минут»', () => {
    const words: DialogWords = { lines: [{ from: 'client', text: `Запишите к Валере на маникюр 15 января в 15:00. ${CONTACTS}` }] }
    const reply = (lang: 'ru' | 'en', masters: string[]) => honestReply(lang, {
      facts: { rows: [], services: SERVICES, masters: ['Татьяна', 'Валера'], loaded: true }, words,
      failures: [{ input: { service_name: 'Маникюр', customer_name: 'Алия' }, outcome: { created: false, outcome: 'not_created', reason: 'master', masters, message: '' } }],
    })
    expect(reply('ru', ['Татьяна'])).toBe('Эту услугу делает Татьяна. Записать вас к этому мастеру?')
    expect(reply('ru', ['Татьяна', 'Динара'])).toBe('Эту услугу делают Татьяна и Динара. К кому вас записать?')
    expect(reply('en', ['Татьяна'])).toContain('Татьяна')
  })
  it('клиент согласился на предложенного: заявка к нему', async () => {
    const out = await book({ lines: [
      { from: 'client', text: `Запишите к Валере на маникюр 15 января в 15:00. ${CONTACTS}` },
      { from: 'agent', text: 'Эту услугу делает Татьяна. Записать вас к этому мастеру?' },
      { from: 'client', text: 'Да' },
    ] }, { master_name: 'Татьяна' })
    expect(out).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
  })
})

// Решение основателя 31.12.2026: такую заявку принимаем, мастера выбирает сотрудник.
describe('заявка агента: у услуги мастеров нет', () => {
  const HAIR = 'Запишите на женскую стрижку 15 января в 15:00'
  it('принята без мастера', async () => {
    const out = await book(HAIR, { service_name: 'Женская стрижка' })
    expect(out).toMatchObject({ created: true, fact: { master: null } })
    expect(drafts()[0]).toMatchObject({ service_name: 'Женская стрижка', master_name: null, status: 'pending_approval' })
  })
  it('в салоне всего один мастер: всё равно не подставлен', async () => {
    useSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна'] }] })
    expect(await book(HAIR, { service_name: 'Женская стрижка' })).toMatchObject({ created: true, fact: { master: null } })
  })
  it('клиент сам назвал мастера салона: имя в заявке, занятость проверена', async () => {
    const text = 'Запишите к Татьяне на женскую стрижку 15 января в 15:00'
    const input = { service_name: 'Женская стрижка', master_name: 'Татьяна' }
    expect(await book(text, input)).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
    db.tables.ai_agent_booking_drafts = []
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    expect(await book(text, input)).toMatchObject({ created: false, reason: 'busy' })
  })
})

describe('заявка агента: привязки к услугам нет', () => {
  it('салон без мастеров: как раньше', async () => {
    useSalon(NO_MASTERS)
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
  it('салон админа, один из мастеров занят: второго не подставляем, он может этого не делать', async () => {
    useSalon(ADMIN)
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
  it('салон админа, заняты все: принимать некому', async () => {
    useSalon(ADMIN)
    db.tables.salon_bookings = [booked('Татьяна', '15:00'), booked('Динара', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: false, reason: 'busy' })
  })
  it('салон админа, мастер не из списка: пожелание остаётся, как раньше', async () => {
    useSalon(ADMIN)
    expect(await book('Запишите к Саше на маникюр 15 января в 15:00', { master_name: 'Саша' })).toMatchObject({ created: true, fact: { master: 'Саша' } })
  })
  it('мастера заведены, привязки нет, мастер один: не подставляем', async () => {
    useSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [] })
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
})

describe('подтверждение заявки', () => {
  const seed = (extra: any = {}) => {
    db.tables.ai_agent_booking_drafts = [{
      id: 'd1', agent_id: 'a1', site_id: 's1', conversation_id: 'cv', service_name: 'Женская стрижка', master_name: null, starts_at: kz('15:00'),
      duration_minutes: null, customer_name: 'Алия', customer_phone: '+77773555177', status: 'pending_approval', booking_id: null, ...extra,
    }]
  }
  const nothingHappened = (status = 'pending_approval') => {
    expect(bookings().filter((b: any) => b.source === 'ai_draft')).toHaveLength(0)
    expect(h.sent).toEqual([])
    expect(drafts()[0].status).toBe(status)
  }

  it('у услуги мастеров нет, мастер не выбран: master_required со списком, заявка ждёт дальше', async () => {
    seed()
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: false, code: 'master_required', masters: ['Татьяна', 'Валера'] })
    nothingHappened()
  })
  it('мастер в салоне один, услуга не привязана: всё равно выбирает сотрудник', async () => {
    useSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна'] }] })
    seed()
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
    useSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [] })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
    nothingHappened()
  })
  it('заявка была в ошибке: ошибка и остаётся', async () => {
    seed({ status: 'error', error_message: 'было занято' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required' })
    nothingHappened('error')
  })
  it('мастер выбран: он в записи, в заявке и в тексте клиенту', async () => {
    seed()
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'валера' })).toMatchObject({ ok: true })
    expect(bookings()).toHaveLength(1)
    expect(bookings()[0]).toMatchObject({ master_name: 'Валера', service_name: 'Женская стрижка', duration_minutes: 60, source: 'ai_draft' })
    expect(drafts()[0]).toMatchObject({ master_name: 'Валера', status: 'confirmed', booking_id: bookings()[0].id })
    expect(h.sent).toHaveLength(1)
    expect(h.sent[0]).toContain('Женская стрижка (Валера)')
  })
  it('старая заявка на услугу одного мастера: подставлен при подтверждении', async () => {
    seed({ service_name: 'Маникюр' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true })
    expect(bookings()[0].master_name).toBe('Татьяна')
    expect(drafts()[0].master_name).toBe('Татьяна')
    expect(h.sent[0]).toContain('(Татьяна)')
  })
  it('услугу делают двое: выбор обязателен и только из них', async () => {
    useSalon(TWO)
    seed({ service_name: 'Маникюр' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required', masters: ['Татьяна', 'Динара'] })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Валера' })).toMatchObject({ ok: false, code: 'master_not_for_service', masters: ['Татьяна', 'Динара'] })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Саша' })).toMatchObject({ ok: false, code: 'unknown_master' })
    nothingHappened()
  })
  it('мастер из заявки больше не делает услугу или ушёл: выбирает сотрудник', async () => {
    seed({ service_name: 'Маникюр', master_name: 'Валера' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
    seed({ service_name: 'Женская стрижка', master_name: 'Саша' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required' })
    nothingHappened()
  })
  it('сотрудник сменил мастера из заявки', async () => {
    useSalon(TWO)
    seed({ service_name: 'Маникюр', master_name: 'Татьяна' })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Динара' })).toMatchObject({ ok: true })
    expect(bookings()[0].master_name).toBe('Динара')
    expect(drafts()[0].master_name).toBe('Динара')
  })
  it('выбранный мастер занят: записи нет, можно выбрать другого и подтвердить', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    seed()
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна' })).toMatchObject({ ok: false, code: 'master_busy', conflict: { masterName: 'Татьяна' } })
    nothingHappened('error')
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Валера' })).toMatchObject({ ok: true })
    expect(drafts()[0]).toMatchObject({ master_name: 'Валера', status: 'confirmed' })
  })
  it('две заявки на одного мастера и время: вторая не подтверждается', async () => {
    seed({ service_name: 'Маникюр' })
    drafts().push({ ...drafts()[0], id: 'd2', customer_name: 'Дана' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true })
    expect(await confirmBookingDraft(db, 'd2')).toMatchObject({ ok: false, code: 'master_busy' })
    expect(bookings()).toHaveLength(1)
    expect(h.sent).toHaveLength(1)
  })
  it('двойное нажатие с разными мастерами: запись одна, мастер в ней и в заявке один', async () => {
    seed()
    const r = await Promise.all([confirmBookingDraft(db, 'd1', { masterName: 'Татьяна' }), confirmBookingDraft(db, 'd1', { masterName: 'Валера' })])
    expect(r.filter(x => x.ok)).toHaveLength(1)
    expect(r.find(x => !x.ok)?.error).toBe('draft already claimed')
    expect(bookings()).toHaveLength(1)
    expect(drafts()[0].master_name).toBe(bookings()[0].master_name)
    expect(h.sent).toHaveLength(1)
  })
  it('запись уже создана, повтор после сбоя: второй нет, мастер прежний', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00', { id: 'b1', source: 'ai_draft' })]
    seed({ status: 'error', booking_id: 'b1', master_name: 'Татьяна' })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Валера' })).toMatchObject({ ok: true, bookingId: 'b1' })
    expect(bookings()).toHaveLength(1)
    expect(drafts()[0].master_name).toBe('Татьяна')
    expect(h.sent[0]).toContain('(Татьяна)')
  })
  it('запись уже создана без мастера до этой правки: повтор мастера не требует', async () => {
    db.tables.salon_bookings = [booked(null, '15:00', { id: 'b1', source: 'ai_draft' })]
    seed({ status: 'error', booking_id: 'b1' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true, bookingId: 'b1' })
  })
  it('салон без мастеров: подтверждается как раньше', async () => {
    useSalon(NO_MASTERS)
    seed()
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true })
    expect(bookings()[0].master_name).toBeNull()
  })
  it('салон админа: выбор из всех мастеров', async () => {
    useSalon(ADMIN)
    seed({ service_name: 'Маникюр' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required', masters: ['Татьяна', 'Динара'] })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Динара' })).toMatchObject({ ok: true })
  })
  it('салон прочитать не удалось: записи «Без мастера» нет, заявка ждёт дальше', async () => {
    seed()
    db.tables.salon_sites = []
    const r = await confirmBookingDraft(db, 'd1')
    expect(r.ok).toBe(false)
    expect(r.code).toBeUndefined()
    nothingHappened()
  })
})

describe('промпт: кто какую услугу делает', () => {
  const block = async () => buildSalonBlock((await loadAgentSalonInfo(db, 's1'))!)
  it('привязка и услуги без мастера названы', async () => {
    const text = await block()
    expect(text).toContain('Кто какую услугу делает: Маникюр: Татьяна; Маникюр с покрытием: Татьяна; Педикюр: Валера.')
    expect(text).toMatch(/мастер не указан: Женская стрижка, Окрашивание\./)
  })
  it.each([['салон админа', ADMIN], ['без мастеров', NO_MASTERS], ['без привязки', { ...FOUNDER, masterCategories: [] }]])('%s: лишних строк нет', async (_n, salon) => {
    useSalon(salon)
    expect(await block()).not.toMatch(/Кто какую услугу|мастер не указан/)
  })
})

// № 62: 31.12.2026 в 11:40 клиент попросил «сегодня на 3 часа дня», агент ответил «это совсем скоро».
describe('время сегодня, которое ещё не прошло', () => {
  it('промпт велит его принимать, а отказывать только в прошедшем и занятом', async () => {
    const text = buildSalonBlock((await loadAgentSalonInfo(db, 's1'))!)
    expect(text).toContain('Сейчас: 2026-12-31 (четверг), 11:40')
    expect(text).toContain('Время сегодня позже 11:40')
    expect(text).toMatch(/не отговаривай/)
    expect(text).toMatch(/раньше 11:40 уже прошло/)
    expect(text).not.toContain('сначала уточни другое время')
  })
  it('сервер такую заявку принимает', async () => {
    const out = await book('Хочу женскую стрижку сегодня на 3 часа дня', { service_name: 'Женская стрижка', requested_date: '2026-12-31' })
    expect(out).toMatchObject({ created: true, fact: { startsAt: kz('15:00', '2026-12-31') } })
  })
  it('прошедшее сегодня не принимает', async () => {
    expect(await book('Хочу женскую стрижку сегодня в 10:00', { service_name: 'Женская стрижка', requested_date: '2026-12-31', requested_time: '10:00' }))
      .toMatchObject({ created: false, reason: 'past' })
  })
})
