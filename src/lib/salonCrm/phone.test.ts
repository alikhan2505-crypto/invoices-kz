import { describe, expect, it } from 'vitest'
import { normalizePhone } from './phone'

describe('normalizePhone', () => {
  it.each([
    ['+7 701 123-45-67', '77011234567'],
    ['87011234567', '77011234567'],
    ['7011234567', '77011234567'],
    ['+77011234567', '77011234567'],
    ['+996 555 123 456', '996555123456'],
  ])('%s → %s', (input, expected) => {
    expect(normalizePhone(input)).toBe(expected)
  })

  it.each(['', '123', 'нет', null, undefined, 77011234567])('%s → null', (input) => {
    expect(normalizePhone(input)).toBeNull()
  })
})
