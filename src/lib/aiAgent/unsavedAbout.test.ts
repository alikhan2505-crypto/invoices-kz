// @vitest-environment happy-dom
// Набранное на шаге «О вас» без «Дальше» (находка qa 29.12.2026): лежит в памяти вкладки
// и возвращается, но не поверх более новых данных и не чужому человеку.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fillForm, formFromAgent, type AboutForm, type AboutState, type FormSource, type SalonInfo } from '@/app/ai-agent/setup/aboutForm'
import { clearUnsavedAbout, clearUnsavedAboutOf, dropForeignUnsaved, readUnsavedAbout, restoreUnsaved, unsavedChanges, writeUnsavedAbout, type Unsaved } from './unsavedAbout'

const SALON: SalonInfo = { name: 'QA Салон', phone: '+77763555177', address: 'Алматы, Абая 10', hours: '10:00-20:00', services: 2, masters: 1 }
const source = (over: Partial<FormSource['agent']> = {}, salon: SalonInfo | null = null): FormSource => ({
  agent: { name: 'ТОО Тест', businessDescription: '', salonLinked: false, ...over },
  salon,
  prefill: { companyName: 'ТОО Тест', phone: '87010000000' },
})
// Как открывает черновик мастер: поля из базы, потом подстановка в пустые.
const open = (s: FormSource, template: 'salon' | 'other' = 'other', saved = false, justLinked = false): AboutState =>
  fillForm({ form: formFromAgent(s.agent), filled: {} }, s, template, { saved, justLinked })
const type = (st: AboutState, patch: Partial<AboutForm>): AboutState => ({ ...st, form: { ...st.form, ...patch } })
const changes = (st: AboutState, s: FormSource, planner = false) =>
  unsavedChanges(st, { server: formFromAgent(s.agent), saved: formFromAgent(s.agent), planner, salonLinked: false, plannerHours: false, shopId: '', serverShopId: '' })
const reopen = (u: Unsaved | null, s: FormSource, template: 'salon' | 'other' = 'other', saved = false) =>
  restoreUnsaved(open(s, template, saved), u, formFromAgent(s.agent))

const TEXT = 'Ремонтируем стиральные машины на дому, выезд 3 000 ₸'

describe('что считается несохранённым', () => {
  it('ничего не набрано: подстановка из профиля не в счёт', () => {
    expect(changes(open(source()), source())).toBeNull()
  })
  it('запоминаем только изменённые поля', () => {
    const u = changes(type(open(source()), { address: 'Абая 1', text: TEXT }), source())
    expect(Object.keys(u!.fields)).toEqual(['address', 'text'])
  })
  it('сохранили ровно это: несохранённого нет, даже если база записала иначе', () => {
    const st = type(open(source()), { address: 'Абая   1', text: 'Адрес: внутри текста' })
    const s = source({ businessDescription: 'Адрес: Абая 1\nАдрес: внутри текста' })
    expect(unsavedChanges(st, { server: formFromAgent(s.agent), saved: st.form, planner: false, salonLinked: false, plannerHours: false, shopId: '', serverShopId: '' })).toBeNull()
  })
  it('часы, которые ведёт планировщик, и пустое название не запоминаем', () => {
    const s = source()
    const st = type(open(s), { hours: '9-18', name: '' })
    expect(unsavedChanges(st, { server: formFromAgent(s.agent), saved: formFromAgent(s.agent), planner: true, salonLinked: false, plannerHours: true, shopId: '', serverShopId: '' })).toBeNull()
  })
  it('выбор магазина тоже не теряется', () => {
    const s = source()
    const u = unsavedChanges(open(s), { server: formFromAgent(s.agent), saved: formFromAgent(s.agent), planner: false, salonLinked: false, plannerHours: false, shopId: 'k2', serverShopId: '' })
    expect(u!.shop).toEqual({ was: '', now: 'k2' })
  })
})

