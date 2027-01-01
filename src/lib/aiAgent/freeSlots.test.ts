import { describe, it, expect } from 'vitest'
import { breakMinutesOf, dayText, freeRanges, freeStarts, hmOf, midnight, nearby, parseWorkingHours, pickTwo, type BusyTime, type DayQuery } from './freeSlots'

// Разговор основателя 01.01.2027: Татьяна занята 18:00–19:30, услуга 90 минут, часов работы у салона нет.
const DAY = '2027-01-01'
const at = (hm: string) => { const [h, m] = hm.split(':').map(Number); return h * 60 + m }
const busy = (from: string, to: string, master = 'Татьяна'): BusyTime => ({ master, from: midnight(DAY) + at(from) * 60_000, to: midnight(DAY) + at(to) * 60_000 })
const q = (o: Partial<DayQuery> = {}): DayQuery => ({
  day: DAY, minutes: 90, masters: ['Татьяна'], busy: [busy('18:00', '19:30')], breakMin: 15, hours: null, now: midnight(DAY) + at('13:29') * 60_000, ...o,
})
const near = (o: Partial<DayQuery>, asked: string) => { const n = nearby(q(o), at(asked)); return { before: n.before.map(hmOf), after: n.after.map(hmOf), two: pickTwo(n).map(hmOf) } }
const free = (o: Partial<DayQuery>, hm: string) => freeStarts(q(o)).includes(at(hm))

describe('свободное время рядом с просьбой', () => {
  it('занято 18:00–19:30, просят 18:00: 16:15 и 19:45, раньше ещё 15:00', () => {
    expect(near({}, '18:00')).toEqual({ before: ['16:15', '15:00'], after: ['19:45'], two: ['16:15', '19:45'] })
  })
  it('просят 16:30: без перерыва поместилось бы, с перерывом предлагаем 16:15', () => {
    expect(free({}, '16:30')).toBe(false)
    expect(near({}, '16:30').two).toEqual(['16:15', '19:45'])
    expect(free({ breakMin: 0 }, '16:30')).toBe(true)
  })
  it('ровно впритык с перерывом: 16:15 и 19:45 годятся, на шаг ближе нет', () => {
    expect([free({}, '16:15'), free({}, '19:45'), free({}, '19:30')]).toEqual([true, true, false])
  })
  it('перерыв 0: 16:30 и 19:30', () => {
    expect(near({ breakMin: 0 }, '18:00').two).toEqual(['16:30', '19:30'])
  })
  it('две записи подряд: между ними ничего нет', () => {
    const two = { busy: [busy('15:00', '16:30'), busy('16:30', '18:00')] }
    expect(near({ ...two, now: midnight(DAY) + at('14:00') * 60_000 }, '16:30').two).toEqual(['18:15', '19:30'])
    expect(near({ ...two, now: midnight(DAY) + at('10:00') * 60_000 }, '16:30').two).toEqual(['13:15', '18:15'])
  })
  it('окно между записями короче услуги с перерывами не предлагается', () => {
    const gap = { busy: [busy('14:00', '15:00'), busy('16:45', '18:00')] }
    expect(freeStarts(q(gap)).filter(t => t > at('15:00') && t < at('18:00'))).toEqual([])
    // Ровно два перерыва и услуга: 15:15–16:45, следующая в 17:00.
    expect(free({ busy: [busy('14:00', '15:00'), busy('17:00', '18:00')] }, '15:15')).toBe(true)
  })
  it('мастеров двое, второй свободен: время свободно', () => {
    expect(free({ masters: ['Татьяна', 'Динара'] }, '18:00')).toBe(true)
    expect(free({ masters: ['Татьяна', 'Динара'], busy: [busy('18:00', '19:30'), busy('17:00', '18:30', 'Динара')] }, '18:00')).toBe(false)
  })
  it('прошедшее время не предлагается, даже текущая минута', () => {
    expect(free({}, '13:15')).toBe(false)
    expect(free({ now: midnight(DAY) + at('14:00') * 60_000 }, '14:00')).toBe(false)
    expect(hmOf(freeStarts(q())[0])).toBe('13:30')
  })
  it('конец дня: услуга заканчивается к закрытию, перерыв после неё не нужен', () => {
    const o = { hours: parseWorkingHours('10:00–20:00'), busy: [] }
    expect([free(o, '18:30'), free(o, '18:45')]).toEqual([true, false])
    expect(near({ ...o, busy: [busy('18:00', '19:30')] }, '18:00')).toMatchObject({ two: ['15:00', '16:15'], after: [] })
  })
  it('выходной: ничего', () => {
    expect(freeStarts(q({ hours: parseWorkingHours('Пн–Чт 10:00–20:00') }))).toEqual([])
  })
  it('часов работы нет: далеко от просьбы, рано утром и поздно вечером не предлагаем', () => {
    const tomorrow = { day: '2027-01-02', busy: [] }
    expect(near(tomorrow, '08:00')).toEqual({ before: [], after: ['09:00', '10:00'], two: ['09:00', '10:00'] })
    expect(near(tomorrow, '23:00').before[0]).toBe('20:30')
  })
  it('запись, начавшаяся накануне и ещё идущая, учитывается', () => {
    const night = { day: '2027-01-02', busy: [{ master: 'Татьяна', from: midnight(DAY) + at('23:00') * 60_000, to: midnight('2027-01-02') + at('10:00') * 60_000 }] }
    expect([free(night, '10:00'), free(night, '10:15')]).toEqual([false, true])
  })
})

