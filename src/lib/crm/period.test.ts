import { afterEach, describe, it, expect, vi } from 'vitest'
import {
  CRM_TZ, almatyDate, almatyMonth, formatDateTime, formatDay, isoToLocalInput, localInputToIso, monthBounds, shiftMonth,
} from './period'

describe('CRM_TZ', () => {
  it('is Asia/Almaty only', () => {
    expect(CRM_TZ).toBe('Asia/Almaty')
  })
})

describe('almatyDate (пункт 8 приёмки)', () => {
  it('01:30 по Алматы 1 декабря относится к декабрю', () => {
    expect(almatyDate('2026-11-30T20:30:00Z')).toBe('2026-12-01')
    expect(almatyMonth('2026-11-30T20:30:00Z')).toBe('2026-12')
  })

  it('handles the day boundary at 19:00 UTC', () => {
    expect(almatyDate('2026-10-31T19:00:00Z')).toBe('2026-11-01')
    expect(almatyDate('2026-11-30T18:59:59Z')).toBe('2026-11-30')
  })

  it('accepts offsets and Date objects', () => {
    expect(almatyDate('2026-11-01T00:00:00+05:00')).toBe('2026-11-01')
    expect(almatyDate('2026-11-27T12:00:00+05:00')).toBe('2026-11-27')
    expect(almatyDate(new Date(Date.UTC(2026, 10, 30, 20, 30)))).toBe('2026-12-01')
    expect(almatyMonth('2026-11-10T10:00:00+05:00')).toBe('2026-11')
  })

  it('follows tzdata across the 01.03.2024 switch from UTC+6 to UTC+5', () => {
    // до перехода UTC+6: 18:30Z 28.02 = 00:30 29.02
    expect(almatyDate('2024-02-28T18:30:00Z')).toBe('2024-02-29')
    // после перехода UTC+5: 18:30Z 29.02 = 23:30 29.02, 18:30Z 01.03 = 23:30 01.03
    expect(almatyDate('2024-02-29T18:30:00Z')).toBe('2024-02-29')
    expect(almatyDate('2024-03-01T18:30:00Z')).toBe('2024-03-01')
    expect(almatyDate('2024-03-01T19:00:00Z')).toBe('2024-03-02')
  })

  it('rejects invalid input and date-times without a zone', () => {
    expect(() => almatyDate('not a date')).toThrow(RangeError)
    expect(() => almatyDate(new Date(NaN))).toThrow(RangeError)
    // без зоны JS читает время в поясе браузера: результат зависел бы от машины
    expect(() => almatyDate('2026-12-01T01:30')).toThrow(RangeError)
    expect(() => almatyDate('2026-12-01 01:30:00')).toThrow(RangeError)
  })
})

describe('monthBounds', () => {
  it('returns first and last day', () => {
    expect(monthBounds('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' })
    expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
    expect(monthBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' })
  })

  it('rejects malformed months', () => {
    expect(() => monthBounds('2026-13')).toThrow(RangeError)
    expect(() => monthBounds('2026-1')).toThrow(RangeError)
    expect(() => monthBounds('2026-11-01')).toThrow(RangeError)
  })
})

describe('localInputToIso / isoToLocalInput', () => {
  it('reads datetime-local as Almaty wall time (UTC+5)', () => {
    expect(localInputToIso('2026-12-01T01:30')).toBe('2026-12-01T01:30:00+05:00')
    expect(almatyDate(localInputToIso('2026-12-01T01:30'))).toBe('2026-12-01')
    expect(localInputToIso('2026-11-10T10:00:45')).toBe('2026-11-10T10:00:45+05:00')
  })

  it('round-trips', () => {
    expect(isoToLocalInput('2026-12-01T01:30:00+05:00')).toBe('2026-12-01T01:30')
    expect(isoToLocalInput('2026-11-30T20:30:00Z')).toBe('2026-12-01T01:30')
    expect(isoToLocalInput('2026-11-30T20:30:00.000+00:00')).toBe('2026-12-01T01:30')
    expect(isoToLocalInput(localInputToIso('2026-11-27T12:00'))).toBe('2026-11-27T12:00')
  })

  it('uses the historical offset before 01.03.2024 instead of a wrong +05:00', () => {
    expect(localInputToIso('2024-01-15T10:00')).toBe('2024-01-15T10:00:00+06:00')
    expect(isoToLocalInput('2024-01-15T04:00:00Z')).toBe('2024-01-15T10:00')
  })

  it('rejects malformed input', () => {
    expect(() => localInputToIso('2026-12-01')).toThrow(RangeError)
    expect(() => localInputToIso('2026-12-01T25:00')).toThrow(RangeError)
    expect(() => localInputToIso('2026-02-30T10:00')).toThrow(RangeError)
    expect(() => isoToLocalInput('garbage')).toThrow(RangeError)
  })
})

describe('display helpers', () => {
  it('formats days and moments in Almaty time', () => {
    expect(formatDay('2026-11-27')).toBe('27.11.2026')
    expect(formatDay('not a date')).toBe('not a date')
    expect(formatDateTime('2026-11-30T20:30:00Z')).toBe('01.12.2026 01:30')
  })

  it('moves between months across the year', () => {
    expect(shiftMonth('2026-11', 1)).toBe('2026-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-11', -23)).toBe('2024-12')
    expect(() => shiftMonth('2026-13', 1)).toThrow(RangeError)
  })
})

// Устройство со старыми данными поясов считает Алматы UTC+6 и после 01.03.2024. Подменяем Intl
// на такое устройство: даты после перехода не должны от него зависеть.
describe('a device with outdated time zone data', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('still uses UTC+5 since 01.03.2024 and the historical offset before it', async () => {
    const RealFormat = Intl.DateTimeFormat
    vi.stubGlobal('Intl', {
      ...Intl,
      DateTimeFormat: function (locale: string, options: Intl.DateTimeFormatOptions) {
        // Etc/GMT-6 = UTC+6 в любой момент
        return new RealFormat(locale, { ...options, timeZone: 'Etc/GMT-6' })
      },
    })
    vi.resetModules()
    const old = await import('./period')

    expect(old.localInputToIso('2026-12-01T00:00')).toBe('2026-12-01T00:00:00+05:00')
    expect(old.almatyDate('2026-11-30T19:00:00Z')).toBe('2026-12-01')
    expect(old.almatyDate('2026-11-30T18:59:59Z')).toBe('2026-11-30')
    expect(old.isoToLocalInput('2026-11-30T19:00:00Z')).toBe('2026-12-01T00:00')
    // контроль: подмена действует, прежний пояс берётся из Intl
    expect(old.localInputToIso('2024-01-15T10:00')).toBe('2024-01-15T10:00:00+06:00')
  })

  it('agrees with up-to-date tzdata around the 2024 switch', () => {
    // 01.03.2024 00:00 UTC+6 часы перевели на 29.02.2024 23:00 UTC+5
    expect(isoToLocalInput('2024-02-29T17:59:00Z')).toBe('2024-02-29T23:59')
    expect(isoToLocalInput('2024-02-29T18:00:00Z')).toBe('2024-02-29T23:00')
    expect(isoToLocalInput('2024-02-29T19:00:00Z')).toBe('2024-03-01T00:00')
    const real = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Almaty', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
    })
    for (let h = -30; h <= 30; h++) {
      const at = new Date(Date.UTC(2024, 1, 29, 18) + h * 3600_000)
      expect(isoToLocalInput(at.toISOString())).toBe(real.format(at).replace(' ', 'T'))
    }
  })
})
