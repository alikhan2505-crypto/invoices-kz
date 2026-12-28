import { describe, it, expect } from 'vitest'
import {
  mastersForService,
  validateManualBooking,
  bookableServices,
  masterAfterServiceChange,
  plannerPhoneInput,
  manualBookingPhone,
  storedSalonPhone,
  salonPhoneDisplay,
  buildDayColumns,
  defaultBookingTime,
} from './bookingForm'

// Салон основателя из прохода 28.12 (salon-gospozhi-dinary): категории = услуга → мастера.
const roster = {
  services: ['Маникюр', 'Маникюр с покрытием', 'Педикюр', 'Женская стрижка', 'Окрашивание', 'Укладка'],
  masters: ['Лариса', 'Павел'],
  masterCategories: [
    { name: 'Маникюр', masters: ['Лариса'] },
    { name: 'Маникюр с покрытием', masters: ['Лариса'] },
    { name: 'Женская стрижка', masters: ['Павел'] },
    { name: 'Окрашивание', masters: ['Лариса', 'Павел'] },
    { name: 'Укладка', masters: ['Павел'] },
  ],
}

describe('mastersForService (замечание 3: мастер только из тех, кто делает услугу)', () => {
  it('Маникюр: только Лариса', () => {
    expect(mastersForService(roster, 'Маникюр')).toEqual(['Лариса'])
  })
  it('Окрашивание: оба мастера в порядке списка салона', () => {
    expect(mastersForService(roster, 'Окрашивание')).toEqual(['Лариса', 'Павел'])
  })
  it('услуга, которую не делает никто (Педикюр): пустой список', () => {
    expect(mastersForService(roster, 'Педикюр')).toEqual([])
  })
  it('категории не по услугам (салон админа): все мастера салона', () => {
    const admin = { services: ['Маникюр классический'], masters: ['Айгерим', 'Нурлан'], masterCategories: [{ name: 'Ногти', masters: ['Айгерим'] }] }
    expect(mastersForService(admin, 'Маникюр классический')).toEqual(['Айгерим', 'Нурлан'])
  })
  it('услуга не выбрана: пусто', () => {
    expect(mastersForService(roster, '')).toEqual([])
  })
})

describe('validateManualBooking (сервер не принимает услугу и мастера мимо списка салона)', () => {
  it('услуга и мастер из списка: ок', () => {
    expect(validateManualBooking(roster, 'Маникюр', 'Лариса')).toBeNull()
  })
  it('без мастера, когда у салона есть мастера: отказ (решение основателя 28.12, мастер обязателен)', () => {
    expect(validateManualBooking(roster, 'Маникюр', null)).toBe('master_required')
  })
  it('услуга, которую не делает ни один мастер, без мастера: отказ', () => {
    expect(validateManualBooking(roster, 'Педикюр', null)).toBe('service_without_masters')
  })
  it('услуга без мастеров с мастером салона: отказ master_not_for_service', () => {
    expect(validateManualBooking(roster, 'Педикюр', 'Лариса')).toBe('master_not_for_service')
  })
  it('салон без списка мастеров: запись без мастера принимается, как раньше', () => {
    expect(validateManualBooking({ services: ['Маникюр'], masters: [], masterCategories: [] }, 'Маникюр', null)).toBeNull()
  })
  it('салон админа (категории не по услугам) с мастерами: без мастера отказ, любой мастер салона ок', () => {
    const admin = { services: ['Маникюр классический'], masters: ['Айгерим', 'Нурлан'], masterCategories: [{ name: 'Ногти', masters: ['Айгерим'] }] }
    expect(validateManualBooking(admin, 'Маникюр классический', null)).toBe('master_required')
    expect(validateManualBooking(admin, 'Маникюр классический', 'Нурлан')).toBeNull()
  })
  it('услуга не из списка салона (вписана руками): отказ', () => {
    expect(validateManualBooking(roster, 'Дете линг', null)).toBe('unknown_service')
  })
  it('мастер, которого нет в салоне: отказ', () => {
    expect(validateManualBooking(roster, 'Маникюр', 'Саша')).toBe('unknown_master')
  })
  it('мастер салона, но эту услугу не делает: отказ', () => {
    expect(validateManualBooking(roster, 'Маникюр', 'Павел')).toBe('master_not_for_service')
  })
  it('в салоне не заведены услуги и мастера: принимаем как есть (старые салоны)', () => {
    expect(validateManualBooking({ services: [], masters: [], masterCategories: [] }, 'Что угодно', 'Кто угодно')).toBeNull()
  })
  it('регистр и пробелы в названии услуги не важны', () => {
    expect(validateManualBooking(roster, 'маникюр', 'Лариса')).toBeNull()
  })
})

