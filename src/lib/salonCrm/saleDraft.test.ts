import { describe, expect, it } from 'vitest'
import { buildSaleDraft, formatAmount, visitComment } from './saleDraft'

const visit = {
  startsAt: '2026-12-15T10:00:00.000Z',
  serviceName: 'Маникюр',
  clientName: 'Айгуль',
  clientPhone: '+77011234567',
  amount: '5000',
  source: 'ai_draft' as const,
  masterName: 'Изабелла',
}

describe('formatAmount', () => {
  it.each([
    ['5000', '5000.00'],
    ['5000,5', '5000.50'],
    [4999.99, '4999.99'],
    [' 120 ', '120.00'],
  ])('%s → %s', (input, expected) => expect(formatAmount(input)).toBe(expected))

  it.each(['', '0', '-5', '5000.999', 'abc', null, undefined, '1e3'])('%s → null', (input) =>
    expect(formatAmount(input)).toBeNull())
})

describe('buildSaleDraft', () => {
  it('one service line, no warehouse, no VAT, document dated at the visit', () => {
    const d = buildSaleDraft('Жемчужина', visit, { counterpartyId: 'cp', itemId: 'it' })
    expect(d.header).toMatchObject({ doc_type: 'sale', doc_date: visit.startsAt, counterparty_id: 'cp', warehouse_id: null, vat_mode: 'none' })
    expect(d.lines).toEqual([
      { line_no: 1, tab: 'services', item_id: 'it', qty: '1.000', price: '5000.00', amount: '5000.00', vat_rate_code: 'novat', vat_amount: '0.00' },
    ])
  })

  it('refuses a bad amount instead of guessing', () => {
    expect(() => buildSaleDraft('S', { ...visit, amount: '0' }, { counterpartyId: 'cp', itemId: 'it' })).toThrow('bad_amount')
  })
})

describe('visitComment', () => {
  it('marks agent-prepared visits and shows Almaty time', () => {
    const c = visitComment('Жемчужина', visit)
    expect(c).toContain('2026-12-15 15:00')
    expect(c).toContain('подготовлено ИИ-агентом')
    expect(c).toContain('мастер Изабелла')
  })

  it('a manual booking is not labeled as agent-made', () => {
    expect(visitComment('S', { ...visit, source: 'manual', masterName: null })).toContain('внесена вручную')
    expect(visitComment('S', { ...visit, source: 'manual', masterName: null })).not.toContain('ИИ-агентом')
  })
})
