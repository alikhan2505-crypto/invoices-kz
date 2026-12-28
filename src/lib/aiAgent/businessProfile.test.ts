import { describe, it, expect } from 'vitest'
import { composeDescription, parseDescription, freeText, mentionsField, withoutHours, EMPTY_PROFILE, FIELD_LIMITS } from './businessProfile'

// Описания такого вида лежали в базе до мастера с шаблонами: без строк-меток.
const OLD = [
  'оптовый пошив корпоративной одежды ',
  'Мы отвечаем в шуточной форме и записываем на приём',
  'Салон красоты в Алматы, стрижки и маникюр',
  'Автосервис в Шымкенте, то-сто',
  'Сервис для предпринимателей: счёт на оплату, акт (АВР), накладная. В кабинете: хранение документов, ИИ-агент для ответов клиентам.',
  'Швейная мастерская в городе Астана. ',
  '',
  '\n\nотступ сверху\n',
  '  Телефон: с пробелом в начале строки',
  'Кофейня\nТелефон: +77010000000\nАдрес: Абая 1',
  'Телефон:',
  'Телефон: ',
  'строка\r\nс переносами Windows',
]

describe('composeDescription / parseDescription', () => {
  it.each(OLD)('старое описание проходит туда и обратно без изменений: %j', (d) => {
    expect(composeDescription(parseDescription(d))).toBe(d)
  })
  it('старое описание целиком остаётся свободным текстом', () => {
    expect(parseDescription(OLD[2])).toEqual({ phone: '', address: '', hours: '', text: OLD[2] })
    expect(parseDescription(OLD[9]).text).toBe(OLD[9])
  })
  it('поля пишутся строками с русскими метками, свободный текст ниже', () => {
    expect(composeDescription({ phone: '+77763555177', address: 'Алматы, Абая 1', hours: '10:00-20:00', text: 'Маникюр' }))
      .toBe('Телефон: +77763555177\nАдрес: Алматы, Абая 1\nЧасы работы: 10:00-20:00\nМаникюр')
  })
  it.each([
    { phone: '+77763555177', address: 'Абая 1', hours: 'с 9 до 18', text: 'Первая\n\nВторая ' },
    { phone: '', address: 'Абая 1', hours: '', text: '' },
    { phone: '+77763555177', address: '', hours: 'круглосуточно', text: 'Текст' },
    { phone: '+77763555177', address: '', hours: '', text: '\nс пустой строкой' },
    { phone: '+77763555177', address: '', hours: '', text: 'Телефон: +77010000000 второй' },
    { phone: '+7', address: '', hours: '', text: 'Доставка: есть\nИнстаграм: @x' },
  ])('поля возвращаются такими же: %j', (p) => {
    expect(parseDescription(composeDescription(p))).toEqual(p)
  })
  it('пустые поля не дают пустых строк, перенос внутри поля не ломает разбор', () => {
    expect(composeDescription(EMPTY_PROFILE)).toBe('')
    const p = parseDescription(composeDescription({ phone: '', address: ' Абая 1\nофис 5 ', hours: '', text: 'x' }))
    expect(p).toEqual({ phone: '', address: 'Абая 1 офис 5', hours: '', text: 'x' })
  })
  it('незнакомые строки между метками не теряются', () => {
    const d = 'Телефон: +77763555177\nWhatsApp: тот же\nАдрес: Абая 1'
    expect(parseDescription(d)).toEqual({ phone: '+77763555177', address: '', hours: '', text: 'WhatsApp: тот же\nАдрес: Абая 1' })
    expect(composeDescription(parseDescription(d))).toBe(d)
  })
  it.each([
    'Адрес: Алматы, Абая 1. Делаем ремонт квартир под ключ, выезд замерщика бесплатный, договор и гарантия два года',
    'Часы работы: каждый день. Чиним телефоны и ноутбуки, меняем экраны от 15 000 тенге, гарантия три месяца на работу и детали',
    'Телефон: пишите в WhatsApp\nРемонт',
    'Адрес: Алматы, Абая 1. Делаем ремонт квартир под ключ, гарантия 1 год, выезд бесплатно',
    'Телефон: 87011234567 Айгуль, 87017654321 Дина',
  ])('рукописная строка полем не считается и остаётся описанием: %j', (d) => {
    expect(freeText(d)).toBe(d)
    expect(composeDescription(parseDescription(d))).toBe(d)
  })
  it('поле предельной длины ещё поле', () => {
    const address = 'а'.repeat(FIELD_LIMITS.address)
    expect(parseDescription(`Адрес: ${address}\nТекст`).address).toBe(address)
  })
  // Одно длинное поле без текста: строку написал мастер, она обязана вернуться в своё поле.
  const LONG = 'Алматы, Алмалинский район, проспект Абая 150/230, ЖК «Салем», блок 4, вход со двора. Этаж 2, офис 12 А, домофон'
  it.each([60, 72, 73, 80, 93, 100].flatMap(n => [
    { ...EMPTY_PROFILE, address: LONG.slice(0, n).trim() },
    { ...EMPTY_PROFILE, hours: LONG.slice(0, n).trim() },
    { ...EMPTY_PROFILE, address: LONG.slice(0, n).trim(), hours: LONG.slice(0, n).trim() },
    { ...EMPTY_PROFILE, phone: '+77763555177', address: LONG.slice(0, n).trim() },
  ]))('длинные поля без описания возвращаются такими же: %j', (p) => {
    const d = composeDescription(p)
    expect(parseDescription(d)).toEqual(p)
    expect(composeDescription(parseDescription(d))).toBe(d)
    expect(freeText(d)).toBe('')
  })
  it('null из базы читается как пустое', () => {
    expect(parseDescription(null)).toEqual(EMPTY_PROFILE)
  })
})

describe('withoutHours', () => {
  it('убирает только строку часов, остальное как было', () => {
    expect(withoutHours('Телефон: +77763555177\nАдрес: Абая 1\nЧасы работы: 9-18\nМаникюр\n\nПедикюр ')).toBe('Телефон: +77763555177\nАдрес: Абая 1\nМаникюр\n\nПедикюр ')
    expect(withoutHours('Маникюр\nЧасы работы: 9-18')).toBe('Маникюр\nЧасы работы: 9-18')
    expect(withoutHours(null)).toBe('')
    const long = 'Пн-Пт 10:00-20:00, Сб 11:00-18:00, Вс выходной, перерыв 13:00-14:00'
    expect(withoutHours(composeDescription({ ...EMPTY_PROFILE, hours: long }))).toBe('')
  })
})

describe('freeText / mentionsField', () => {
  it('телефон и адрес не считаются описанием бизнеса', () => {
    expect(freeText('Телефон: +77763555177\nАдрес: Абая 1\nКофейня')).toBe('Кофейня')
  })
  it('поле уже названо в свободном тексте: подставлять его второй раз не нужно', () => {
    expect(mentionsField('Кофейня\nтелефон: 8701', 'phone')).toBe(true)
    expect(mentionsField('Кофейня', 'phone')).toBe(false)
  })
})
