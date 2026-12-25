import { describe, expect, it } from 'vitest'
import { NEW_YEAR_COPY, NEW_YEAR_ON, newYearPhase, resolveNewYearPhase, serverNewYearPhase, toolsLangFromPath } from './newYear'

// Время по Алматы (UTC+5) → Date.
const almaty = (iso: string) => new Date(`${iso}+05:00`)

describe('newYearPhase', () => {
  it('до 20 декабря ничего', () => {
    expect(newYearPhase(almaty('2026-12-19T23:59:59'))).toBeNull()
  })
  it('с 20 по 31 декабря «С наступающим»', () => {
    expect(newYearPhase(almaty('2026-12-20T00:00:00'))).toBe('before')
    expect(newYearPhase(almaty('2026-12-25T12:00:00'))).toBe('before')
    expect(newYearPhase(almaty('2026-12-31T23:59:59'))).toBe('before')
  })
  it('с 1 по 7 января «С Новым годом»', () => {
    expect(newYearPhase(almaty('2027-01-01T00:00:00'))).toBe('after')
    expect(newYearPhase(almaty('2027-01-07T23:59:59'))).toBe('after')
  })
  it('8 января само выключается', () => {
    expect(newYearPhase(almaty('2027-01-08T00:00:00'))).toBeNull()
    expect(newYearPhase(almaty('2027-02-01T00:00:00'))).toBeNull()
  })
})

describe('resolveNewYearPhase', () => {
  const dec25 = almaty('2026-12-25T12:00:00')
  it('гейт выключен: без ?ny ничего', () => {
    expect(resolveNewYearPhase(dec25, '', false)).toBeNull()
    expect(resolveNewYearPhase(dec25, '?ny=0', false)).toBeNull()
  })
  it('?ny=1 показывает по календарю', () => {
    expect(resolveNewYearPhase(dec25, '?ny=1', false)).toBe('before')
    expect(resolveNewYearPhase(almaty('2027-01-09T10:00:00'), '?ny=1', false)).toBeNull()
  })
  it('?ny=before / ?ny=after показывают нужную надпись', () => {
    expect(resolveNewYearPhase(dec25, '?ny=after', false)).toBe('after')
    expect(resolveNewYearPhase(almaty('2027-01-03T10:00:00'), '?ny=before', false)).toBe('before')
  })
  it('гейт включён: по календарю', () => {
    expect(resolveNewYearPhase(dec25, '', true)).toBe('before')
    expect(resolveNewYearPhase(almaty('2027-01-08T00:00:00'), '', true)).toBeNull()
  })
  it('серверная фаза следует гейту', () => {
    expect(serverNewYearPhase(dec25, false)).toBeNull()
    expect(serverNewYearPhase(dec25, true)).toBe('before')
    expect(serverNewYearPhase(dec25)).toBe(NEW_YEAR_ON ? 'before' : null)
  })
})

describe('тексты', () => {
  it('на всех языках, без тире и эмодзи, с годом', () => {
    for (const lang of ['ru', 'kk', 'en'] as const) {
      for (const phase of ['before', 'after'] as const) {
        const s = NEW_YEAR_COPY[lang][phase]
        expect(s).toContain('2027')
        expect(s).not.toMatch(/[—–]|--/)
        expect(s).not.toMatch(/\p{Extended_Pictographic}/u)
      }
    }
  })
})

describe('toolsLangFromPath', () => {
  it('язык из адреса /tools', () => {
    expect(toolsLangFromPath('/tools/avr')).toBe('ru')
    expect(toolsLangFromPath('/tools')).toBe('ru')
    expect(toolsLangFromPath('/tools/kk/avr')).toBe('kk')
    expect(toolsLangFromPath('/tools/en')).toBe('en')
    expect(toolsLangFromPath(null)).toBe('ru')
  })
})
