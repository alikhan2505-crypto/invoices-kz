import { describe, it, expect } from 'vitest'
import {
  resolveInvoiceVatType, resolveInvoiceKnp, isVatType,
  KNP_CHOICES, KNP_GOODS, KNP_SERVICES_DEFAULT, isRetiredKnp, isOfferedKnp, suggestKnp, knpForNewInvoice,
} from './invoiceTax'
import { COMMON_KNP } from './schetObrazec'
import { invoiceFlowDict } from './i18n/invoiceFlow'

describe('resolveInvoiceVatType', () => {
  it('prefers the value stored on the invoice over the profile', () => {
    expect(resolveInvoiceVatType({ vat_type: 'no_vat' }, { vat_type: 'vat_16' })).toBe('no_vat')
    expect(resolveInvoiceVatType({ vat_type: 'vat_16' }, { vat_type: 'no_vat' })).toBe('vat_16')
  })

  it('falls back to the profile for old invoices without a stored value', () => {
    expect(resolveInvoiceVatType({ vat_type: null }, { vat_type: 'vat_16' })).toBe('vat_16')
    expect(resolveInvoiceVatType({}, { vat_type: 'vat_0' })).toBe('vat_0')
  })

  it('falls back to no_vat when neither side has a usable value', () => {
    expect(resolveInvoiceVatType(null, null)).toBe('no_vat')
    expect(resolveInvoiceVatType({ vat_type: 'garbage' }, { vat_type: '' })).toBe('no_vat')
    expect(resolveInvoiceVatType(undefined, { vat_type: null })).toBe('no_vat')
  })
})

describe('resolveInvoiceKnp', () => {
  it('uses the stored three-digit KNP', () => {
    expect(resolveInvoiceKnp({ knp: '710' })).toBe('710')
    expect(resolveInvoiceKnp({ knp: '119' })).toBe('119')
  })

  // Уже выставленные счета печатаются как были (решение основателя 28.12):
  // сохранённый 849 и старые счета без КНП (до 02.11) остаются с 849.
  it('old invoices keep printing as they were: stored 849 and empty KNP stay 849', () => {
    expect(resolveInvoiceKnp({ knp: '849' })).toBe('849')
  })

  it('defaults to 849 when missing or malformed', () => {
    expect(resolveInvoiceKnp({ knp: null })).toBe('849')
    expect(resolveInvoiceKnp({})).toBe('849')
    expect(resolveInvoiceKnp(null)).toBe('849')
    expect(resolveInvoiceKnp({ knp: '84' })).toBe('849')
    expect(resolveInvoiceKnp({ knp: '8490' })).toBe('849')
    expect(resolveInvoiceKnp({ knp: '<b>1' })).toBe('849')
  })
})

describe('isVatType', () => {
  it('accepts only the three known modes', () => {
    expect(isVatType('no_vat')).toBe(true)
    expect(isVatType('vat_0')).toBe(true)
    expect(isVatType('vat_16')).toBe(true)
    expect(isVatType('vat_12')).toBe(false)
    expect(isVatType(null)).toBe(false)
    expect(isVatType(16)).toBe(false)
  })
})

// КНП 849 в действующей таблице Нацбанка нет, 119 это «прочие безвозмездные
// переводы»; в новых счетах их не предлагаем и не подставляем (решение 28.12).
describe('KNP choices for new invoices', () => {
  it('never offers 849 or 119', () => {
    expect(KNP_CHOICES).not.toContain('849')
    expect(KNP_CHOICES).not.toContain('119')
    expect(isRetiredKnp('849')).toBe(true)
    expect(isRetiredKnp('119')).toBe(true)
    expect(isRetiredKnp('710')).toBe(false)
  })

  it('offers goods 710, services 859/851/821 and the default 890, all from the checked NBK table', () => {
    for (const code of ['710', '859', '851', '821', '890']) expect(KNP_CHOICES).toContain(code)
    expect([...KNP_CHOICES]).toEqual(COMMON_KNP.map(k => k.code))
    expect(KNP_GOODS).toBe('710')
    expect(KNP_SERVICES_DEFAULT).toBe('890')
    expect(isOfferedKnp('859')).toBe(true)
    expect(isOfferedKnp('849')).toBe(false)
    expect(isOfferedKnp('')).toBe(false)
  })

  it('every language lists exactly these codes in the form', () => {
    for (const lang of ['ru', 'kk', 'en'] as const) {
      const codes = invoiceFlowDict[lang].knpOptions.map(o => o.value)
      expect(codes).toEqual([...KNP_CHOICES])
      for (const o of invoiceFlowDict[lang].knpOptions) expect(o.label.startsWith(o.value)).toBe(true)
    }
  })
})

describe('suggestKnp', () => {
  const product = (name = 'Бумага') => ({ name, price: 100, type: 'product' })
  const service = (name = 'Консультация') => ({ name, price: 100, type: 'service' })

  it('goods only -> 710', () => {
    expect(suggestKnp([product(), product('Картридж')])).toBe('710')
  })

  it('services only -> 890 (user is asked to check the code)', () => {
    expect(suggestKnp([service()])).toBe('890')
    expect(suggestKnp([{ name: 'Без типа', price: 5 }])).toBe('890')
  })

  it('goods and services together -> null: the user picks the code', () => {
    expect(suggestKnp([product(), service()])).toBeNull()
  })

  it('ignores the empty starter line', () => {
    expect(suggestKnp([product(), { name: '', price: 0, type: 'service' }])).toBe('710')
    expect(suggestKnp([{ name: '', price: 0, type: 'service' }])).toBe('890')
    expect(suggestKnp([])).toBe('890')
  })
})

describe('knpForNewInvoice', () => {
  const goods = [{ name: 'Товар', price: 1, type: 'product' }]
  const services = [{ name: 'Услуга', price: 1, type: 'service' }]
  const mixed = [...goods, ...services]

  it('keeps a valid chosen code', () => {
    expect(knpForNewInvoice('859', goods)).toBe('859')
    expect(knpForNewInvoice('710', services)).toBe('710')
  })

  it('replaces 849, 119, empty and malformed codes by the line types', () => {
    expect(knpForNewInvoice('849', goods)).toBe('710')
    expect(knpForNewInvoice('119', services)).toBe('890')
    expect(knpForNewInvoice(null, goods)).toBe('710')
    expect(knpForNewInvoice(undefined, services)).toBe('890')
    expect(knpForNewInvoice('<b>1', goods)).toBe('710')
  })

  it('mixed lines with no usable code fall back to 890 (no person to ask)', () => {
    expect(knpForNewInvoice('849', mixed)).toBe('890')
    expect(knpForNewInvoice(null, null)).toBe('890')
  })
})
