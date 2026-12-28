import { describe, it, expect } from 'vitest'
import { describeForm, fillEmpty, formFromAgent, type FormSource, type SalonInfo } from './aboutForm'

const SALON: SalonInfo = { name: 'Салон Динары', phone: '+77763555177', address: 'Алматы, Абая 10', hours: '10:00-20:00', services: 2, masters: 2 }
const source = (over: { name?: string; desc?: string; linked?: boolean; salon?: SalonInfo | null } = {}): FormSource => ({
  agent: { name: over.name ?? 'ИП Иванова', businessDescription: over.desc ?? '', salonLinked: over.linked ?? false },
  salon: over.salon === undefined ? SALON : over.salon,
  prefill: { companyName: 'ИП Иванова', phone: '87010000000' },
})
const opened = (s: FormSource, template: 'salon' | 'shop' | 'other') => fillEmpty(formFromAgent(s.agent), s, template)

describe('шаг «О вас»: подстановка', () => {
  it('салон связан: данные салона, а не профиля, и название салона вместо названия из профиля', () => {
    expect(opened(source({ linked: true }), 'salon')).toMatchObject({ name: 'Салон Динары', phone: '+7 776 355 51 77', address: 'Алматы, Абая 10' })
  })
  it('своё название агента салон не заменяет', () => {
    expect(opened(source({ linked: true, name: 'Моё имя' }), 'salon').name).toBe('Моё имя')
    expect(opened(source({ linked: true, desc: 'Телефон: +77010000000' }), 'salon').name).toBe('ИП Иванова')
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
    expect(fillEmpty({ ...formFromAgent(s.agent), text: 'Кофейня, телефон: 8701' }, s, 'other').phone).toBe('')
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
