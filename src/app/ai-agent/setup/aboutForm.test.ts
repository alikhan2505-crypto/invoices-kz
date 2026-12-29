import { describe, it, expect } from 'vitest'
import { describeForm, fillForm, formFromAgent, typedOnly, type AboutForm, type FormSource, type SalonInfo } from './aboutForm'

const SALON: SalonInfo = { name: 'Салон Динары', phone: '+77763555177', address: 'Алматы, Абая 10', hours: '10:00-20:00', services: 2, masters: 2 }
const source = (over: { name?: string; desc?: string; linked?: boolean; salon?: SalonInfo | null } = {}): FormSource => ({
  agent: { name: over.name ?? 'ИП Иванова', businessDescription: over.desc ?? '', salonLinked: over.linked ?? false },
  salon: over.salon === undefined ? SALON : over.salon,
  prefill: { companyName: 'ИП Иванова', phone: '87010000000' },
})
type Opts = { saved?: boolean; justLinked?: boolean }
const fill = (form: AboutForm, s: FormSource, template: 'salon' | 'shop' | 'other', o: Opts = {}) =>
  fillForm({ form, filled: {} }, s, template, { saved: o.saved ?? !!s.agent.businessDescription, justLinked: o.justLinked ?? false })
const openedState = (s: FormSource, template: 'salon' | 'shop' | 'other', o?: Opts) => fill(formFromAgent(s.agent), s, template, o)
const opened = (s: FormSource, template: 'salon' | 'shop' | 'other', o?: Opts) => openedState(s, template, o).form

describe('шаг «О вас»: подстановка', () => {
  it('салон связан: данные салона, а не профиля, и название салона вместо названия из профиля', () => {
    expect(opened(source({ linked: true }), 'salon')).toMatchObject({ name: 'Салон Динары', phone: '+7 776 355 51 77', address: 'Алматы, Абая 10' })
  })
  it('своё название агента салон не заменяет', () => {
    expect(opened(source({ linked: true, name: 'Моё имя' }), 'salon').name).toBe('Моё имя')
    expect(opened(source({ linked: true, desc: 'Телефон: +77010000000' }), 'salon').name).toBe('ИП Иванова')
  })
  it('автоматическое название из профиля, обрезанное до 120 знаков, тоже уступает салону', () => {
    const long = 'ТОО «Очень длинное название» '.repeat(6).trim()
    const s = source({ linked: true, name: long.slice(0, 120) })
    expect(opened({ ...s, prefill: { ...s.prefill, companyName: long } }, 'salon', { saved: true, justLinked: true }).name).toBe('Салон Динары')
  })
  it('другие шаблоны берут профиль', () => {
    expect(opened(source({ name: 'Ассистент' }), 'shop')).toMatchObject({ name: 'ИП Иванова', phone: '+7 701 000 00 00', address: '', hours: '' })
  })
  it('стёртый и сохранённый пустым телефон не возвращается', () => {
    const saved = 'Адрес: Абая 1\nРемонт'
    expect(opened(source({ desc: saved }), 'other')).toMatchObject({ phone: '', address: 'Абая 1', text: 'Ремонт' })
    expect(describeForm(opened(source({ desc: saved, linked: true }), 'salon'))).toBe(saved)
  })
  it('поле, названное в набранном тексте, второй раз не пишется', () => {
    const s = source({ salon: null })
    expect(fill({ ...formFromAgent(s.agent), text: 'Кофейня, телефон: 8701' }, s, 'other').form.phone).toBe('')
  })
})

describe('подставленное и набранное руками', () => {
  it('уход к созданию планировщика: подставленное из профиля не считается, набранное остаётся', () => {
    const st = openedState(source({ name: 'Ассистент', salon: null }), 'salon')
    expect(st.form).toMatchObject({ name: 'ИП Иванова', phone: '+7 701 000 00 00' })
    expect(typedOnly(st)).toEqual({ name: '', phone: '', address: '', hours: '', text: '' })
    expect(typedOnly({ ...st, form: { ...st.form, name: 'Салон Роза', text: 'Маникюр' } })).toEqual({ name: 'Салон Роза', phone: '', address: '', hours: '', text: 'Маникюр' })
  })
  it('сменили карточку: подстановка из профиля уступает салону, набранное остаётся', () => {
    const before = openedState(source({ name: 'Ассистент', salon: null }), 'other')
    const typed = { ...before, form: { ...before.form, text: 'Мой текст' } }
    expect(fillForm(typed, source({ linked: true }), 'salon', { saved: false, justLinked: true }).form)
      .toMatchObject({ name: 'Салон Динары', phone: '+7 776 355 51 77', address: 'Алматы, Абая 10', text: 'Мой текст' })
  })
  it('салон связали с сохранённым черновиком: пустое и личный телефон один раз берём из салона', () => {
    const s = source({ linked: true, desc: 'Телефон: +77010000000\nМаникюр' })
    expect(opened(s, 'salon', { justLinked: true })).toMatchObject({ name: 'Салон Динары', phone: '+7 776 355 51 77', address: 'Алматы, Абая 10', text: 'Маникюр' })
    expect(opened(source({ linked: true, name: 'Моё', desc: 'Телефон: +77020000000\nАдрес: Мой' }), 'salon', { justLinked: true })).toMatchObject({ name: 'Моё', phone: '+7 702 000 00 00', address: 'Мой' })
    expect(opened(s, 'salon')).toMatchObject({ phone: '+7 701 000 00 00', address: '' })
  })
  it('у связанного салона нет телефона: личный из профиля в сохранённый черновик не добавляем', () => {
    const s = source({ linked: true, desc: 'Маникюр', salon: { ...SALON, phone: '' } })
    expect(opened(s, 'salon', { justLinked: true }).phone).toBe('')
  })
  it('сохранили с пустым описанием: стёртый телефон не возвращается', () => {
    expect(opened(source({ linked: true }), 'salon', { saved: true }).phone).toBe('')
  })
  it('связанный салон не прочитался: данные профиля за него не подставляем', () => {
    expect(opened(source({ linked: true, salon: null }), 'salon')).toMatchObject({ phone: '', address: '' })
  })
})

describe('часы связанного салона', () => {
  it('в описание не копируются: агент читает их из планировщика', () => {
    const form = opened(source({ linked: true }), 'salon')
    expect(form.hours).toBe('')
    expect(describeForm(form, SALON.hours)).toBe('Телефон: +77763555177\nАдрес: Алматы, Абая 10')
  })
  it('сохранённая раньше строка часов при сохранении убирается', () => {
    const form = opened(source({ linked: true, desc: 'Телефон: +77763555177\nЧасы работы: 10:00-20:00\nМаникюр' }), 'salon')
    expect(describeForm(form, '09:00-21:00')).toBe('Телефон: +77763555177\nМаникюр')
    expect(form.hours).toBe('10:00-20:00')
  })
  it('в планировщике часов нет: часы из формы остаются', () => {
    expect(describeForm({ name: 'x', phone: '', address: '', hours: '9-18', text: '' }, '')).toBe('Часы работы: 9-18')
  })
})

describe('ничего не теряется', () => {
  it.each(['Телефон: пишите в WhatsApp\nТекст', 'Телефон: 87011234567 Айгуль\nТекст', 'Телефон: 87011234567, 87017654321\nТекст'])('рукописная строка телефона остаётся: %j', (d) => {
    expect(describeForm(formFromAgent({ name: 'x', businessDescription: d, salonLinked: false }))).toBe(d)
  })
})
