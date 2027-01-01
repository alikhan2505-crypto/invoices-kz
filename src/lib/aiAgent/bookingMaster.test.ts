import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена базы в памяти */
// Находка основателя 31.12.2026: заявка агента встала в расписание «Без мастера», а без мастера не
// работал и запрет двойной записи. Мастер в заявке есть, только если клиент ясно назвал его сам, иначе его
// выбирает сотрудник при подтверждении и видит последние слова клиента. Настоящие исполнитель, проверка занятости и
// подтверждение; подменены база и отправка сообщений.
const h = vi.hoisted(() => ({ sent: [] as string[], notified: 0 }))
vi.mock('./channelSend', () => ({ sendIntoConversation: async (_db: unknown, _c: unknown, text: string) => { h.sent.push(text); return null } }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => { h.notified++ } }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {} }))

import { buildBookingToolExecutor, confirmBookingDraft } from './bookingSend'
import { buildSalonBlock, loadAgentSalonInfo } from './salonContext'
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

const T0 = new Date('2026-12-31T11:40:00+05:00').getTime()
const client = (text: string, min = 0) => ({ from: 'client' as const, text, at: T0 + min * 60_000 })
const agent = (text: string, min = 0) => ({ from: 'agent' as const, text, at: T0 + min * 60_000 })
const clear = () => { db.tables.ai_agent_booking_drafts = [] }
// Итог любого неясного диалога: заявка принята, мастера нет, слова клиента сотрудник видит до подтверждения.
const toStaff = (out: any, ...said: string[]) => {
  expect(out).toMatchObject({ created: true, fact: { master: null } })
  expect(drafts()).toHaveLength(1)
  expect(drafts()[0].master_name).toBeNull()
  for (const words of said) expect(drafts()[0].notes).toContain(words)
}
const toMaster = (out: any, master: string) => {
  expect(out).toMatchObject({ created: true, fact: { master } })
  expect(drafts()).toHaveLength(1)
  expect(drafts()[0].master_name).toBe(master)
}
const PAIR = { ...TWO, masterCategories: [{ name: 'Маникюр', masters: ['Татьяна', 'Динара'] }, { name: 'Маникюр с покрытием', masters: ['Татьяна', 'Динара'] }] }
const UNLINKED = { ...FOUNDER, masters: ['Татьяна', 'Динара'], masterCategories: [] }

describe('заявка агента: услугу делает один мастер', () => {
  it('клиент мастера не называл: сервер его не ставит, выбирает сотрудник, модели имя не дано', async () => {
    const out = await book(ASK)
    toStaff(out, ASK)
    expect(out.message).toMatch(/мастера выберет салон/i)
    expect(out.message).not.toContain('Татьяна')
    expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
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
    toStaff(await book(ASK))
  })
  it.each(['Татьяна', 'Татьяне'])('клиент назвал его сам (модель передала %s): он в заявке', async (master_name) => {
    toMaster(await book('Запишите к Татьяне на маникюр 15 января в 15:00', { master_name }), 'Татьяна')
    expect(drafts()[0].notes).toContain('Запишите к Татьяне')
    expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ ok: true })
    expect(h.sent[0]).toContain('Ваш мастер Татьяна будет вас ждать.')
  })
  it('модель передала мастером имя самой клиентки: это не выбор', async () => {
    toStaff(await book(ASK, { master_name: 'Алия' }))
  })
})

describe('заявка агента: услугу делают несколько', () => {
  beforeEach(() => setSalon(TWO))
  it('свободны оба или один: заявка без мастера', async () => {
    toStaff(await book(ASK))
    clear()
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    toStaff(await book(ASK))
  })
  it('заняты все: заявки нет, названы оба интервала; отменённая запись время не занимает', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '14:30'), booked('Динара', '15:15'), booked('Валера', '09:00')]
    const out = await book(ASK)
    expect(out).toMatchObject({ created: false, reason: 'busy' })
    expect(out.error).toContain('Татьяна уже есть запись 14:30–15:30')
    expect(out.error).toContain('Динара уже есть запись 15:15–16:15')
    expect(out.error).not.toContain('Валера')
    expect(drafts()).toHaveLength(0)
    db.tables.salon_bookings[0].status = 'cancelled'
    toStaff(await book(ASK))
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
    toMaster(await book(text, { master_name: 'Динаре' }), 'Динара')
    clear()
    db.tables.salon_bookings = [booked('Динара', '15:00')]
    expect(await book(text, { master_name: 'Динаре' })).toMatchObject({ created: false, reason: 'busy' })
  })
  it('по-казахски просят прямо: мастер стоит', async () => {
    toMaster(await book('15 қаңтар сағат 15:00-ге маникюрге Динараға жазыңыз', { master_name: 'Динара' }), 'Динара')
  })
  it('прочитать записи не удалось: заявка есть, мастера не угадываем', async () => {
    const from = db.from
    db.from = (t: string) => {
      const q = from(t)
      if (t === 'salon_bookings') {
        const down: any = { then: (ok: any) => Promise.resolve({ data: null, error: { message: 'db down' } }).then(ok) }
        for (const m of ['gte', 'lt', 'lte', 'order', 'limit']) down[m] = () => down
        q.neq = () => down
      }
      return q
    }
    toStaff(await book(ASK))
  })
})

