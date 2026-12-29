import { describe, it, expect } from 'vitest'
import { shownTemplate, shouldLinkSalon, salonDraft, offersPlanner, openingStep } from './salonIntent'

const unlinked = (template: 'shop' | 'services' | 'other' | null) => ({ template, salonLinked: false })

describe('салон только по явному намерению', () => {
  it('«Продолжить настройку» у похожего черновика: не салон и без привязки', () => {
    expect(shownTemplate(unlinked(null), false)).toBeNull()
    expect(shouldLinkSalon(unlinked(null), false)).toBe(false)
  })
  it('?template=salon главнее угаданного по полям', () => {
    for (const t of [null, 'other', 'shop'] as const) expect(shownTemplate(unlinked(t), true)).toBe('salon')
  })
  it('вернулся после создания планировщика: карточка «Салон» и предложение связать, а не привязка молча', () => {
    expect(shouldLinkSalon(unlinked(null), false)).toBe(false)
    expect(offersPlanner(unlinked(null), shownTemplate(unlinked(null), true), true)).toBe(true)
    expect(openingStep(2, { chosenNow: false, offer: true })).toBe(2)
  })
  it('салон уже связан: привязывать нечего', () => {
    expect(shouldLinkSalon({ template: 'salon', salonLinked: true }, true)).toBe(false)
    expect(shownTemplate({ template: 'salon', salonLinked: true }, false)).toBe('salon')
  })
})

describe('черновик «Салон» без признака в адресе', () => {
  it('шаблон не определён, а свой салон есть: предлагаем связать кнопкой', () => {
    expect(offersPlanner(unlinked(null), null, true)).toBe(true)
    expect(offersPlanner(unlinked(null), null, false)).toBe(false)
  })
  it('салон выбран, но привязать не вышло: тоже предлагаем', () => {
    expect(offersPlanner(unlinked(null), 'salon', true)).toBe(true)
  })
  it('другое дело или уже связан: не навязываем', () => {
    for (const t of ['shop', 'services', 'other'] as const) expect(offersPlanner(unlinked(t), t, true)).toBe(false)
    expect(offersPlanner({ template: 'salon', salonLinked: true }, 'salon', true)).toBe(false)
  })
  it('«Продолжить» на /salon записывает выбор, даже когда планировщика ещё нет', () => {
    expect(shouldLinkSalon(unlinked('other'), true)).toBe(true)
  })
})

describe('на каком шаге открыть черновик', () => {
  it('салон только что связан или есть что связать: «О вас», даже если описание уже есть', () => {
    expect(openingStep(null, { chosenNow: true, offer: false })).toBe(2)
    expect(openingStep(4, { chosenNow: true, offer: false })).toBe(2)
    expect(openingStep(null, { chosenNow: false, offer: true })).toBe(2)
  })
  it('на «О вас» есть несохранённое: открываем его, даже если описание уже есть', () => {
    expect(openingStep(null, { chosenNow: false, offer: false, unsaved: true })).toBe(2)
    expect(openingStep(4, { chosenNow: false, offer: false, unsaved: true })).toBe(4)
  })
  it('шаг из адреса предложение не перебивает; иначе решает мастер', () => {
    expect(openingStep(4, { chosenNow: false, offer: true })).toBe(4)
    expect(openingStep(null, { chosenNow: false, offer: false })).toBeNull()
  })
})

describe('?template=salon без агента в адресе', () => {
  const a = (id: string, template: 'salon' | 'shop' | 'services' | 'other' | null, isDraft = true) => ({ id, name: id, isDraft, template, createdAt: `дата ${id}` })
  it('черновик, уже связанный с салоном, продолжаем сразу', () => {
    expect(salonDraft([a('x', null), a('s', 'salon')])).toEqual({ resume: 's', offer: [] })
  })
  it('непривязанный черновик не плодим молча: предлагаем продолжить', () => {
    expect(salonDraft([a('x', null), a('o', 'other'), a('m', 'shop'), a('u', 'services')])).toEqual({ resume: null, offer: [{ id: 'x', name: 'x', createdAt: 'дата x' }, { id: 'o', name: 'o', createdAt: 'дата o' }] })
  })
  it('запущенные агенты и чужие шаблоны не в счёт', () => {
    expect(salonDraft([a('live', 'salon', false), a('o', 'other', false), a('m', 'shop')])).toEqual({ resume: null, offer: [] })
    expect(salonDraft(undefined)).toEqual({ resume: null, offer: [] })
  })
})
