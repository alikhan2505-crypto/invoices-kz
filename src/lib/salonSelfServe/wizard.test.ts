import { describe, it, expect } from 'vitest'
import { buildMasterCategories, emptyWizard, parseWizardInput, wizardFromSalon, SERVICE_PRESETS } from './wizard'

const base = {
  name: 'Kuralova Beauty',
  city: 'Шымкент',
  phone: '+77001112233',
  services: [
    { name: 'Маникюр', price: '8 000', duration: '90' },
    { name: 'Стрижка', price: '15000', duration: '' },
    { name: '', price: '', duration: '' },
  ],
  masters: [
    { name: 'Айгерим', services: ['Маникюр'] },
    { name: 'Нурлан', services: ['Стрижка', 'Несуществующая'] },
    { name: '', services: [] },
  ],
  workingHours: 'Пн–Сб 10:00–20:00',
}

describe('parseWizardInput', () => {
  it('builds SalonData: empty rows skipped, spaces removed from prices, categories from checkboxes', () => {
    const r = parseWizardInput(base)
    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.salon).toEqual({
      name: 'Kuralova Beauty',
      city: 'Шымкент',
      address: '',
      phone: '+77001112233',
      services: [{ name: 'Маникюр', price: '8000', duration: '90' }, { name: 'Стрижка', price: '15000' }],
      masters: ['Айгерим', 'Нурлан'],
      masterCategories: [{ name: 'Маникюр', masters: ['Айгерим'] }, { name: 'Стрижка', masters: ['Нурлан'] }],
      workingHours: 'Пн–Сб 10:00–20:00',
    })
  })

  it('no name or too long name: bad_name', () => {
    expect(parseWizardInput({ ...base, name: '  ' })).toEqual({ ok: false, error: 'bad_name' })
    expect(parseWizardInput({ ...base, name: 'x'.repeat(81) })).toEqual({ ok: false, error: 'bad_name' })
    expect(parseWizardInput(null)).toEqual({ ok: false, error: 'bad_name' })
  })

  it('services: none, price not digits, duplicate names, too many: bad_services', () => {
    expect(parseWizardInput({ ...base, services: [] })).toEqual({ ok: false, error: 'bad_services' })
    expect(parseWizardInput({ ...base, services: [{ name: 'Маникюр', price: '8к', duration: '' }] })).toEqual({ ok: false, error: 'bad_services' })
    expect(parseWizardInput({ ...base, services: [{ name: 'Маникюр', price: '1', duration: '' }, { name: 'маникюр', price: '2', duration: '' }] })).toEqual({ ok: false, error: 'bad_services' })
    const many = Array.from({ length: 61 }, (_, i) => ({ name: `У${i}`, price: '1', duration: '' }))
    expect(parseWizardInput({ ...base, services: many })).toEqual({ ok: false, error: 'bad_services' })
  })

  it('too long city, phone, hours or master name: bad_field', () => {
    expect(parseWizardInput({ ...base, city: 'x'.repeat(61) })).toEqual({ ok: false, error: 'bad_field' })
    expect(parseWizardInput({ ...base, phone: '1'.repeat(21) })).toEqual({ ok: false, error: 'bad_field' })
    expect(parseWizardInput({ ...base, workingHours: 'x'.repeat(121) })).toEqual({ ok: false, error: 'bad_field' })
    expect(parseWizardInput({ ...base, masters: [{ name: 'x'.repeat(41), services: [] }] })).toEqual({ ok: false, error: 'bad_field' })
  })

  it('no masters and no hours: those keys are left out', () => {
    const r = parseWizardInput({ ...base, masters: [], workingHours: '' })
    expect(r.ok && r.salon.masters).toBeUndefined()
    expect(r.ok && r.salon.masterCategories).toBeUndefined()
    expect(r.ok && r.salon.workingHours).toBeUndefined()
  })
})

describe('перерыв между клиентами', () => {
  const brk = (breakMinutes: unknown) => parseWizardInput({ ...base, breakMinutes })
  it('целое 0–120 сохраняется числом, пустое поле значит 15', () => {
    for (const [typed, saved] of [['20', 20], [' 0 ', 0], ['120', 120], ['', 15]] as const) expect(brk(typed)).toMatchObject({ ok: true, salon: { breakMinutes: saved } })
  })
  it('старая страница поле не прислала: ключа нет, сохранённое не затирается', () => {
    const r = parseWizardInput(base)
    expect(r.ok && 'breakMinutes' in r.salon).toBe(false)
  })
  it('больше 120, дробь, минус, текст: bad_field', () => {
    for (const bad of ['121', '7.5', '-5', 'пять', 10, null]) expect(brk(bad)).toEqual({ ok: false, error: 'bad_field' })
  })
  it('в форме у старого салона и нового 15, у настроенного своё', () => {
    const salon = { name: 'С', city: '', address: '', phone: '', services: [] }
    expect(wizardFromSalon(salon).breakMinutes).toBe('15')
    expect(wizardFromSalon({ ...salon, breakMinutes: 0 }).breakMinutes).toBe('0')
    expect(emptyWizard().breakMinutes).toBe('15')
  })
})

describe('buildMasterCategories', () => {
  it('drops services nobody does', () => {
    expect(buildMasterCategories([{ name: 'A', price: '1' }, { name: 'B', price: '1' }], [{ name: 'M', services: ['A'] }]))
      .toEqual([{ name: 'A', masters: ['M'] }])
  })
})

describe('wizardFromSalon', () => {
  it('turns SalonData back into form fields (round trip)', () => {
    const r = parseWizardInput(base)
    if (!r.ok) throw new Error('parse failed')
    const back = wizardFromSalon(r.salon)
    expect(back).toEqual({
      name: 'Kuralova Beauty',
      city: 'Шымкент',
      phone: '+77001112233',
      services: [{ name: 'Маникюр', price: '8000', duration: '90' }, { name: 'Стрижка', price: '15000', duration: '' }],
      masters: [{ name: 'Айгерим', services: ['Маникюр'] }, { name: 'Нурлан', services: ['Стрижка'] }],
      workingHours: 'Пн–Сб 10:00–20:00',
      breakMinutes: '15',
    })
  })
})

describe('presets and empty form', () => {
  it('every preset parses as valid services', () => {
    for (const services of Object.values(SERVICE_PRESETS)) {
      expect(parseWizardInput({ ...emptyWizard(), name: 'Салон Тест', services }).ok).toBe(true)
    }
  })
})