// Находки трёх проверок 31.12.2026: сервер ставил мастера, которого клиент не просил или от которого отказался.
describe('сомневаемся: заявка без мастера, слова клиента у сотрудника', () => {
  it.each([
    'Только не к Татьяне', 'К Татьяне не хочу', 'Татьяну не надо', 'Без Татьяны, она не подходит', 'Кроме мастера Татьяны', 'К Татьяне ни за что!', 'к Татьяне ни в коем случае', 'К Татьяне больше никогда',
    'У Татьяны в прошлый раз не понравилось', 'К кому-нибудь другому', 'К другой девушке', 'Давайте к другому мастеру', 'not Татьяна please', "I don't want Татьяна",
    'Татьянаға емес', 'Тек Татьяна емес', 'Татьянадан басқа', 'Татьянаға барғым келмейді', 'Татьяна керек емес', 'Татьянаға жазбаңыз', 'Татьянаға бармаймын', 'Татьянаға барғым жоқ', 'Татьянаны қаламаймын', 'Басқа біреуге', 'Басқа шеберге',
  ])('отказ: «%s»', async (said) => {
    for (const salon of [FOUNDER, TWO, UNLINKED]) for (const master_name of [undefined, 'Татьяна']) {
      clear()
      setSalon(salon)
      toStaff(await book(`${ASK}. ${said}`, { master_name }), said)
      expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required' })
    }
  })
  it.each([
    [['Только не к ней']], [['Оған емес']], [['Оған бармаймын']], [['Только не к ней', 'Хочу хорошего мастера']], [['Только не к Татьяне', 'Главное чтобы мастер был опытный']],
    [['Ой, нет, не к ней', 'Пусть будет мастер поопытнее']], [['Неа', 'Да']], [['Нет, запишите к кому-нибудь ещё']], [['Жоқ, басқа біреуге жазыңыз']], [['Нет, на 15:00 и к кому-нибудь ещё']],
  ])('агент предложил Татьяну, клиент: %j', async (answers) => {
    for (const salon of [FOUNDER, TWO, UNLINKED]) for (const master_name of [undefined, 'Татьяна']) {
      clear()
      setSalon(salon)
      const lines = [client(`${ASK}. ${CONTACTS}`), agent('В 15:00 свободна Татьяна. Записать вас к Татьяне?'), ...answers.map(a => client(a))]
      toStaff(await book({ lines }, { master_name }), ...answers)
    }
  })
  it.each([
    ['к Тане', 'Татьяна'], ['к тане', undefined], ['к Тане', 'Таня'], ['к Саше', 'Саша'], ['к саше', undefined], ['Сашаға', undefined], ['к мастеру Елене', undefined], ['к Лене', 'Елена'], ['к Дианре', 'Динара'], ['к Ольге', 'Ольга'],
    ['только чтобы делала женщина', undefined], ['к той же, что в прошлый раз', undefined], ['к любому мастеру', 'Любой мастер'], ['кімге болса да', undefined],
  ])('«%s», модель передала %s: никого не ставим', async (said, master_name) => {
    for (const salon of [FOUNDER, TWO]) for (const service_name of ['Маникюр', 'Педикюр']) {
      clear()
      setSalon(salon)
      toStaff(await book(`Запишите на ${service_name.toLowerCase()} 15 января в 15:00 ${said}`, { service_name, master_name }), said)
    }
  })
  it('в салоне Олег, просят «к Ольге»; в салоне Жанар, просят «к Жанаре»', async () => {
    for (const [master, said, master_name] of [['Олег', 'к Ольге', 'Ольга'], ['Жанар', 'к Жанаре', 'Жанара']]) {
      clear()
      setSalon({ ...FOUNDER, masters: [master], masterCategories: [{ name: 'Маникюр', masters: [master] }] })
      toStaff(await book(`Запишите ${said} на маникюр 15 января в 15:00`, { master_name }), said)
    }
  })
  it('«ко второй» на вопрос агента: сотрудник видит ответ', async () => {
    setSalon(TWO)
    toStaff(await book({ lines: [client(`${ASK}. ${CONTACTS}`), agent('Маникюр делают Татьяна и Динара. К кому записать?'), client('Ко второй')] }, { master_name: 'Динара' }), 'Ко второй')
  })
  it.each(['Руслан', 'Павел'])('%s в падеже: имя передала модель, узнан; без неё выбирает сотрудник', async (name) => {
    setSalon({ ...FOUNDER, masters: ['Татьяна', name], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна', name] }] })
    const said = name === 'Павел' ? 'к Павлу' : 'к Руслану'
    toMaster(await book(`Запишите ${said} на маникюр 15 января в 15:00`, { master_name: name }), name)
    clear()
    toStaff(await book(`Запишите ${said} на маникюр 15 января в 15:00`), said)
  })
  it('две Динары: какая, решает сотрудник', async () => {
    setSalon({ ...FOUNDER, masters: ['Динара Ахметова', 'Динара Серик'], masterCategories: [{ name: 'Маникюр', masters: ['Динара Ахметова', 'Динара Серик'] }] })
    toStaff(await book('Запишите к Динаре на маникюр 15 января в 15:00', { master_name: 'Динара' }), 'к Динаре')
  })
  it('клиентка-тёзка мастера: явный выбор не теряется', async () => {
    setSalon({ ...FOUNDER, masters: ['Татьяна Ким', 'Динара Ахметова'], masterCategories: [{ name: 'Маникюр', masters: ['Татьяна Ким', 'Динара Ахметова'] }] })
    toMaster(await book('Меня зовут Динара, запишите к Динаре на маникюр 15 января в 15:00', { master_name: 'Динара', customer_name: 'Динара' }), 'Динара Ахметова')
  })
  it('модель передала прежнего мастера, а клиент передумал', async () => {
    setSalon(TWO)
    const lines = [client(`Запишите к Татьяне на маникюр 15 января в 15:00. ${CONTACTS}`), client('Ой, лучше к Динаре')]
    toStaff(await book({ lines }, { master_name: 'Татьяна' }), 'лучше к Динаре')
    for (const master_name of ['Динара', undefined]) {
      clear()
      toMaster(await book({ lines }, { master_name }), 'Динара')
    }
  })
  it('Татьяна занята, клиент согласился на Динару: выбирает сотрудник, предложение видно', async () => {
    setSalon(TWO)
    db.tables.salon_bookings = [booked('Татьяна', '15:00')]
    const lines = [client(`Запишите к Татьяне на маникюр 15 января в 15:00. ${CONTACTS}`), agent('В 15:00 Татьяна занята, свободна Динара. Записать к ней?'), client('Да')]
    for (const master_name of [undefined, 'Динара']) {
      clear()
      toStaff(await book({ lines }, { master_name }), 'Агент предлагал: Динара', 'Да')
    }
  })
  it('услуги похожи, модель имени не передала: выбирает сотрудник', async () => {
    setSalon(PAIR)
    toStaff(await book('Запишите к Динаре на маникюр с покрытием 15 января в 15:00', { service_name: 'Маникюр с покрытием' }), 'к Динаре')
  })
  it.each(['мужская стрижка', 'Стрижка'])('услуга названа «%s»: мастера похожих услуг не складываются', async (service_name) => {
    setSalon({ ...FOUNDER, services: [{ name: 'Стрижка мужская', duration: '60' }, { name: 'Стрижка женская', duration: '60' }], masterCategories: [{ name: 'Стрижка мужская', masters: ['Валера'] }, { name: 'Стрижка женская', masters: ['Татьяна'] }] })
    db.tables.salon_bookings = [booked('Валера', '15:00')]
    const text = 'Запишите на мужскую стрижку 15 января в 15:00'
    toStaff(await book(text, { service_name }))
    expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required', masters: ['Татьяна', 'Валера'] })
    clear()
    expect(await book(text, { service_name: 'стрижка  мужская' })).toMatchObject({ created: false, reason: 'busy' })
  })
})

describe('в разговоре две услуги', () => {
  it('назван мастер, который эту услугу не делает', async () => {
    for (const master_name of ['Валера', undefined]) {
      clear()
      toStaff(await book('Запишите к Валере на маникюр 15 января в 15:00', { master_name }), 'к Валере')
      expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required', masters: ['Татьяна'] })
    }
  })
  it('спросил о другой услуге, агент вернулся к маникюру, клиент назвал мастера', async () => {
    const lines = (said: string) => [client('Хочу на маникюр'), client('А педикюр у вас сколько?'), agent('Педикюр 5000 ₸. На маникюр к кому и на когда записать?'), client(`${said}, 15 января в 15:00. ${CONTACTS}`)]
    for (const master_name of ['Валера', undefined]) {
      clear()
      toStaff(await book({ lines: lines('К Валере') }, { master_name }), 'К Валере')
    }
    setSalon(TWO)
    for (const master_name of ['Динара', undefined]) {
      clear()
      toMaster(await book({ lines: lines('К Динаре') }, { master_name }), 'Динара')
    }
  })
  it('спросил о другой услуге, потом «Да» на предложенную Динару', async () => {
    const lines = [client(`Хочу на маникюр 15 января в 15:00. ${CONTACTS}`), client('А педикюр у вас сколько?'), agent('Педикюр 5000 ₸. На маникюр в 15:00 свободна Динара. Записать к ней?'), client('Да')]
    for (const salon of [TWO, UNLINKED, ADMIN]) for (const master_name of ['Динара', undefined]) {
      clear()
      setSalon(salon)
      toStaff(await book({ lines }, { master_name }), 'Агент предлагал: Динара', 'Да')
    }
  })
  it('мастер маникюра назван, а записывают на педикюр: Татьяна его не делает', async () => {
    for (const lines of [
      [client('Есть маникюр?'), agent('Да, маникюр делает Татьяна, 6000 ₸. На какое время вас записать?'), client(`Мне лучше педикюр 15 января в 15:00. ${CONTACTS}`)],
      [client(`Запишите к Татьяне на маникюр 15 января в 15:00. ${CONTACTS}`), agent('В 15:00 у Татьяны занято.'), client('Тогда педикюр 15 января в 15:00')],
      [client('Сколько стоит маникюр у Татьяны?'), agent('6000 ₸'), client(`А педикюр можно 15 января в 15:00? ${CONTACTS}`)],
    ]) for (const master_name of [undefined, 'Валера', 'Татьяна']) {
      clear()
      toStaff(await book({ lines }, { service_name: 'Педикюр', master_name }), 'педикюр')
    }
  })
  it('после первой заявки «ещё к ней же на педикюр»', async () => {
    const first = client(`Запишите к Татьяне на маникюр 15 января в 15:00. ${CONTACTS}`)
    await book({ lines: [first] }, { master_name: 'Татьяна' })
    drafts()[0].created_at = new Date(T0 + 60_000).toISOString()
    for (const master_name of ['Татьяна', undefined]) {
      db.tables.ai_agent_booking_drafts = drafts().slice(0, 1)
      await book({ lines: [first, agent('Передала заявку.', 1), client('И запишите ещё к ней же на педикюр 15 января в 16:00', 2)] }, { service_name: 'Педикюр', requested_time: '16:00', master_name })
      expect(drafts()[1]).toMatchObject({ service_name: 'Педикюр', master_name: null })
      expect(drafts()[1].notes).toContain('к Татьяне')
      expect(drafts()[1].notes).toContain('к ней же')
    }
  })
})

// Доводка 31.12.2026: карточка всегда спрашивает мастера, поэтому главное не потерять слова.
describe('согласие с агентом мастера не ставит, но сотрудник видит, кого предлагали', () => {
  const offer = (reply: string, asked = 'В 15:00 свободна Динара. Записать вас к Динаре?', before = '') => ({ lines: [client(`${ASK}. ${CONTACTS}${before}`), agent(asked), client(reply)] })
  it.each(['Да', 'Давайте к ней', 'Иә', 'Жарайды', 'Болады, жазыңыз', 'К Саше давайте', 'Да, к Саше', 'Хочу к Тане', 'Лучше к мужчине', 'К той, что в прошлый раз делала', 'Сами решите', 'Сашаға жазыңыз', 'Ер адамға жазыңыз', 'Кім болса да', 'Өзіңіз таңдаңыз'])('«%s»', async (reply) => {
    for (const salon of [TWO, UNLINKED, ADMIN]) for (const master_name of [undefined, 'Динара']) {
      clear()
      setSalon(salon)
      toStaff(await book(offer(reply), { master_name }), reply)
      expect(await confirmBookingDraft(db, drafts()[0].id)).toMatchObject({ code: 'master_required' })
    }
  })
  it.each([['Да', ''], ['Иә', ''], ['Да', '. Аллергии нет'], ['Иә', '. Аллергия жоқ'], ['Да', '. Не знаю к кому, посоветуйте'], ['Иә', '. Таңертең келе алмаймын'], ['Хочу к Тане', '']])('«%s» после «%s»: предложение в заметке, перед словами клиента', async (reply, before) => {
    setSalon(TWO)
    for (const master_name of [undefined, 'Динара']) {
      clear()
      toStaff(await book(offer(reply, undefined, before), { master_name, notes: 'маникюр' }), before, reply)
      expect(drafts()[0].notes).toMatch(/^маникюр; Агент предлагал: Динара; Клиент писал: «Запишите/)
    }
  })
  it('казахское предложение агента', async () => {
    setSalon(TWO)
    toStaff(await book(offer('Иә', '15:00-де Динара бос. Динараға жазайын ба?')))
    expect(drafts()[0].notes).toMatch(/^Агент предлагал: Динара; Клиент писал/)
  })
  it.each(['Да, к Динаре', 'Иә, Динараға жазыңыз'])('клиент сам повторил имя, «%s»: мастер стоит, заметки о предложении нет', async (reply) => {
    setSalon(TWO)
    for (const master_name of [undefined, 'Динара']) {
      clear()
      toMaster(await book(offer(reply), { master_name }), 'Динара')
      expect(drafts()[0].notes).not.toContain('предлагал')
    }
  })
  it('клиент сам назвал мастера, агент его не предлагал: мы этого и не пишем', async () => {
    setSalon(TWO)
    toStaff(await book(`${ASK} к Динаре, аллергии нет`, { master_name: 'Динара' }), 'к Динаре')
    expect(drafts()[0].notes).not.toContain('предлагал')
  })
  it('клиентка-тёзка мастера и «нет» в словах: предложение не потеряно', async () => {
    setSalon(TWO)
    toStaff(await book({ lines: [client(`${ASK}. Динара, 87773555177. Аллергии нет`), agent('В 15:00 свободна Динара. Записать вас к мастеру Динаре?'), client('Да')] }, { customer_name: 'Динара' }))
    expect(drafts()[0].notes).toMatch(/^Агент предлагал: Динара; /)
  })
  it.each(['Спасибо!', 'Рахмет!'])('потом «%s»: предложение остаётся одно, заявка одна', async (thanks) => {
    setSalon(TWO)
    const { lines } = offer('Да')
    await book({ lines }, { notes: 'маникюр' })
    drafts()[0].created_at = new Date(T0 + 60_000).toISOString()
    toStaff(await book({ lines: [...lines, client(thanks, 2)] }), thanks)
    expect(drafts()[0].notes).toMatch(/^маникюр; Агент предлагал: Динара; Клиент писал: «/)
    expect(drafts()[0].notes.match(/предлагал/g)).toHaveLength(1)
    toStaff(await book({ lines: [...lines, client(thanks, 2), agent('Есть и Татьяна. Записать к Татьяне?', 3), client('Да', 4)] }))
    expect(drafts()[0].notes).toMatch(/^маникюр; Агент предлагал: Татьяна; Клиент писал: «/)
    expect(drafts()[0].notes).not.toContain('Динара;')
    toMaster(await book({ lines: [...lines, client(thanks, 2), client('Запишите к Татьяне', 5)] }, { master_name: 'Татьяна' }), 'Татьяна')
    expect(drafts()[0].notes).toMatch(/^маникюр; Клиент писал: «/)
  })
})

describe('частые отказы, которых список не знал', () => {
  it.each(['Да, но без Татьяны', 'К Татьяне нехочу', 'Нехочу к ней', 'Ненадо к Татьяне', 'К Татьяне нельзя', 'Я против Татьяны', 'Мастеров кроме Татьяны нету?', 'without Татьяна please', 'Татьяна болмасын', 'Ол болмасын', 'Татьяна жазбасын', 'Татьяна істемесін', 'Татьяна кірмесін', 'Татьяна бербесін', 'Татьянаға жазба', 'Татьяна маған ұнамады', 'Татьяна маған унамады'])('«%s»', async (said) => {
    for (const salon of [FOUNDER, TWO, UNLINKED]) for (const master_name of [undefined, 'Татьяна']) {
      clear()
      setSalon(salon)
      toStaff(await book(`${ASK}. ${said}`, { master_name }), said)
      clear()
      toStaff(await book({ lines: [client(`${ASK} к Татьяне. ${CONTACTS}`), agent('Записать вас к Татьяне?'), client(said)] }, { master_name }), said)
    }
  })
})

describe('длинная переписка: просьба и отказ не выпадают из заметки', () => {
  const LONG = { ru: 'Подскажите ещё про парковку рядом с салоном и про оплату через Каспи, и какой лак лучше выбрать к синему платью. '.repeat(4), kk: 'Салон жанында көлік қоятын орын бар ма, Каспи арқылы төлеуге бола ма, көк көйлекке қандай лак жарасады деп ойлайсыз. '.repeat(4) }
  const quoteOf = () => drafts()[0].notes.match(/Клиент писал: «(.*)»$/)![1] as string
  it.each([
    ['ru', 'Запишите на маникюр 15 января в 15:00, только не к Татьяне'], ['ru', 'Только не к ней'], ['ru', 'Хочу мастера с опытом'], ['ru', 'Без Татьяны, пожалуйста'],
    ['kk', 'Маникюрге жазыңыз, тек Татьянаға емес'], ['kk', 'Оған бармаймын'], ['kk', 'Тәжірибелі шебер керек'], ['kk', 'Татьяна болмасын'],
  ] as const)('%s «%s»: в начале цитаты, хвост на месте', async (lang, said) => {
    setSalon(TWO)
    toStaff(await book({ lines: [client(`${ASK}. ${CONTACTS}`), client(said), client(LONG[lang]), client('Жду, рахмет')] }))
    const quote = quoteOf()
    expect(quote.startsWith(`${said} …`)).toBe(true)
    expect(quote.endsWith('/ Жду, рахмет')).toBe(true)
    expect(quote.length).toBeLessThanOrEqual(310)
  })
  it.each([['ru', 'Хочу к Динаре', 'Никогда не делала дизайн'], ['kk', 'Динараға жазыңыз', 'Бұрын дизайн жасатқан емеспін, аллергия жоқ']] as const)('%s: просьба к мастеру, позже постороннее отрицание: видно и то и другое', async (lang, wish, other) => {
    setSalon(TWO)
    for (const lines of [[client(wish), client(other), client(LONG[lang])], [client(wish), client(LONG[lang]), client(other)]]) {
      clear()
      toStaff(await book({ lines: [client(`${ASK}. ${CONTACTS}`), ...lines] }, { master_name: 'Динара' }), wish, lang === 'ru' ? 'Никогда' : 'жоқ')
      expect(quoteOf().length).toBeLessThanOrEqual(320)
    }
  })
  it('отказ внутри длинной реплики: до 120 знаков вокруг него', async () => {
    setSalon(TWO)
    toStaff(await book(`${ASK}. ${LONG.ru}Только не к Татьяне. ${LONG.ru}`), 'Только не к Татьяне')
    expect(quoteOf()).toMatch(/^….{60,122} ….{100,}$/)
  })
  it('важное и так в хвосте или его нет: просто последние 300 знаков', async () => {
    setSalon(TWO)
    await book({ lines: [client(`${ASK}. ${CONTACTS}`), client(LONG.ru), client('Только не к Татьяне')] })
    expect(quoteOf()).toHaveLength(300)
    expect(quoteOf()).toMatch(/^…[^…]* \/ Только не к Татьяне$/)
    clear()
    await book({ lines: [client(`${ASK}. ${CONTACTS}`), client(LONG.ru)] })
    expect(quoteOf()).toMatch(/^…[^…]*$/)
  })
  it('эмодзи на краю обрезки не портит текст', async () => {
    setSalon(TWO)
    for (const pad of ['', 'а']) {
      clear()
      await book({ lines: [client(`${ASK}. ${CONTACTS}`), client(`${pad}${'💅'.repeat(100)} не к Татьяне ${'💅'.repeat(300)}`)] })
      expect(quoteOf()).toContain('не к Татьяне')
      expect(quoteOf()).not.toMatch(/(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])/)
    }
  })
})

describe('слова клиента для сотрудника', () => {
  it('последние реплики целиком, до 300 знаков, просьба к мастеру из начала сохранена, слов агента нет', async () => {
    setSalon(TWO)
    const long = `Здравствуйте, хочу записаться к Татьяне на маникюр 15 января в 15:00, мне её очень советовали. ${'Очень жду этого дня. '.repeat(15)}${CONTACTS}`
    const last = 'Подруга сейчас написала, что Татьяна ей испортила ногти. Запишите не к ней'
    toStaff(await book({ lines: [client(long), agent('Записываю к Татьяне?'), client(last)] }, { master_name: 'Татьяна' }), last)
    const quote = drafts()[0].notes.match(/^Агент предлагал: Татьяна; Клиент писал: «(.*)»$/)![1]
    expect(quote.length).toBeLessThanOrEqual(310)
    expect(quote).toMatch(/^Здравствуйте, хочу записаться к Татьяне .* …/)
    expect(quote).not.toContain('Записываю')
  })
  it('пожелание клиента остаётся рядом, при повторе слова заменяются, а не копятся', async () => {
    const one = client(`${ASK}, у меня аллергия на гель. ${CONTACTS}`)
    await book({ lines: [one] }, { notes: 'аллергия на гель' })
    expect(drafts()[0].notes).toMatch(/^аллергия на гель; Клиент писал: «Запишите/)
    await book({ lines: [one, client('И можно к Татьяне?', 1)] })
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].notes).toMatch(/^аллергия на гель; Клиент писал: «Запишите.* \/ И можно к Татьяне\?»$/)
    expect(drafts()[0].notes.match(/Клиент писал/g)).toHaveLength(1)
  })
  it('старше недели не берём: и слова, и отказ, и выбор', async () => {
    setSalon(TWO)
    toStaff(await book({ lines: [client('Запишите к Татьяне на маникюр', -31 * 24 * 60), client(`${ASK}. ${CONTACTS}`)] }), ASK)
    expect(drafts()[0].notes).not.toContain('к Татьяне')
    clear()
    toMaster(await book({ lines: [client('Только не к Татьяне', -31 * 24 * 60), client(`${ASK} к Татьяне. ${CONTACTS}`)] }, { master_name: 'Татьяна' }), 'Татьяна')
  })
  it('в салоне без мастеров заметки нет', async () => {
    setSalon(NO_MASTERS)
    await book(ASK)
    expect(drafts()[0].notes).toBeNull()
  })
})

