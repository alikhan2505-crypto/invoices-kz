import { describe, it, expect } from 'vitest'
import { groundBookingInput, lastSaidPhone, mentionsService, refuses, saidName, saidPhone, type DialogLine } from './bookingGrounding'
import { mentionedDays, mentionedTimes, phonesIn, timeMatches } from './bookingTime'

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

describe('написания, которые код раньше не читал', () => {
  it.each([
    ['завтра в 15 00', '15:00'], ['завтра 1500', '15:00'], ['к трём', '15:00'], ['к трем часам', '15:00'], ['к пяти вечера', '17:00'], ['сагат уште', '15:00'], ['сагат 15 00-ге', '15:00'], ['на 30 в 15:00', '15:00'],
    ['Алия 87773555177 15:00 завтра', '15:00'], ['завтра в 15 87773555177', '15:00'], ['завтра в 8 87773555177', '20:00'],
  ])('время: %s = %s', (text, hm) => { expect(saysTime(text, hm)).toBe(true) })
  it.each([['у меня 1500 тенге', '15:00'], ['онда ертең', '10:00'], ['на 30 декабря', '15:30'], ['за 15 000', '15:00']])('не время: %s, %s', (text, hm) => { expect(saysTime(text, hm)).toBe(false) })
  it.each([
    ['на 30 в 15:00', '2026-12-30'], ['сенбиде', '2027-01-02'], ['жумада', '2027-01-01'], ['дуйсенбиде', '2027-01-04'], ['сәрсенбіде', '2026-12-30'], ['tmrw', '2026-12-30'], ['on fri', '2027-01-01'], ['завтро', '2026-12-30'],
    ['Алия 87773555177 30 декабря в 15:00', '2026-12-30'], ['30 желтоксан', '2026-12-30'],
  ])('день: %s = %s', (text, day) => { expect(saysDay(text, day)).toBe(true) })
  it.each<[string, string[]]>([
    ['Алия 87773555177 2 человека', ['87773555177']], ['87773555177\n15:00 завтра', ['87773555177']], ['87773555177 87011112233', ['87773555177', '87011112233']], ['8.777.355.51.77', ['87773555177']],
    ['+7 (777) 355-51-77', ['77773555177']], ['777 355 51 77 2 человека', ['7773555177']], ['7773555177', ['7773555177']], ['8777 355 51 77', ['87773555177']], ['7 777 355 51 77', ['77773555177']],
    ['в 7 87773555177', ['87773555177']], ['+996 555 12 34 56 2 человека', ['996555123456']], ['+998901234567', ['998901234567']], ['877735551772', []], ['30 декабря в 15:00', []],
  ])('номер: %s', (text, phones) => { expect(phonesIn(text)).toEqual(phones) })
  it.each([
    ['шаш қиюға жазыңыз', 'Стрижка женская'], ['шаш киюга жазыныз', 'Стрижка женская'], ['запишите на ногти', 'Маникюр'], ['a haircut please', 'Стрижка мужская'], ['тырнак жасату', 'Маникюр'], ['бояу', 'Маникюр'],
  ])('услуга: %s, %s', (text, service) => { expect(mentionsService(text, service)).toBe(text !== 'бояу') })
  it('«Салон красоты» это не окрашивание', () => { expect(mentionsService('у вас салон красоты?', 'Окрашивание')).toBe(false) })
  it.each(['Подождите, я ещё подумаю', 'завтра не получится, давайте потом', 'минутку', 'Нет', 'кейін жазамын', "I'll think about it"])('отказ или пауза: %s', (text) => { expect(refuses(text)).toBe(true) })
  it.each(['да', 'Нет, на 16:00', 'нет, лучше 87011112233', 'позже, в 17:00', 'Алия', 'Запишите на маникюр, а потом на педикюр'])('не отказ: %s', (text) => { expect(refuses(text)).toBe(false) })
})

describe('groundBookingInput', () => {
  const full = { service_name: 'Маникюр', requested_date: '2026-12-30', requested_time: '15:00', customer_name: 'Алия', customer_phone: '87773555177' }
  const c = (text: string, at?: number): DialogLine => ({ from: 'client', text, at })
  const a = (text: string, at?: number): DialogLine => ({ from: 'agent', text, at })
  const ground = (input: Record<string, string>, ...lines: DialogLine[]) => groundBookingInput(input, { lines }, ['Маникюр', 'Педикюр'], NOW)
  it('всё прозвучало: ничего не меняется', () => {
    expect(ground(full, c('Запишите меня на маникюр завтра в 15:00'), c('Алия, 87773555177'))).toEqual({ input: full, missing: [] })
  })
  it('время и услугу назвал агент, клиент согласился', () => {
    expect(ground(full, c('хочу завтра'), a('Записать вас на маникюр в 15:00?'), c('да, Алия 87773555177')).missing).toEqual([])
    expect(ground(full, c('хочу завтра'), a('В 14:00 Лариса занята. Записать на маникюр в 15:00?'), c('да, Алия 87773555177')).missing).toEqual([])
    expect(ground(full, c('хочу завтра'), a('Свободно в 11:00 и в 15:00. Записать на маникюр в 15:00?'), c('да')).missing).toEqual([])
  })
  it.each([
    ['список окон', 'Маникюр: свободно в 11:00, 13:00 и 15:00.', 'Алия'], ['часы работы', 'Работаем с 15:00 до 20:00, маникюр делаем.', 'Алия'], ['открытие', 'Маникюр есть, открываемся в 15:00.', 'Алия'],
    ['клиент отказался', 'Маникюр в 15:00?', 'не получится'], ['клиент спросил о другом', 'Маникюр в 15:00?', 'а парковка есть?'],
  ])('время агента не выбор клиента: %s', (_w, offer, answer) => {
    expect(ground(full, c('хочу завтра'), a(offer), c(answer)).missing).toContain('requested_time')
  })
  it('агент перечислил прайс: услуга не выбрана', () => {
    expect(ground(full, c('завтра в 15:00'), a('У нас маникюр и педикюр'), c('Алия 87773555177')).missing).toEqual(['service_name'])
  })
  it('услуга незнакомым словом: верим модели, а без услуги нет', () => {
    expect(ground(full, c('Запишите на коррекцию завтра в 15:00')).missing).toEqual([])
    expect(ground(full, c('Запишите меня на завтра в 15:00')).missing).toEqual(['service_name'])
    expect(ground(full, c('Запишите на педикюр завтра в 15:00')).missing).toEqual(['service_name'])
  })
  it('«завтра» считается от дня, когда это написано', () => {
    const yesterday = NOW - 86_400_000
    expect(ground(full, c('на маникюр завтра в 15:00', yesterday), c('Алия', NOW)).missing).toEqual(['requested_date'])
    expect(ground({ ...full, requested_date: '2026-12-29' }, c('на маникюр завтра в 15:00', yesterday), c('Алия', NOW)).missing).toEqual([])
  })
  it('выдуманное отброшено', () => {
    expect(ground(full, c('Запишите меня'))).toEqual({ input: {}, missing: ['service_name', 'requested_date', 'requested_time'] })
    expect(ground({ ...full, requested_date: '2027-01-03' }, c('на маникюр завтра в 15:00')).missing).toEqual(['requested_date'])
  })
})
