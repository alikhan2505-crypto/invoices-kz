import { describe, it, expect } from 'vitest'
import {
  DEFAULT_BOOKING_MINUTES,
  serviceMinutesMap,
  bookingMinutes,
  findMasterConflict,
  masterBusyIntervals,
  almatyHm,
  masterBusyMessage,
  masterBusyLine,
} from './bookingConflict'

// Находка основателя 28.12: две записи к Ларисе на одно и то же время планировщик принял.
// Время Алматы UTC+5: 15:00 по Алматы = 10:00Z.
const at = (hm: string, day = '2026-12-30') => new Date(`${day}T${hm}:00+05:00`).toISOString()

const minutes = serviceMinutesMap([
  { name: 'Маникюр', price: '6000', duration: '90' },
  { name: 'Педикюр', price: '10000', duration: '' },
  { name: 'Окрашивание', price: '20000' },
])

const larisa15 = {
  id: 'b1', master_name: 'Лариса', service_name: 'Маникюр', client_name: 'Салтанат',
  starts_at: at('15:00'), duration_minutes: null as number | null, status: 'confirmed',
}

describe('длительность записи', () => {
  it('минуты услуги из мастера салона, пустые и без поля не считаются', () => {
    expect(minutes).toEqual({ 'маникюр': 90 })
  })
  it('своя длительность записи важнее услуги', () => {
    expect(bookingMinutes({ ...larisa15, duration_minutes: 30 }, minutes)).toBe(30)
  })
  it('без своей длительности берётся услуга (регистр и пробелы не мешают)', () => {
    expect(bookingMinutes({ ...larisa15, service_name: '  маникюр ' }, minutes)).toBe(90)
  })
  it('нет ни записи, ни услуги: значение по умолчанию', () => {
    expect(bookingMinutes({ ...larisa15, service_name: 'Педикюр' }, minutes)).toBe(DEFAULT_BOOKING_MINUTES)
    expect(DEFAULT_BOOKING_MINUTES).toBe(60)
  })
})

describe('findMasterConflict', () => {
  const cand = (hm: string, extra: Partial<{ masterName: string | null; minutes: number; excludeId: string }> = {}) => ({
    masterName: 'Лариса', startsAt: at(hm), minutes: 60, ...extra,
  })

  it('то же время у того же мастера: пересечение с данными той записи', () => {
    expect(findMasterConflict([larisa15], cand('15:00'), minutes)).toEqual({
      bookingId: 'b1', masterName: 'Лариса', clientName: 'Салтанат', startsAt: at('15:00'), endsAt: at('16:30'),
    })
  })
  it('начало внутри чужой записи (90 минут услуги): пересечение', () => {
    expect(findMasterConflict([larisa15], cand('16:00'), minutes)?.bookingId).toBe('b1')
  })
  it('новая запись накрывает чужую своим хвостом: пересечение', () => {
    expect(findMasterConflict([larisa15], cand('14:30', { minutes: 45 }), minutes)?.bookingId).toBe('b1')
  })
  it('стык: конец одной = начало другой, не пересечение (с обеих сторон)', () => {
    expect(findMasterConflict([larisa15], cand('16:30'), minutes)).toBeNull()
    expect(findMasterConflict([larisa15], cand('14:00', { minutes: 60 }), minutes)).toBeNull()
  })
  it('отменённая запись время не занимает', () => {
    expect(findMasterConflict([{ ...larisa15, status: 'cancelled' }], cand('15:00'), minutes)).toBeNull()
  })
  it('проведённый визит время занимает', () => {
    expect(findMasterConflict([{ ...larisa15, status: 'completed' }], cand('15:00'), minutes)?.bookingId).toBe('b1')
  })
  it('другой мастер не мешает', () => {
    expect(findMasterConflict([larisa15], cand('15:00', { masterName: 'Павел' }), minutes)).toBeNull()
  })
  it('имя мастера сравнивается без регистра и пробелов', () => {
    expect(findMasterConflict([larisa15], cand('15:00', { masterName: ' лариса ' }), minutes)?.bookingId).toBe('b1')
  })
  it('перенос: сама переносимая запись не конфликтует', () => {
    expect(findMasterConflict([larisa15], cand('15:30', { excludeId: 'b1' }), minutes)).toBeNull()
  })
  it('новая запись без мастера ни с чем не конфликтует', () => {
    expect(findMasterConflict([larisa15], cand('15:00', { masterName: null }), minutes)).toBeNull()
  })
  it('чужая запись без мастера не мешает', () => {
    expect(findMasterConflict([{ ...larisa15, master_name: null }], cand('15:00'), minutes)).toBeNull()
  })
  it('из нескольких пересечений отдаётся самое раннее', () => {
    const b2 = { ...larisa15, id: 'b2', starts_at: at('14:00'), duration_minutes: 90, client_name: 'Айгерим' }
    expect(findMasterConflict([larisa15, b2], cand('15:00'), minutes)?.bookingId).toBe('b2')
  })
})

describe('занятость мастера за день и тексты', () => {
  const b2 = { ...larisa15, id: 'b2', starts_at: at('18:00'), service_name: 'Педикюр' }
  const other = { ...larisa15, id: 'b3', starts_at: at('12:00', '2026-12-31') }
  const cancelled = { ...larisa15, id: 'b4', starts_at: at('11:00'), status: 'cancelled' }

  it('интервалы дня по Алматы, по порядку, без отменённых и других дней', () => {
    expect(masterBusyIntervals([b2, larisa15, other, cancelled], 'Лариса', '2026-12-30', minutes).map((i) => [almatyHm(i.startsAt), almatyHm(i.endsAt)]))
      .toEqual([['15:00', '16:30'], ['18:00', '19:00']])
  })
  it('перенос: своя запись в занятость не попадает', () => {
    expect(masterBusyIntervals([b2, larisa15], 'Лариса', '2026-12-30', minutes, 'b1')).toHaveLength(1)
  })
  it('строка занятости ru и kk', () => {
    const list = masterBusyIntervals([b2, larisa15], 'Лариса', '2026-12-30', minutes)
    expect(masterBusyLine('Лариса', list, 'ru')).toBe('Лариса: занято 15:00–16:30, 18:00–19:00')
    expect(masterBusyLine('Лариса', list, 'kk')).toBe('Лариса: 15:00–16:30, 18:00–19:00 аралығы бос емес')
    expect(masterBusyLine('Лариса', list.slice(0, 1), 'kk')).toBe('Лариса: 15:00–16:30 аралығы бос емес')
  })
  it('отказ по пересечению ru и kk, с клиентом и без', () => {
    const c = findMasterConflict([larisa15], { masterName: 'Лариса', startsAt: at('15:00'), minutes: 60 }, minutes)!
    expect(masterBusyMessage(c, 'ru')).toBe('Лариса: в это время уже есть запись 15:00–16:30, Салтанат. Выберите другое время или мастера.')
    expect(masterBusyMessage({ ...c, clientName: null }, 'ru')).toBe('Лариса: в это время уже есть запись 15:00–16:30. Выберите другое время или мастера.')
    expect(masterBusyMessage(c, 'kk')).toBe('Лариса: бұл уақытта жазылу бар, 15:00–16:30 аралығы, клиент: Салтанат. Басқа уақытты немесе шеберді таңдаңыз.')
    expect(masterBusyMessage({ ...c, clientName: null }, 'kk')).toBe('Лариса: бұл уақытта жазылу бар, 15:00–16:30 аралығы. Басқа уақытты немесе шеберді таңдаңыз.')
  })
})
