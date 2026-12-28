import { describe, it, expect } from 'vitest'
import { AGENT_TEMPLATES, TEMPLATE_KEYS, applyTemplate, detectTemplate, isTemplateKey, templateFields } from './agentTemplates'

const DEFAULTS = { tone: 'friendly', goal: 'answer_questions', collect_fields: ['name', 'phone'], salon_site_id: null }

describe('шаблоны', () => {
  it('четыре шаблона с настройками из спеки', () => {
    expect(TEMPLATE_KEYS).toEqual(['salon', 'shop', 'services', 'other'])
    expect(AGENT_TEMPLATES).toEqual({
      salon: { goal: 'book_appointment', tone: 'friendly', collect_fields: ['name', 'phone'] },
      shop: { goal: 'qualify_lead', tone: 'friendly', collect_fields: ['name', 'phone', 'city'] },
      services: { goal: 'qualify_lead', tone: 'professional', collect_fields: ['name', 'phone', 'purpose'] },
      other: { goal: 'answer_questions', tone: 'friendly', collect_fields: ['name', 'phone'] },
    })
  })
  it('салон без планировщика собирает заявку, а не записывает', () => {
    expect(templateFields('salon', false).goal).toBe('qualify_lead')
    expect(templateFields('salon', true).goal).toBe('book_appointment')
    expect(templateFields('shop', true).goal).toBe('qualify_lead')
  })
  it('isTemplateKey', () => {
    expect(isTemplateKey('salon')).toBe(true)
    for (const v of ['cafe', '', null, undefined, 1, 'toString']) expect(isTemplateKey(v)).toBe(false)
  })
})

describe('detectTemplate', () => {
  it('узнаёт каждый шаблон по полям агента', () => {
    for (const k of ['shop', 'services', 'other'] as const) {
      expect(detectTemplate({ ...templateFields(k, false), salon_site_id: null })).toBe(k)
    }
  })
  it('без привязки салоном не считается: «Другое» с целью «собирать заявки» и магазин без города выглядят так же', () => {
    expect(detectTemplate({ ...templateFields('salon', false), salon_site_id: null })).toBeNull()
    expect(detectTemplate({ ...AGENT_TEMPLATES.other, goal: 'qualify_lead', salon_site_id: null })).toBeNull()
  })
  it('привязанный салон: всегда салон, даже если поля правили', () => {
    expect(detectTemplate({ tone: 'caring', goal: 'answer_questions', collect_fields: ['budget'], salon_site_id: 's1' })).toBe('salon')
  })
  it('правка тона или цели не мешает узнать шаблон по собираемым данным', () => {
    expect(detectTemplate({ ...templateFields('services', false), tone: 'caring', salon_site_id: null })).toBe('services')
    expect(detectTemplate({ ...templateFields('shop', false), goal: 'answer_questions', salon_site_id: null })).toBe('shop')
  })
  it('старый агент с колонками по умолчанию: «Другое»; непонятный набор: null', () => {
    expect(detectTemplate(DEFAULTS)).toBe('other')
    expect(detectTemplate({ tone: 'caring', goal: 'answer_questions', collect_fields: ['name', 'phone'], salon_site_id: null })).toBeNull()
  })
})

describe('applyTemplate', () => {
  it('на чистом черновике пишет все поля шаблона', () => {
    expect(applyTemplate(DEFAULTS, 'services', false)).toEqual({
      goal: 'qualify_lead', tone: 'professional', collect_fields: ['name', 'phone', 'purpose'], collect_name: true, collect_phone: true,
    })
  })
  it('смена шаблона туда и обратно', () => {
    let row: Record<string, unknown> = { ...DEFAULTS }
    row = { ...row, ...applyTemplate(row, 'services', false) }
    row = { ...row, ...applyTemplate(row, 'shop', false) }
    expect(row).toMatchObject(AGENT_TEMPLATES.shop)
    row = { ...row, ...applyTemplate(row, 'other', false) }
    expect(row).toMatchObject(AGENT_TEMPLATES.other)
  })
  it('не затирает то, что владелец поменял в расширенных настройках', () => {
    const edited = { ...AGENT_TEMPLATES.services, tone: 'caring', collect_fields: ['name', 'phone', 'purpose'], salon_site_id: null }
    expect(applyTemplate(edited, 'shop', false)).not.toHaveProperty('tone')
    const custom = { ...AGENT_TEMPLATES.shop, collect_fields: ['name', 'phone', 'city', 'Размер'], salon_site_id: null }
    const patch = applyTemplate(custom, 'services', false)
    expect(patch).not.toHaveProperty('collect_fields')
    expect(patch).not.toHaveProperty('collect_name')
  })
  it('профессиональный тон, выбранный руками в магазине, остаётся при уходе в «Другое»', () => {
    const edited = { ...AGENT_TEMPLATES.shop, tone: 'professional', salon_site_id: null }
    const patch = applyTemplate(edited, 'other', false)
    expect(patch).not.toHaveProperty('tone')
    expect(patch.goal).toBe('answer_questions')
  })
  it('никогда не трогает название, описание и прочие поля', () => {
    const patch = applyTemplate({ ...DEFAULTS, name: 'X', business_description: 'Y' } as never, 'shop', false)
    expect(Object.keys(patch).sort()).toEqual(['collect_fields', 'collect_name', 'collect_phone', 'goal'])
  })
  it('салон появился позже: цель «заявка» меняется на «запись»', () => {
    const row = { ...templateFields('salon', false), salon_site_id: null }
    expect(applyTemplate(row, 'salon', true)).toEqual({ goal: 'book_appointment' })
  })
  it('салон привязывают к черновику с правленым тоном: цель становится записью, тон остаётся', () => {
    const row = { goal: 'qualify_lead', tone: 'caring', collect_fields: ['name', 'phone'], salon_site_id: null }
    expect(applyTemplate(row, 'salon', true)).toEqual({ goal: 'book_appointment' })
  })
  it('с салона без планировщика на «Другое»: цель возвращается, даже если прошлый выбор забыт', () => {
    const row = { ...templateFields('salon', false), salon_site_id: null }
    expect(applyTemplate(row, 'other', false, 'salon')).toEqual({ goal: 'answer_questions' })
    expect(applyTemplate(row, 'other', false)).toEqual({ goal: 'answer_questions' })
    expect(applyTemplate({ ...row, tone: 'caring' }, 'other', false)).toEqual({ goal: 'answer_questions' })
  })
  it('известно, что была карточка «Другое»: цель «собирать заявки» поставил владелец, она остаётся', () => {
    const row = { ...AGENT_TEMPLATES.other, goal: 'qualify_lead', salon_site_id: null }
    expect(applyTemplate(row, 'other', false, 'other')).toEqual({})
  })
  it('уход с салона возвращает поля', () => {
    const row = { ...templateFields('salon', true), salon_site_id: 's1' }
    expect(applyTemplate(row, 'other', false)).toEqual({ goal: 'answer_questions' })
  })
  it('повторный выбор того же шаблона ничего не пишет', () => {
    expect(applyTemplate({ ...templateFields('shop', false), salon_site_id: null }, 'shop', false)).toEqual({})
  })
})