describe('возврат на страницу', () => {
  it('набранное на месте, подстановка тоже', () => {
    const s = source()
    const u = changes(type(open(s), { name: 'Мастер Плюс', address: 'Абая 1', text: TEXT }), s)
    const r = reopen(u, s)
    expect(r.form).toEqual({ name: 'Мастер Плюс', phone: '+7 701 000 00 00', address: 'Абая 1', hours: '', text: TEXT })
    // Набранное остаётся несохранённым и после второй перезагрузки.
    expect(changes(r, s)).toEqual(u)
  })
  it('стёртый подставленный телефон не возвращается', () => {
    const s = source()
    expect(reopen(changes(type(open(s), { phone: '' }), s), s).form.phone).toBe('')
  })
  it('в базе поле с тех пор изменили: новое из базы, остальное набранное на месте', () => {
    const before = source({ businessDescription: 'Адрес: Старый\nТекст' })
    const u = changes(type(open(before, 'other', true), { address: 'Мой', hours: '9-18' }), before)
    const after = source({ businessDescription: 'Адрес: Новый\nТекст' })
    expect(reopen(u, after, 'other', true).form).toMatchObject({ address: 'Новый', hours: '9-18', text: 'Текст' })
  })
  it('поле из планировщика поправили и там, и тут: в планировщике новее', () => {
    const before = source({ salonLinked: true }, SALON)
    const u = changes(type(open(before, 'salon'), { address: 'Мой', name: 'Моё имя' }), before, true)
    const r = reopen(u, source({ salonLinked: true }, { ...SALON, name: 'Новое имя', address: 'Новый адрес', phone: '+77770000000' }), 'salon')
    expect(r.form).toMatchObject({ address: 'Новый адрес', phone: '+7 777 000 00 00', name: 'Моё имя' })
  })
  it('планировщик создали после ввода: набранное остаётся, пустое берём из него', () => {
    const s = source()
    const u = changes(type(open(s), { name: 'Мастер Плюс', phone: '', text: TEXT }), s)
    const r = reopen(u, source({}, SALON), 'salon')
    expect(r.form).toMatchObject({ name: 'Мастер Плюс', phone: '+7 776 355 51 77', address: 'Алматы, Абая 10', text: TEXT })
  })
  it('своё название, набранное и не сохранённое, название планировщика не заменяет и при связывании', () => {
    const s = source()
    const r = reopen(changes(type(open(s), { name: 'Мастер Плюс' }), s), source({}, SALON), 'salon')
    expect(fillForm(r, source({ salonLinked: true }, SALON), 'salon', { saved: false, justLinked: true }).form.name).toBe('Мастер Плюс')
  })
})

describe('память вкладки', () => {
  const U: Unsaved = { fields: { text: { was: '', hint: '', now: TEXT } }, planner: false }
  beforeEach(() => sessionStorage.clear())
  afterEach(() => vi.restoreAllMocks())

  it('у каждого агента своё', () => {
    writeUnsavedAbout('a1', 'u1', U)
    expect(readUnsavedAbout('a1', 'u1')).toEqual(U)
    expect(readUnsavedAbout('a2', 'u1')).toBeNull()
  })
  it('другому человеку в той же вкладке не отдаём и сразу стираем', () => {
    writeUnsavedAbout('a1', 'u1', U)
    dropForeignUnsaved('u1')
    expect(sessionStorage.length).toBe(1)
    expect(readUnsavedAbout('a1', 'u2')).toBeNull()
    dropForeignUnsaved('u2')
    expect(sessionStorage.length).toBe(0)
  })
  it('null стирает, выход из аккаунта стирает всё своё и не трогает чужие ключи', () => {
    writeUnsavedAbout('a1', 'u1', U)
    writeUnsavedAbout('a1', 'u1', null)
    expect(sessionStorage.length).toBe(0)
    writeUnsavedAbout('a1', 'u1', U)
    writeUnsavedAbout('a2', 'u1', U)
    sessionStorage.setItem('product_handoff', 'x')
    clearUnsavedAboutOf('a1')
    expect(readUnsavedAbout('a1', 'u1')).toBeNull()
    clearUnsavedAbout()
    expect(sessionStorage.length).toBe(1)
  })
  it.each(['{', 'null', '[]', '{"userId":"u1"}', '{"userId":"u1","fields":{"text":5,"phone":{"was":1}}}', '{"userId":"u1","fields":{"evil":{"was":"","hint":"","now":"x"}}}'])('мусор в памяти не ломает: %s', (raw) => {
    sessionStorage.setItem('aiAgentSetup.unsaved.a1', raw)
    expect(readUnsavedAbout('a1', 'u1')).toBeNull()
  })
  it('хранилище недоступно: ничего не падает', () => {
    const blocked = () => { throw new Error('SecurityError') }
    for (const m of ['getItem', 'setItem', 'removeItem', 'key'] as const) vi.spyOn(Storage.prototype, m).mockImplementation(blocked)
    expect(() => { writeUnsavedAbout('a1', 'u1', U); writeUnsavedAbout('a1', 'u1', null); clearUnsavedAbout(); dropForeignUnsaved('u1') }).not.toThrow()
    expect(readUnsavedAbout('a1', 'u1')).toBeNull()
  })
})

describe('выход из аккаунта', () => {
  it('«Выйти» стирает набранное, даже если запрос выхода не прошёл', async () => {
    vi.resetModules()
    vi.doMock('@/lib/supabase', () => ({ supabase: { auth: { signOut: async () => { throw new Error('offline') } } } }))
    const { signOutForLogin } = await import('@/lib/signOut')
    writeUnsavedAbout('a1', 'u1', { fields: { text: { was: '', hint: '', now: TEXT } }, planner: false })
    expect(await signOutForLogin()).toBe('/login?signedOut=1')
    expect(sessionStorage.length).toBe(0)
    vi.doUnmock('@/lib/supabase')
  })
})
