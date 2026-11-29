import { describe, it, expect } from 'vitest'
import { formatPackDate, packLeftText } from './DocPackOffer'

describe('doc pack texts', () => {
  const until = '2027-02-27T10:00:00.000Z'

  it('dates: ru/en with a month name and no year (no «г..»), kk in digits (no «M02»)', () => {
    expect(formatPackDate(until, 'ru')).toBe('27 февраля')
    expect(formatPackDate(until, 'en')).toBe('27 February')
    expect(formatPackDate(until, 'kk')).toBe('27.02.2027')
    expect(formatPackDate(null, 'ru')).toBe('')
  })

  it('"left in your pack" shows only when the free ones are gone and the pack is not empty', () => {
    expect(packLeftText('ru', { remaining: 0, limit: 3, resetsAt: '', credits: 7, creditsUntil: until })).toBe('Из пакета осталось: 7, до 27 февраля')
    expect(packLeftText('ru', { remaining: 1, limit: 3, resetsAt: '', credits: 7, creditsUntil: until })).toBeNull()
    expect(packLeftText('ru', { remaining: 0, limit: 3, resetsAt: '', credits: 0, creditsUntil: null })).toBeNull()
    expect(packLeftText('kk', { remaining: 0, limit: 3, resetsAt: '', credits: 2, creditsUntil: until })).toBe('Қалғаны: 2 құжат. 27.02.2027 дейін жарамды.')
  })
})