describe('bookableServices (в форме записи только услуги, у которых есть мастер)', () => {
  it('салон основателя: «Женская стрижка» без мастера скрыта, остальные в порядке салона', () => {
    const founder = {
      services: ['Маникюр', 'Женская стрижка', 'Окрашивание'],
      masters: ['Лариса', 'Павел'],
      masterCategories: [{ name: 'Маникюр', masters: ['Лариса'] }, { name: 'Окрашивание', masters: ['Лариса', 'Павел'] }],
    }
    expect(bookableServices(founder)).toEqual({ services: ['Маникюр', 'Окрашивание'], hidden: ['Женская стрижка'] })
  })
  it('тестовый салон: скрыт только Педикюр', () => {
    expect(bookableServices(roster)).toEqual({
      services: ['Маникюр', 'Маникюр с покрытием', 'Женская стрижка', 'Окрашивание', 'Укладка'],
      hidden: ['Педикюр'],
    })
  })
  it('салон без мастеров: все услуги, ничего не скрыто', () => {
    expect(bookableServices({ services: ['Маникюр', 'Педикюр'], masters: [], masterCategories: [] }))
      .toEqual({ services: ['Маникюр', 'Педикюр'], hidden: [] })
  })
  it('салон админа (категории не по услугам): все услуги, ничего не скрыто', () => {
    const admin = { services: ['Маникюр классический', 'Педикюр'], masters: ['Айгерим'], masterCategories: [{ name: 'Ногти', masters: ['Айгерим'] }] }
    expect(bookableServices(admin)).toEqual({ services: ['Маникюр классический', 'Педикюр'], hidden: [] })
  })
})

describe('masterAfterServiceChange (мастер при выборе услуги)', () => {
  it('услугу делает один мастер: подставляется сразу', () => {
    expect(masterAfterServiceChange(roster, 'Маникюр', '')).toBe('Лариса')
    expect(masterAfterServiceChange(roster, 'Укладка', 'Лариса')).toBe('Павел')
  })
  it('несколько мастеров: прежний выбор остаётся, если он делает услугу', () => {
    expect(masterAfterServiceChange(roster, 'Окрашивание', 'Павел')).toBe('Павел')
  })
  it('несколько мастеров и выбора не было: пусто, мастера выбирают руками', () => {
    expect(masterAfterServiceChange(roster, 'Окрашивание', '')).toBe('')
  })
})

describe('plannerPhoneInput (замечание 5: первая 8 становится +7)', () => {
  it('набрана одна 8: сразу +7', () => {
    expect(plannerPhoneInput('8')).toBe('+7 ')
  })
  it('87763555177 по цифре и вставкой: +7 776 355 51 77', () => {
    let v = ''
    for (const ch of '87763555177') v = plannerPhoneInput(v + ch)
    expect(v).toBe('+7 776 355 51 77')
    expect(plannerPhoneInput('87763555177')).toBe('+7 776 355 51 77')
  })
  it('лишняя цифра не дописывается', () => {
    expect(plannerPhoneInput('+7 752 121 21 188')).toBe('+7 752 121 21 18')
  })
  it('стёрли всё: пусто', () => {
    expect(plannerPhoneInput('+7')).toBe('')
    expect(plannerPhoneInput('')).toBe('')
  })
  // Поле телефона салона в мастере /salon/new и в /salon/settings (замечание основателя 28.12).
  it('+7 вставкой и уже отформатированный номер не меняются', () => {
    expect(plannerPhoneInput('+77763555177')).toBe('+7 776 355 51 77')
    expect(plannerPhoneInput('+7 776 355 51 77')).toBe('+7 776 355 51 77')
  })
  it('7XXXXXXXXXX: первая 7 это код страны', () => {
    expect(plannerPhoneInput('77763555177')).toBe('+7 776 355 51 77')
  })
  it('пробелы, скобки и дефисы', () => {
    expect(plannerPhoneInput('8 (776) 355-51-77')).toBe('+7 776 355 51 77')
    expect(plannerPhoneInput('+7 (776) 355 51 77')).toBe('+7 776 355 51 77')
  })
  it('10 цифр без 8: номер без кода', () => {
    expect(plannerPhoneInput('7763555177')).toBe('+7 776 355 51 77')
    let v = ''
    for (const ch of '7763555177') v = plannerPhoneInput(v + ch)
    expect(v).toBe('+7 776 355 51 77')
  })
})

describe('storedSalonPhone (телефон салона на сервере: старый и новый ввод хранятся одинаково)', () => {
  it('полный номер в любом виде → +7XXXXXXXXXX', () => {
    for (const raw of ['87763555177', '+77763555177', '+7 776 355 51 77', '77763555177', '8 (776) 355-51-77', '7763555177', ' +7 (776) 355 51 77 ']) {
      expect(storedSalonPhone(raw)).toBe('+77763555177')
    }
  })
  it('пусто или один префикс → пусто', () => {
    expect(storedSalonPhone('')).toBe('')
    expect(storedSalonPhone('   ')).toBe('')
    expect(storedSalonPhone('+7 ')).toBe('')
  })
  it('не казахстанский полный номер: сохраняется как набран, без отказа', () => {
    expect(storedSalonPhone(' 8 7252 12 34 5 ')).toBe('8 7252 12 34 5')
    expect(storedSalonPhone('+996 555 123 456')).toBe('+996 555 123 456')
  })
})

