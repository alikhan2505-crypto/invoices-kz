import { describe, it, expect } from 'vitest'
import { groundBookingInput, lastSaidPhone, mentionsService, saidName, saidPhone } from './bookingGrounding'
import { mentionedDays, mentionedTimes, timeMatches } from './bookingTime'

// Вторник, 29.12.2026, 14:00 по Алматы.
const NOW = new Date('2026-12-29T14:00:00+05:00').getTime()
const saysTime = (text: string, hm: string, from: 'client' | 'agent' = 'client') => mentionedTimes(text, from, NOW).some(t => timeMatches(t, hm))
const saysDay = (text: string, day: string) => mentionedDays(text, NOW).some(d => d.includes(day))

describe('время в словах клиента', () => {
  it.each([
    ['завтра в 15:00', '15:00'], ['в 15.00', '15:00'], ['завтра в 3', '15:00'], ['в три часа', '15:00'], ['завтра 15', '15:00'], ['в 3 дня', '15:00'], ['в 7 вечера', '19:00'],
    ['полчетвертого', '15:30'], ['в пять тридцать', '17:30'], ['в полдень', '12:00'], ['сағат 15:00-ге', '15:00'], ['ертең бесте', '17:00'], ['сағат үште', '15:00'],
    ['tomorrow at 3 pm', '15:00'], ['3:30pm', '15:30'], ['at noon', '12:00'],
  ])('%s = %s', (text, hm) => { expect(saysTime(text, hm)).toBe(true) })
  it.each([
    ['завтра утром', '10:00'], ['3 января', '15:00'], ['87773555177', '15:00'], ['нас 3 человека', '15:00'], ['в 7 вечера', '07:00'], ['в 15:00', '15:30'], ['он придёт завтра', '10:00'], ['за 6 000 тенге', '18:00'],
  ])('%s это не %s', (text, hm) => { expect(saysTime(text, hm)).toBe(false) })
  it('в ответе агента числа без «в» временем не считаются', () => {
    expect(saysTime('Подойдёт 15:00?', '15:00', 'agent')).toBe(true)
    expect(saysTime('Есть 3 мастера', '15:00', 'agent')).toBe(false)
  })
})

describe('день в словах клиента', () => {
  it.each([
    ['завтра', '2026-12-30'], ['послезавтра', '2026-12-31'], ['сегодня', '2026-12-29'], ['в пятницу', '2027-01-01'], ['30 декабря', '2026-12-30'], ['30.12', '2026-12-30'], ['5 января', '2027-01-05'],
    ['30-го', '2026-12-30'], ['ертең', '2026-12-30'], ['жұмада', '2027-01-01'], ['30 желтоқсан', '2026-12-30'], ['30-желтоқсанға', '2026-12-30'], ['tomorrow', '2026-12-30'], ['on Friday', '2027-01-01'], ['December 30th', '2026-12-30'],
  ])('%s = %s', (text, day) => { expect(saysDay(text, day)).toBe(true) })
  it.each([['послезавтра', '2026-12-30'], ['в 15:00', '2026-12-30'], ['маникюр', '2026-12-30'], ['в сенбі', '2027-01-01']])('%s это не %s', (text, day) => { expect(saysDay(text, day)).toBe(false) })
})

describe('имя, телефон, услуга', () => {
  it('имя только из слов клиента, с другим окончанием и другой азбукой', () => {
    expect(saidName('Алия', ['Алия, 87773555177'])).toBe('Алия')
    expect(saidName('Алия', ['запишите Алию'])).toBe('Алия')
    expect(saidName('Алия', ['Aliya 87773555177'])).toBe('Алия')
    expect(saidName('Алия Серикова', ['я Алия'])).toBe('Алия')
    expect(saidName('Айгерим', ['Алия'])).toBe('')
    expect(saidName('Клиент', ['я ваш клиент'])).toBe('')
  })
  it('телефон только из слов клиента', () => {
    expect(saidPhone('+77773555177', ['Алия, 8 777 355 51 77'])).toBe(true)
    expect(saidPhone('+77010000000', ['Алия, 87773555177'])).toBe(false)
    expect(lastSaidPhone(['87770000000', 'лучше +7 (777) 355-51-77'])).toBe('77773555177')
  })
  it('услуга', () => {
    expect(mentionsService('на маникюре', 'Маникюр')).toBe(true)
    expect(mentionsService('a manicure please', 'Маникюр')).toBe(true)
    expect(mentionsService('покрасить волосы', 'Окрашивание')).toBe(true)
    expect(mentionsService('спасибо', 'Спа')).toBe(false)
    expect(mentionsService('завтра', 'Маникюр')).toBe(false)
  })
})

describe('groundBookingInput', () => {
  const full = { service_name: 'Маникюр', requested_date: '2026-12-30', requested_time: '15:00', customer_name: 'Алия', customer_phone: '87773555177' }
  it('всё прозвучало: ничего не меняется', () => {
    expect(groundBookingInput(full, { client: ['Запишите меня на маникюр завтра в 15:00', 'Алия, 87773555177'], agent: [] }, NOW)).toEqual({ input: full, missing: [] })
  })
  it('время и услугу назвал агент, клиент согласился', () => {
    expect(groundBookingInput(full, { client: ['хочу завтра', 'да, Алия 87773555177'], agent: ['Записать вас на маникюр в 15:00?'] }, NOW).missing).toEqual([])
  })
  it('выдуманное отброшено', () => {
    expect(groundBookingInput(full, { client: ['Запишите меня'], agent: [] }, NOW)).toEqual({ input: {}, missing: ['service_name', 'requested_date', 'requested_time'] })
    expect(groundBookingInput({ ...full, requested_date: '2027-01-03' }, { client: ['на маникюр завтра в 15:00'], agent: [] }, NOW).missing).toEqual(['requested_date'])
  })
})