describe('день промежутками', () => {
  it('до записи и после неё', () => {
    expect(freeRanges(q()).map(r => r.map(hmOf))).toEqual([['13:30', '16:15'], ['19:45', '20:30']])
    expect(dayText(q())).toBe('13:30–16:15, с 19:45; ближе всего к занятому 16:15 или 19:45, ещё раньше 15:00')
  })
  it('часы работы известны: границы настоящие', () => {
    expect(dayText(q({ hours: parseWorkingHours('10:00–21:30') }))).toMatch(/^13:30–16:15, 19:45–20:00;/)
    expect(dayText(q({ busy: [], hours: parseWorkingHours('10–20') }))).toBe('13:30–18:30')
  })
  it('часов нет и записей нет: молчим', () => {
    expect(dayText(q({ busy: [] }))).toBeNull()
    expect(dayText(q({ busy: [busy('18:00', '19:30', 'Валера')] }))).toBeNull()
  })
  it('всё занято, выходной', () => {
    expect(dayText(q({ busy: [busy('09:00', '22:00')] }))).toBe('свободного времени нет')
    expect(dayText(q({ hours: parseWorkingHours('Сб 10–20') }))).toBe('салон не работает')
  })
})

describe('часы работы', () => {
  const week = (text: string) => parseWorkingHours(text)?.map(h => (h ? `${hmOf(h.from)}-${hmOf(h.to)}` : '-')) ?? null
  const all = (h: string) => Array(7).fill(h)
  it.each([
    ['10:00–20:00', all('10:00-20:00')], ['10-20', all('10:00-20:00')], ['с 10 до 20', all('10:00-20:00')], ['Ежедневно 9.30 – 21.00', all('09:30-21:00')],
    ['Пн–Сб 10:00–20:00', ['-', ...Array(6).fill('10:00-20:00')]], ['Пн–Сб 10–20', ['-', ...Array(6).fill('10:00-20:00')]], ['Дс–Сб 10:00–20:00', ['-', ...Array(6).fill('10:00-20:00')]],
    ['Mon–Sat 10:00–20:00', ['-', ...Array(6).fill('10:00-20:00')]], ['Пн-Вс 10:00-20:00', all('10:00-20:00')],
    ['Пн-Пт 9:00-19:00; Сб 10:00-17:00; Вс выходной', ['-', ...Array(5).fill('09:00-19:00'), '10:00-17:00']],
    ['Пн, Ср, Пт 10:00-18:00', ['-', '10:00-18:00', '-', '10:00-18:00', '-', '10:00-18:00', '-']],
    ['Круглосуточно', all('00:00-24:00')],
  ])('%s', (text, expected) => expect(week(text)).toEqual(expected))
  it.each(['', 'по записи', '10:00-20:00, обед 13:00-14:00', 'Пн-Сб', '20:00-10:00', '10:00', 'с утра до вечера', 'Пн-Пт 10-20, Пн 12-14', 'вс выходной'])('не разобралось: «%s»', text => expect(week(text)).toBeNull())
})

describe('перерыв салона', () => {
  it.each([[0, 0], [30, 30], ['20', 20], [120, 120], [undefined, 15], ['', 15], [121, 15], [-5, 15], [7.5, 15], ['много', 15]])('%s → %s', (v, n) => expect(breakMinutesOf(v)).toBe(n))
})