describe('salonPhoneDisplay (что видно в поле: сохранённый +7XXXXXXXXXX и номер из профиля)', () => {
  it('полный номер показывается по группам', () => {
    expect(salonPhoneDisplay('+77763555177')).toBe('+7 776 355 51 77')
    expect(salonPhoneDisplay('87763555177')).toBe('+7 776 355 51 77')
  })
  it('прочее показывается как есть', () => {
    expect(salonPhoneDisplay('')).toBe('')
    expect(salonPhoneDisplay('+7 776 35')).toBe('+7 776 35')
    expect(salonPhoneDisplay('+996 555 123 456')).toBe('+996 555 123 456')
  })
})

describe('manualBookingPhone (что сохраняется в записи)', () => {
  it('8XXXXXXXXXX → +7XXXXXXXXXX', () => {
    expect(manualBookingPhone('87763555177')).toEqual({ phone: '+77763555177' })
  })
  it('форматированный ввод формы → +7XXXXXXXXXX', () => {
    expect(manualBookingPhone('+7 776 355 51 77')).toEqual({ phone: '+77763555177' })
  })
  it('неполный номер: ошибка', () => {
    expect(manualBookingPhone('+7 776 35')).toEqual({ error: 'bad_phone' })
  })
  it('пусто: null', () => {
    expect(manualBookingPhone('  ')).toEqual({ phone: null })
  })
})

type B = { master_name: string | null; service_name: string }
const day = (...rows: [string | null, string][]): B[] => rows.map(([m, s]) => ({ master_name: m, service_name: s }))

describe('buildDayColumns (замечания 6 и 7: таблица под календарём)', () => {
  it('одна запись Ларисы на маникюр: ровно одна колонка Ларисы, без колонки Павла', () => {
    const cols = buildDayColumns(roster, day(['Лариса', 'Маникюр']), 'Без мастера')
    expect(cols.map((c) => c.key)).toEqual(['Лариса'])
  })
  it('мастер в нескольких услугах не размножается по колонкам', () => {
    const cols = buildDayColumns(roster, day(['Лариса', 'Маникюр'], ['Лариса', 'Окрашивание'], ['Павел', 'Укладка']), 'Без мастера')
    expect(cols.map((c) => c.key)).toEqual(['Лариса', 'Павел'])
  })
  it('категории-услуги не подписываются над мастером (Лариса не только маникюр)', () => {
    const cols = buildDayColumns(roster, day(['Лариса', 'Маникюр']), 'Без мастера')
    expect(cols[0].category).toBeNull()
  })
  it('салон админа, где у каждого мастера одна категория: подпись категории остаётся', () => {
    const admin = { services: [], masters: ['Айгерим', 'Динара', 'Нурлан'], masterCategories: [{ name: 'Маникюр', masters: ['Айгерим', 'Динара'] }, { name: 'Стрижка', masters: ['Нурлан'] }] }
    const cols = buildDayColumns(admin, day(['Нурлан', 'Стрижка'], ['Айгерим', 'Маникюр']), 'Без мастера')
    expect(cols).toEqual([
      { key: 'Айгерим', label: 'Айгерим', category: 'Маникюр' },
      { key: 'Нурлан', label: 'Нурлан', category: 'Стрижка' },
    ])
  })
  it('мастер из записи, которого нет в салоне, показан в конце; без мастера последней колонкой', () => {
    const cols = buildDayColumns(roster, day([null, 'Педикюр'], ['Саша', 'Дете линг'], ['Павел', 'Укладка']), 'Без мастера')
    expect(cols.map((c) => c.key)).toEqual(['Павел', 'Саша', 'Без мастера'])
  })
})

describe('defaultBookingTime (поле времени не пустое)', () => {
  const at = (iso: string) => new Date(iso).getTime()
  it('другой день: 10:00', () => {
    expect(defaultBookingTime('2026-12-30', at('2026-12-28T09:20:00Z'))).toBe('10:00')
  })
  it('сегодня 14:20 по Алматы: ближайшие полчаса, 14:30', () => {
    expect(defaultBookingTime('2026-12-28', at('2026-12-28T09:20:00Z'))).toBe('14:30')
  })
  it('сегодня ровно 14:00: 14:00', () => {
    expect(defaultBookingTime('2026-12-28', at('2026-12-28T09:00:00Z'))).toBe('14:00')
  })
  it('сегодня 23:50: следующие полчаса уже завтра, остаёмся в этом дне на 23:30', () => {
    expect(defaultBookingTime('2026-12-28', at('2026-12-28T18:50:00Z'))).toBe('23:30')
  })
})