describe('клиент пишет после заявки', () => {
  const first = client(`Запишите к Татьяне на маникюр 15 января в 15:00. ${CONTACTS}`)
  const then = (...texts: string[]) => ({ lines: [first, agent('Передала заявку.', 1), ...texts.map((t, i) => client(t, i + 2))] })
  beforeEach(async () => {
    setSalon(TWO)
    await book({ lines: [first] }, { master_name: 'Татьяна' })
    drafts()[0].created_at = new Date(T0 + 60_000).toISOString()
  })
  it.each(['Спасибо!', 'Рахмет!', 'Всё верно'])('«%s»: мастер прежний, что бы ни передала модель', async (text) => {
    for (const master_name of [undefined, 'Татьяна', 'Динара']) toMaster(await book(then(text), { master_name }), 'Татьяна')
  })
  it('повтор, когда время уже занято: ждущая заявка не отклоняется', async () => {
    db.tables.salon_bookings = [booked('Татьяна', '15:00'), booked('Динара', '15:00')]
    toMaster(await book(then('Спасибо!')), 'Татьяна')
  })
  it.each(['Только не к Татьяне', 'К Татьяне не хочу', 'Только не к ней', 'К кому-нибудь другому', 'Татьянаға емес', 'Оған бармаймын', 'Давайте лучше к другому мастеру'])('«%s»: мастер снят', async (text) => {
    toStaff(await book(then(text), { master_name: 'Татьяна' }), text)
  })
  it('выбрал другого: он в заявке, а «Спасибо!» его не меняет', async () => {
    toMaster(await book(then('Давайте лучше к Динаре'), { master_name: 'Динара' }), 'Динара')
    toMaster(await book(then('Давайте лучше к Динаре', 'Спасибо!'), { master_name: 'Татьяна' }), 'Динара')
  })
  it('просит другого, а модель передала прежнего: выбирает сотрудник', async () => {
    toStaff(await book(then('Можно лучше к Динаре?'), { master_name: 'Татьяна' }), 'к Динаре')
  })
  it('на предложенную агентом Динару ответил «Да», имени не назвал: выбирает сотрудник', async () => {
    toStaff(await book({ lines: [first, agent('Есть и Динара. Записать к Динаре?', 2), client('Да', 3)] }, { master_name: 'Динара' }), 'Агент предлагал: Динара', 'Да')
  })
  it.each([['Ещё на 29 января в 15:00', { requested_date: '2027-01-29' }], ['Ещё запишите дочку Дану на маникюр 15 января в 16:00', { customer_name: 'Дана', requested_time: '16:00' }], ['Тогда на 16:00', { requested_time: '16:00' }], ['16:00-ге де жазыңыз', { requested_time: '16:00' }]])('отказ помнится и в следующей заявке: «%s»', async (text, input) => {
    for (const salon of [FOUNDER, TWO]) {
      clear()
      setSalon(salon)
      const refusal = client(`${ASK}, только не к Татьяне. ${CONTACTS}`)
      await book({ lines: [refusal] })
      drafts()[0].created_at = new Date(T0 + 60_000).toISOString()
      await book({ lines: [refusal, agent('Передала заявку.', 1), client(text, 2)] }, { master_name: 'Татьяна', ...input })
      expect(drafts()).toHaveLength(2)
      expect(drafts()[1].master_name).toBeNull()
      expect(drafts()[1].notes).toContain('только не к Татьяне')
    }
  })

  describe('заявка в ошибке', () => {
    const failed = () => { Object.assign(drafts()[0], { status: 'error', error_message: 'Татьяна: в это время уже есть запись', decided_at: '2026-12-31' }); h.notified = 0 }
    it.each([['Давайте лучше к Динаре', 'Динара'], ['Только не к Татьяне', null], ['Буду с ребёнком', 'Татьяна']])('«%s»: владелец решает её заново, уведомление ушло', async (text, master) => {
      failed()
      expect(await book(then(text))).toMatchObject({ created: true, fact: { master } })
      expect(drafts()).toHaveLength(1)
      expect(drafts()[0]).toMatchObject({ status: 'pending_approval', error_message: null, decided_at: null, master_name: master })
      expect(drafts()[0].notes).toContain(text)
      expect(h.notified).toBe(1)
    })
    it('другой телефон: тоже', async () => {
      failed()
      await book(then('Мой номер 87019998877'), { customer_phone: '87019998877' })
      expect(drafts()[0]).toMatchObject({ status: 'pending_approval', customer_phone: '87019998877' })
      expect(h.notified).toBe(1)
    })
    it('повтор без изменений: тихо', async () => {
      failed()
      await book({ lines: [first] }, { master_name: 'Татьяна', notes: 'маникюр' })
      expect(drafts()[0]).toMatchObject({ status: 'error', error_message: 'Татьяна: в это время уже есть запись' })
      expect(h.notified).toBe(0)
    })
  })
  it('заявка ждёт, клиент дописал: без второго уведомления', async () => {
    h.notified = 0
    await book(then('Давайте лучше к Динаре'))
    expect(h.notified).toBe(0)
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
      duration_minutes: null, customer_name: 'Алия', customer_phone: '+77773555177', status: 'pending_approval', booking_id: null, notes: null, ...extra,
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
    expect(h.sent[0]).toContain('Ваш мастер Валера будет вас ждать.')
  })
  it.each([null, 'только не к Татьяне'])('старая заявка на услугу одного мастера (заметка %s): и его выбирает сотрудник', async (notes) => {
    seed({ service_name: 'Маникюр', notes })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: false, code: 'master_required', masters: ['Татьяна'] })
    nothingHappened()
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна' })).toMatchObject({ ok: true })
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
      expect(drafts()[0].status).toBe('pending_approval')
      expect(drafts()).toHaveLength(1)
    }
  })
  it('база отказала при вставке записи: в заявке прежний мастер и прежняя заметка, повтор проходит', async () => {
    setSalon(TWO)
    for (const before of [null, 'Динара']) {
      db.tables.salon_bookings = []
      seed({ service_name: 'Маникюр', master_name: before, notes: 'Клиент писал: «Запишите»' })
      const from = db.from
      db.from = (t: string) => {
        const q = from(t)
        if (t === 'salon_bookings') q.insert = () => ({ select: () => ({ single: async () => ({ data: null, error: { message: 'db down' } }) }) })
        return q
      }
      const seen = { masterName: before, notes: 'Клиент писал: «Запишите»' }
      const r = await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна', seen })
      expect(r).toMatchObject({ ok: false, error: 'создание брони: db down' })
      expect(r.code).toBeUndefined()
      nothingHappened('error')
      expect(drafts()[0]).toMatchObject({ master_name: before, notes: seen.notes })
      db.from = from
      expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна', seen })).toMatchObject({ ok: true })
      expect(drafts()[0].master_name).toBe('Татьяна')
      h.sent = []
    }
  })
  it('две заявки на одного мастера и время: вторая не подтверждается', async () => {
    seed({ service_name: 'Маникюр', master_name: 'Татьяна' })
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
    expect(h.sent[0]).toContain('Ваш мастер Татьяна будет вас ждать.')
  })
  it('запись уже создана без мастера до этой правки: повтор мастера не требует', async () => {
    db.tables.salon_bookings = [booked(null, '15:00', { id: 'b1', source: 'ai_draft' })]
    seed({ status: 'error', booking_id: 'b1' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true, bookingId: 'b1' })
  })
  it.each([[undefined, 'Татьяна'], ['Татьяна', 'Татьяна'], ['Динара', 'Динара']])('запись создана, а ссылка на неё не сохранилась; сотрудник выбрал %s: запись одна, мастер %s', async (masterName, master) => {
    setSalon(TWO)
    db.tables.salon_bookings = [booked('Татьяна', '15:00', { id: 'b1', source: 'ai_draft', conversation_id: 'cv', client_name: 'Алия' })]
    seed({ service_name: 'Маникюр', status: 'error', master_name: 'Татьяна' })
    expect(await confirmBookingDraft(db, 'd1', { masterName })).toMatchObject({ ok: true, bookingId: 'b1' })
    expect(bookings()).toHaveLength(1)
    expect(bookings()[0].master_name).toBe(master)
    expect(drafts()[0]).toMatchObject({ booking_id: 'b1', master_name: master, status: 'confirmed' })
    expect(h.sent[0]).toContain(`Ваш мастер ${master} будет вас ждать.`)
  })
  it('на запись ссылается другая заявка: чужую не привязываем, мастер тот, кого подтвердил сотрудник', async () => {
    setSalon(TWO)
    seed({ service_name: 'Маникюр', master_name: 'Татьяна' })
    drafts().push({ ...drafts()[0], id: 'd2', master_name: 'Динара' })
    expect(await confirmBookingDraft(db, 'd1')).toMatchObject({ ok: true })
    expect(await confirmBookingDraft(db, 'd2')).toMatchObject({ ok: true })
    expect(bookings().map((b: any) => b.master_name)).toEqual(['Татьяна', 'Динара'])
    expect(drafts()[1].master_name).toBe('Динара')
    expect(h.sent[1]).toContain('Ваш мастер Динара будет вас ждать.')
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
    expect(h.sent[0]).toContain('Ваш мастер Динара будет вас ждать.')
  })
  it('пока сотрудник подтверждал со своим выбором, клиент сменил мастера: draft_changed, заявка не изменена', async () => {
    setSalon(TWO)
    seed({ service_name: 'Маникюр' })
    const from = db.from
    let changed = false
    db.from = (t: string) => {
      if (t === 'salon_sites' && !changed) { changed = true; drafts()[0].master_name = 'Динара' }
      return from(t)
    }
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна' })).toMatchObject({ ok: false, code: 'draft_changed' })
    nothingHappened()
    expect(drafts()[0].master_name).toBe('Динара')
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна' })).toMatchObject({ ok: true })
  })
  it('пока сотрудник подтверждал, клиент написал отказ, а мастера в заявке и не было: draft_changed', async () => {
    setSalon(TWO)
    const from = db.from
    for (const before of [null, 'Клиент писал: «Запишите на маникюр»']) {
      seed({ service_name: 'Маникюр', notes: before })
      let changed = false
      db.from = (t: string) => {
        if (t === 'salon_sites' && !changed) { changed = true; drafts()[0].notes = 'Клиент писал: «Только не к Татьяне»' }
        return from(t)
      }
      expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна' })).toMatchObject({ ok: false, code: 'draft_changed' })
      nothingHappened()
      expect(drafts()[0].notes).toBe('Клиент писал: «Только не к Татьяне»')
    }
  })
  it('seen: на экране было старое, draft_changed; совпало, подтверждено; без seen как раньше', async () => {
    setSalon(TWO)
    const notes = 'Клиент писал: «Только не к Татьяне»'
    for (const seen of [{ masterName: null, notes: null }, { masterName: 'Динара', notes }, { masterName: null, notes: 'Клиент писал: «Запишите»' }]) {
      seed({ service_name: 'Маникюр', notes })
      expect(await confirmBookingDraft(db, 'd1', { masterName: 'Татьяна', seen })).toMatchObject({ ok: false, code: 'draft_changed' })
      nothingHappened()
      expect(drafts()[0]).toMatchObject({ master_name: null, notes })
    }
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Динара', seen: { masterName: null, notes } })).toMatchObject({ ok: true })
    db.tables.salon_bookings = []
    seed({ service_name: 'Маникюр', notes })
    expect(await confirmBookingDraft(db, 'd1', { masterName: 'Динара' })).toMatchObject({ ok: true })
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
