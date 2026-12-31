import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена базы в памяти */
// Находка основателя 31.12.2026: заявка агента встала в расписание «Без мастера», а без мастера не
// работал и запрет двойной записи. Мастера определяет сервер по привязке «услуга → мастера», а где
// привязки нет, его выбирает сотрудник при подтверждении. Сомневаемся: заявку принимаем без мастера,
// пожелание клиента его словами видно сотруднику (ревью 31.12.2026). Настоящие исполнитель, проверка занятости и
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

const setSalon = (salon: unknown) => { db.tables.salon_sites[0].salon = salon }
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
  it('услуга названа не буква в букву: кто её делает, неизвестно, мастера нет', async () => {
    expect(await book(ASK, { service_name: 'Маникюр гель-лак' })).toMatchObject({ created: true, fact: { master: null } })
  })
  it('клиент от него отказался: заявка без мастера, отказ виден сотруднику, сам мастер не встанет', async () => {
    expect(await book(`${ASK}, только не к Татьяне`)).toMatchObject({ created: true, fact: { master: null } })
    expect(drafts()[0].notes).toContain('только не к Татьяне')
    expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
  })
  it('клиент его назвал, модель имени не передала, похожих услуг две: он и подставлен', async () => {
    expect(await book('Запишите к Татьяне на маникюр 15 января в 15:00')).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
    expect(drafts()[0].notes).toBeNull()
  })
})

