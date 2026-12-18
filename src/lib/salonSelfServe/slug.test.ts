import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { SALON_RESERVED_SLUGS, isValidSalonSlug, slugFromName, slugWithSuffix } from './slug'

describe('slugFromName', () => {
  it('latin name: lowercase, spaces become dashes', () => {
    expect(slugFromName('Kuralova Beauty')).toBe('kuralova-beauty')
  })
  it('russian and kazakh letters are transliterated', () => {
    expect(slugFromName('Щука')).toBe('schuka')
    expect(slugFromName('Сұлулық')).toBe('sululyk')
    expect(slugFromName('Барбершоп №1')).toBe('barbershop-1')
  })
  it('long names are cut to a valid 32-character address', () => {
    const s = slugFromName('Очень длинное название салона красоты в центре города')
    expect(s.length).toBeLessThanOrEqual(32)
    expect(isValidSalonSlug(s)).toBe(true)
  })
  it('too short or empty names get a safe prefix', () => {
    expect(slugFromName('AB')).toBe('salon-ab')
    expect(slugFromName('')).toBe('salon-1')
    expect(slugFromName('!!!')).toBe('salon-1')
  })
  it('reserved names get a suffix', () => {
    expect(slugFromName('Admin')).toBe('admin-salon')
    expect(slugFromName('Салон')).toBe('salon-salon')
  })
})

describe('isValidSalonSlug', () => {
  it('accepts the database format and rejects reserved names', () => {
    expect(isValidSalonSlug('kuralova4')).toBe(true)
    expect(isValidSalonSlug('ab')).toBe(false)
    expect(isValidSalonSlug('-abc')).toBe(false)
    expect(isValidSalonSlug('Kuralova')).toBe(false)
    expect(isValidSalonSlug('crm')).toBe(false)
  })
})

describe('slugWithSuffix', () => {
  it('appends -n and keeps the address within 32 characters', () => {
    expect(slugWithSuffix('kuralova', 2)).toBe('kuralova-2')
    const long = 'a'.repeat(32)
    const s = slugWithSuffix(long, 9)
    expect(s.length).toBeLessThanOrEqual(32)
    expect(s.endsWith('-9')).toBe(true)
  })
})

describe('reserved list parity with the database', () => {
  it('matches CHECK salon_sites_slug_reserved in salon_slug_reserve_crm.sql', () => {
    const sql = readFileSync(join(__dirname, '../../../supabase/migrations/salon_slug_reserve_crm.sql'), 'utf8')
    const m = sql.match(/add\s+constraint\s+salon_sites_slug_reserved\s+check\s*\(\s*slug\s+not\s+in\s*\(([^)]*)\)\s*\)/i)
    expect(m).not.toBeNull()
    const fromSql = [...m![1].matchAll(/'([^']*)'/g)].map((x) => x[1]).sort()
    expect([...SALON_RESERVED_SLUGS].sort()).toEqual(fromSql)
  })
})
