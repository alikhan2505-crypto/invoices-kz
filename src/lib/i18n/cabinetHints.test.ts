import { describe, expect, it } from 'vitest'
import { avrToolHref, CABINET_HINTS_TEXTS, cabinetHintsLang } from './cabinetHints'

const render = (v: string | ((n: number) => string)) => (typeof v === 'function' ? v(5) : v)

describe('cabinet hints texts', () => {
  it('kk has every ru key', () => {
    expect(Object.keys(CABINET_HINTS_TEXTS.kk).sort()).toEqual(Object.keys(CABINET_HINTS_TEXTS.ru).sort())
  })

  it('no dashes, emoji or empty strings in either language', () => {
    for (const lang of ['ru', 'kk'] as const) {
      for (const [key, v] of Object.entries(CABINET_HINTS_TEXTS[lang])) {
        const text = render(v)
        expect(text.trim(), `${lang}.${key}`).not.toBe('')
        expect(text, `${lang}.${key}`).not.toMatch(/[—–]|\p{Extended_Pictographic}/u)
      }
    }
  })

  it('limits are inserted into kk texts', () => {
    expect(CABINET_HINTS_TEXTS.kk.watchBody(50)).toContain('50 БСН-ге дейін')
    expect(CABINET_HINTS_TEXTS.kk.watchLimit(5)).toBe('Қазір бақылауда 5 БСН бар. Бұл тарифіңіздегі шекті сан.')
  })

  it('shows hints for ru and kk only, act tool in the same language', () => {
    expect(cabinetHintsLang('ru')).toBe('ru')
    expect(cabinetHintsLang('kk')).toBe('kk')
    expect(cabinetHintsLang('en')).toBeNull()
    expect(avrToolHref('kk')).toBe('/tools/kk/avr')
    expect(avrToolHref('ru')).toBe('/tools/avr')
  })
})
