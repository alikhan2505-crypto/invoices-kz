import { describe, it, expect } from 'vitest'
import { shownTemplate, shouldLinkSalon, salonDraft } from './salonIntent'

const unlinked = (template: 'shop' | 'services' | 'other' | null) => ({ template, salonLinked: false })

describe('салон только по явному намерению', () => {
  it('«Продолжить настройку» у похожего черновика: не салон и без привязки', () => {
    expect(shownTemplate(unlinked(null), false)).toBeNull()
    expect(shouldLinkSalon(unlinked(null), false, true)).toBe(false)
  })
  it('?template=salon главнее угаданного по полям', () => {
    for (const t of [null, 'other', 'shop'] as const) {
      expect(shownTemplate(unlinked(t), true)).toBe('salon')
      expect(shouldLinkSalon(unlinked(t), true, true)).toBe(true)
    }
  })
  it('салона нет или он уже связан: привязывать нечего', () => {
    expect(shouldLinkSalon(unlinked(null), true, false)).toBe(false)
    expect(shouldLinkSalon({ template: 'salon', salonLinked: true }, true, true)).toBe(false)
    expect(shownTemplate({ template: 'salon', salonLinked: true }, false)).toBe('salon')
  })
})

describe('?template=salon без агента в адресе', () => {
  const a = (id: string, template: 'salon' | 'shop' | 'services' | 'other' | null, isDraft = true) => ({ id, name: id, isDraft, template })
  it('черновик, уже связанный с салоном, продолжаем сразу', () => {
    expect(salonDraft([a('x', null), a('s', 'salon')])).toEqual({ resume: 's', offer: [] })
  })
  it('непривязанный черновик не плодим молча: предлагаем продолжить', () => {
    expect(salonDraft([a('x', null), a('o', 'other'), a('m', 'shop'), a('u', 'services')])).toEqual({ resume: null, offer: [{ id: 'x', name: 'x' }, { id: 'o', name: 'o' }] })
  })
  it('запущенные агенты и чужие шаблоны не в счёт', () => {
    expect(salonDraft([a('live', 'salon', false), a('o', 'other', false), a('m', 'shop')])).toEqual({ resume: null, offer: [] })
    expect(salonDraft(undefined)).toEqual({ resume: null, offer: [] })
  })
})