describe('заявка агента: услугу делают несколько', () => {
  beforeEach(() => setSalon(TWO))
  it('свободны оба: заявка без мастера, модели сказано мастера не называть', async () => {
    const out = await book(ASK)
    expect(out).toMatchObject({ created: true, fact: { master: null } })
    expect(out.message).toMatch(/мастера выберет салон/i)
    expect(drafts()[0].master_name).toBeNull()
  })
  it('свободен ровно один: не подставлен, клиент его не выбирал', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
    expect(drafts()[0]).toMatchObject({ master_name: null, notes: null })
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
  it('отказались от одного: заявка без мастера, отказ в заметке', async () => {
    expect(await book(`${ASK}, только не к Татьяне`)).toMatchObject({ created: true, fact: { master: null } })
    expect(drafts()[0].notes).toContain('только не к Татьяне')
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

// Сценарии ревью 31.12.2026: сервер угадывал мастера по словам клиента и отказывал ему или ставил чужого.
describe('сомневаемся: заявка принята без мастера', () => {
  const PAIR = { ...TWO, masterCategories: [{ name: 'Маникюр', masters: ['Татьяна', 'Динара'] }, { name: 'Маникюр с покрытием', masters: ['Татьяна', 'Динара'] }] }
  const T0 = new Date('2026-12-31T11:40:00+05:00').getTime()
  const client = (text: string, min = 0) => ({ from: 'client' as const, text, at: T0 + min * 60_000 })
  const agent = (text: string, min = 0) => ({ from: 'agent' as const, text, at: T0 + min * 60_000 })
  const accepted = (out: any, note: string | null) => {
    expect(out).toMatchObject({ created: true, fact: { master: null } })
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBeNull()
    if (note === null) expect(drafts()[0].notes).toBeNull()
    else expect(drafts()[0].notes).toContain(note)
  }

  it.each(['любой', 'Любой мастер', 'любому', 'без разницы', 'не важно', 'мастер маникюра'])('«%s» это не имя: у одного исполнителя он, у двух выбирает сотрудник, заметки нет', async (master_name) => {
    const text = `Запишите к любому мастеру на маникюр 15 января в 15:00, без разницы, не важно`
    expect(await book(text, { master_name })).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
    expect(drafts()[0].notes).toBeNull()
    db.tables.ai_agent_booking_drafts = []
    setSalon(TWO)
    accepted(await book(text, { master_name }), null)
  })
  it('на вопрос «к кому» ответили «к любому»: заявка есть', async () => {
    setSalon(TWO)
    accepted(await book({ lines: [client(`${ASK}. ${CONTACTS}`), agent('К кому вас записать?'), client('Да к любому')] }, { master_name: 'любой' }), null)
  })
  it.each([['Таня', 'к Тане'], ['Татьяна', 'к Тане'], [undefined, 'к Тане'], ['Таня', 'к тане'], ['Татьяна', 'к тане']])('уменьшительное имя, модель передала %s, клиент «%s»: не отказ и не чужой мастер', async (master_name, said) => {
    setSalon(TWO)
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    accepted(await book(`Запишите ${said} на маникюр 15 января в 15:00`, { master_name }), said)
  })
  it('имени в салоне нет, исполнитель один: заявка есть, вместо названного никого не ставим', async () => {
    accepted(await book('Запишите к Саше на маникюр 15 января в 15:00', { master_name: 'Саша' }), 'к Саше')
    expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
  })
  it('но если единственный исполнитель занят, время занято', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    expect(await book('Запишите к Саше на маникюр 15 января в 15:00', { master_name: 'Саша' })).toMatchObject({ created: false, reason: 'busy' })
  })
  it('у услуги мастеров нет, назван незнакомый: пожелание не теряется', async () => {
    accepted(await book('Запишите к Саше на женскую стрижку 15 января в 15:00', { service_name: 'Женская стрижка', master_name: 'Саша' }), 'к Саше')
  })
  it('имя и телефон в пожелание не попадают, заметка короткая', async () => {
    await book('Запишите к Саше на маникюр 15 января в 15:00', { master_name: 'Саша' })
    expect(drafts()[0].notes).toBe('О мастере клиент написал: «Запишите к Саше на маникюр 15 января в 15:00.»')
  })
  it('своя заметка клиента остаётся рядом', async () => {
    await book('Запишите к Саше на маникюр 15 января в 15:00, у меня аллергия на гель', { master_name: 'Саша', notes: 'аллергия на гель' })
    expect(drafts()[0].notes).toMatch(/^аллергия на гель; О мастере клиент написал: «.+»$/)
  })
  it('«к мастеру Елене»: в салоне такой нет', async () => {
    accepted(await book('Запишите к мастеру Елене на маникюр 15 января в 15:00'), 'к мастеру Елене')
  })
  it.each(['К Татьяне больше не хочу', 'У Татьяны в прошлый раз не понравилось'])('«%s»: единственная исполнительница сама не встаёт', async (said) => {
    accepted(await book(`${ASK}. ${said}`), said)
  })
  it.each(['к Вам', 'к Новому году', 'к Маникюру', 'к Трём часам'])('«%s» это не имя мастера', async (said) => {
    expect(await book(`${ASK}. Хочу успеть ${said}`)).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
    expect(drafts()[0].notes).toBeNull()
  })

  it.each(['мужская стрижка', 'Стрижка'])('услуга названа «%s»: мастера похожих услуг не складываются', async (service_name) => {
    setSalon({ ...FOUNDER, services: [{ name: 'Стрижка мужская', duration: '60' }, { name: 'Стрижка женская', duration: '60' }], masterCategories: [{ name: 'Стрижка мужская', masters: ['Валера'] }, { name: 'Стрижка женская', masters: ['Татьяна'] }] })
    db.tables.salon_bookings = [booked('Валера', '15:00')]
    const text = 'Запишите на мужскую стрижку 15 января в 15:00'
    accepted(await book(text, { service_name }), null)
    expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required', masters: ['Татьяна', 'Валера'] })
    db.tables.ai_agent_booking_drafts = []
    expect(await book(text, { service_name: 'стрижка  мужская' })).toMatchObject({ created: false, reason: 'busy' })
  })

  it('«Маникюр» и «Маникюр с покрытием», модель не передала занятую Динару: к Татьяне не записываем', async () => {
    setSalon(PAIR)
    db.tables.salon_bookings = [booked('Динара', '15:00')]
    accepted(await book('Запишите к Динаре на маникюр 15 января в 15:00'), 'к Динаре')
  })
  it('клиентка-тёзка мастера: явный выбор не теряется', async () => {
    setSalon({ ...FOUNDER, masters: ['Татьяна Ким', 'Динара Ахметова'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна Ким', 'Динара Ахметова'] }] })
    const text = 'Меня зовут Динара, запишите к Динаре на маникюр 15 января в 15:00'
    const input = { master_name: 'Динара', customer_name: 'Динара' }
    expect(await book(text, input)).toMatchObject({ created: true, fact: { master: 'Динара Ахметова' } })
    db.tables.ai_agent_booking_drafts = []
    db.tables.salon_bookings = [booked('Динара Ахметова', '15:00')]
    expect(await book(text, input)).toMatchObject({ created: false, reason: 'busy' })
  })
  it.each([['Руслан', 'к Руслану'], ['Павел', 'к Павлу'], ['Игорь', 'к Игорю']])('%s в падеже («%s») узнан и без помощи модели', async (name, said) => {
    setSalon({ ...FOUNDER, masters: ['Татьяна', name], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна', name] }] })
    for (const master_name of [name, undefined]) {
      db.tables.ai_agent_booking_drafts = []
      expect(await book(`Запишите ${said} на педикюр 15 января в 15:00`, { service_name: 'Педикюр', master_name })).toMatchObject({ created: true, fact: { master: name } })
    }
  })
  it('две Динары: какая, решает сотрудник', async () => {
    setSalon({ ...FOUNDER, masters: ['Динара Ахметова', 'Динара Серик'], masterCategories: [{ name: 'Маникюр', masters: ['Динара Ахметова', 'Динара Серик'] }] })
    db.tables.salon_bookings = [booked('Динара Ахметова', '15:00')]
    accepted(await book('Запишите к Динаре на маникюр 15 января в 15:00', { master_name: 'Динара' }), 'к Динаре')
    db.tables.ai_agent_booking_drafts = []
    accepted(await book('Запишите к Динаре Ахметовой на маникюр 15 января в 15:00'), 'к Динаре Ахметовой')
  })
  it('«к другому мастеру» сказано о второй услуге: первая не уходит чужому и не отклонена', async () => {
    setSalon(TWO)
    const text = 'Запишите 15 января в 15:00 на маникюр к Татьяне, а в 16:00 на педикюр к другому мастеру'
    accepted(await book(text, { master_name: 'Татьяна' }), 'на маникюр к Татьяне')
    db.tables.ai_agent_booking_drafts = []
    setSalon(FOUNDER)
    accepted(await book(text, { master_name: 'Татьяна' }), 'на маникюр к Татьяне')
  })
  it.each([['Тогда без разницы, запишите', 'Татьяна'], ['Ладно, всё равно, давайте', undefined]])('отказался от единственного, потом «%s»: заявка есть, по кругу не гоняем', async (answer, master_name) => {
    accepted(await book({ lines: [client(`${ASK}, только не к Татьяне. ${CONTACTS}`), agent('Эту услугу делает Татьяна, записать вас к этому мастеру?'), client(answer)] }, { master_name }), 'не к Татьяне')
  })

  describe('отказ после созданной заявки', () => {
    const first = client(`Запишите к Татьяне на маникюр 15 января в 15:00. ${CONTACTS}`)
    const created = async () => {
      expect(await book({ lines: [first] }, { master_name: 'Татьяна' })).toMatchObject({ created: true, fact: { master: 'Татьяна' } })
      drafts()[0].created_at = new Date(T0 + 60_000).toISOString()
    }
    const THREE = { ...TWO, masterCategories: [{ name: 'Маникюр', masters: ['Татьяна', 'Динара', 'Валера'] }] }
    it.each([['трое', THREE], ['двое', TWO], ['одна', FOUNDER]])('услугу делают %s: прежний мастер из заявки ушёл, выбирает сотрудник', async (_n, salon) => {
      for (const text of ['Только не к Татьяне', 'Давайте лучше к другому мастеру']) {
        db.tables.ai_agent_booking_drafts = []
        setSalon(salon)
        await created()
        accepted(await book({ lines: [first, agent('Передала заявку.', 1), client(text, 2)] }), text)
        expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required' })
      }
    })
    it('потом выбрал другого: мастер в заявке, старое пожелание убрано', async () => {
      setSalon(TWO)
      await created()
      const lines = [first, client('Только не к Татьяне', 2)]
      await book({ lines })
      expect(await book({ lines: [...lines, client('Давайте к Динаре', 3)] }, { master_name: 'Динара' })).toMatchObject({ created: true, fact: { master: 'Динара' } })
      expect(drafts()).toHaveLength(1)
      expect(drafts()[0]).toMatchObject({ master_name: 'Динара', notes: null })
    })
    it('отказ был в первой просьбе, потом «спасибо»: мастер сам не возвращается', async () => {
      const refusal = client(`${ASK}, только не к Татьяне. ${CONTACTS}`)
      await book({ lines: [refusal] })
      drafts()[0].created_at = new Date(T0 + 60_000).toISOString()
      accepted(await book({ lines: [refusal, client('Спасибо', 2)] }), 'не к Татьяне')
    })
  })
})

describe('заявка агента: назван мастер, который услугу не делает', () => {
  it('заявки нет, модель знает, кто делает', async () => {
    const out = await book('Запишите к Валере на маникюр 15 января в 15:00', { master_name: 'Валера' })
    expect(out).toMatchObject({ created: false, reason: 'master', masters: ['Татьяна'] })
    expect(out.error).toContain('Валера')
    expect(out.error).toContain('Татьяна')
    expect(drafts()).toHaveLength(0)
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
    expect(reply('ru', ['Татьяна'])).toBe('Эту услугу делает Татьяна, записать вас к этому мастеру?')
    expect(reply('ru', ['Татьяна', 'Динара'])).toBe('Эту услугу делают Татьяна и Динара. К кому вас записать?')
    expect(reply('en', ['Татьяна'])).toContain('Татьяна')
  })
  it.each(['Татьяна', undefined, 'Валера'])('клиент согласился на предложенного, модель передала %s: по кругу не гоняем', async (master_name) => {
    const out = await book({ lines: [
      { from: 'client', text: `Запишите к Валере на маникюр 15 января в 15:00. ${CONTACTS}` },
      { from: 'agent', text: 'Эту услугу делает Татьяна, записать вас к этому мастеру?' },
      { from: 'client', text: 'Да' },
    ] }, { master_name })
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
    setSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна'] }] })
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
    setSalon(NO_MASTERS)
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
  it('салон админа, один из мастеров занят: второго не подставляем, он может этого не делать', async () => {
    setSalon(ADMIN)
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
  it('салон админа, заняты все: кто делает услугу, неизвестно, заявка есть', async () => {
    setSalon(ADMIN)
    db.tables.salon_bookings = [booked('Татьяна', '15:00'), booked('Динара', '15:00')]
    expect(await book(ASK)).toMatchObject({ created: true, fact: { master: null } })
  })
  it('салон админа, назван занятый мастер: отказ', async () => {
    setSalon(ADMIN)
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    expect(await book('Запишите к Татьяне на маникюр 15 января в 15:00', { master_name: 'Татьяна' })).toMatchObject({ created: false, reason: 'busy' })
  })
  it('салон админа, мастер не из списка: пожелание в заметке', async () => {
    setSalon(ADMIN)
    expect(await book('Запишите к Саше на маникюр 15 января в 15:00', { master_name: 'Саша' })).toMatchObject({ created: true, fact: { master: null } })
    expect(drafts()[0].notes).toContain('к Саше')
  })
  it('мастеров в салоне не заводили: названный остаётся в заявке, как раньше', async () => {
    setSalon(NO_MASTERS)
    expect(await book('Запишите к Саше на маникюр 15 января в 15:00', { master_name: 'Саша' })).toMatchObject({ created: true, fact: { master: 'Саша' } })
  })
  it('мастера заведены, привязки нет, мастер один: не подставляем', async () => {
    setSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [] })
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
    setSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна'] }] })
    seed()
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
    setSalon({ ...FOUNDER, masters: ['Татьяна'], masterCategories: [] })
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
    setSalon(TWO)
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
    setSalon(TWO)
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
  it('выбранный сотрудником занят: в заявке остаётся то, что было, а повтор клиента не отклонён и второй заявки не создаёт', async () => {
    setSalon(TWO)
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    for (const before of [null, 'Динара']) {
      seed({ service_name: 'Маникюр', master_name: before })
      expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна' })).toMatchObject({ code: 'master_busy' })
      expect(drafts()[0]).toMatchObject({ master_name: before, status: 'error' })
      expect(await book(ASK)).toMatchObject({ created: true, draftId: 'd1', fact: { master: before } })
      expect(drafts()).toHaveLength(1)
    }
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
  it('запись создана, а ссылка на неё не сохранилась: повтор привязывает её же, выбор другого мастера вторую не создаёт', async () => {
    setSalon(TWO)
    for (const masterName of [undefined, 'Динара']) {
      h.sent = []
      db.tables.salon_bookings = [booked('Татьяна', '15:00', { id: 'b1', source: 'ai_draft', conversation_id: 'cv', client_name: 'Алия' })]
      seed({ service_name: 'Маникюр', status: 'error', master_name: null })
      expect(await confirmBookingDraft(db, 'd1', { masterName })).toMatchObject({ ok: true, bookingId: 'b1' })
      expect(bookings()).toHaveLength(1)
      expect(drafts()[0]).toMatchObject({ booking_id: 'b1', master_name: 'Татьяна', status: 'confirmed' })
      expect(h.sent[0]).toContain('(Татьяна)')
    }
  })
  it.each([['отменена', { status: 'cancelled' }], ['дочки', { client_name: 'Дана' }], ['ручная', { source: 'manual' }], ['другого диалога', { conversation_id: 'c2' }]])('похожая запись, но %s: создаётся своя', async (_n, extra) => {
    setSalon(TWO)
    db.tables.salon_bookings = [booked('Татьяна', '15:00', { id: 'b1', source: 'ai_draft', conversation_id: 'cv', client_name: 'Алия', ...extra })]
    seed({ service_name: 'Маникюр' })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Динара' })).toMatchObject({ ok: true })
    expect(bookings()).toHaveLength(2)
  })
  it('пока сотрудник нажимал, клиент сменил мастера: заявка перечитана, пожелание не затёрто', async () => {
    setSalon(TWO)
    seed({ service_name: 'Маникюр', master_name: 'Татьяна' })
    const from = db.from
    let changed = false
    db.from = (t: string) => {
      if (t === 'salon_sites' && !changed) { changed = true; drafts()[0].master_name = 'Динара' }
      return from(t)
    }
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true })
    expect(bookings()).toHaveLength(1)
    expect(bookings()[0].master_name).toBe('Динара')
    expect(h.sent[0]).toContain('(Динара)')
  })
  it('пока сотрудник нажимал, клиент отказался от мастера: выбирает сотрудник', async () => {
    setSalon(TWO)
    seed({ service_name: 'Маникюр', master_name: 'Татьяна' })
    const from = db.from
    let changed = false
    db.from = (t: string) => {
      if (t === 'salon_sites' && !changed) { changed = true; drafts()[0].master_name = null }
      return from(t)
    }
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required' })
    nothingHappened()
  })
  it('салон без мастеров: подтверждается как раньше', async () => {
    setSalon(NO_MASTERS)
    seed()
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true })
    expect(bookings()[0].master_name).toBeNull()
  })
  it('салон админа: выбор из всех мастеров', async () => {
    setSalon(ADMIN)
    seed({ service_name: 'Маникюр' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ code: 'master_required', masters: ['Татьяна', 'Динара'] })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Динара' })).toMatchObject({ ok: true })
  })
  it('салон прочитать не удалось: записи «Без мастера» нет, заявка ждёт дальше', async () => {
    db.tables.salon_sites = []
    for (const master_name of [null, 'Татьяна']) {
      seed({ master_name })
      const r = await confirmBookingDraft(db, 'd1')
      expect(r.ok).toBe(false)
      expect(r.code).toBeUndefined()
      nothingHappened()
    }
  })
})

describe('промпт: кто какую услугу делает', () => {
  const block = async () => buildSalonBlock((await loadAgentSalonInfo(db, 's1'))!)
  it('привязка и услуги без мастера названы', async () => {
    const text = await block()
    expect(text).toContain('Кто какую услугу делает: Маникюр: Татьяна; Маникюр с покрытием: Татьяна; Педикюр: Валера.')
    expect(text).toMatch(/мастер не указан: Женская стрижка, Окрашивание\./)
  })
  it('имени из привязки нет среди мастеров: не предлагаем, как и сервер', async () => {
    setSalon({ ...FOUNDER, masterCategories: [{ name: 'Маникюр', masters: ['Татьяна', 'Динара'] }, { name: 'Педикюр', masters: ['Динара'] }] })
    const text = await block()
    expect(text).not.toContain('Динара')
    expect(text).toContain('Кто какую услугу делает: Маникюр: Татьяна.')
    expect(text).toMatch(/мастер не указан: .*Педикюр/)
  })
  it.each([['салон админа', ADMIN], ['без мастеров', NO_MASTERS], ['без привязки', { ...FOUNDER, masterCategories: [] }]])('%s: лишних строк нет', async (_n, salon) => {
    setSalon(salon)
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
