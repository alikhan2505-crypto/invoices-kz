import { describe, it, expect, beforeEach, vi } from 'vitest'
import { consumeDocsTrialIntent, DOCS_TRIAL_INTENT_KEY, DOCS_TRIAL_INTENT_TTL_MS, isDocsTrialTool, markDocsTrialIntent } from './docsTrial'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v) },
      removeItem: (k: string) => { store.delete(k) },
    },
  })
})

describe('docs trial (29.11.2026)', () => {
  it('only КП, АВР and накладная tools qualify', () => {
    for (const t of ['kp', 'avr', 'nakladnaya']) expect(isDocsTrialTool(t)).toBe(true)
    for (const t of ['schet', 'kontragent', 'margin', 'none', '', null, undefined, 42]) expect(isDocsTrialTool(t)).toBe(false)
  })

  it('a fresh limit-click mark is honoured once, then gone', () => {
    markDocsTrialIntent(1_000)
    expect(store.has(DOCS_TRIAL_INTENT_KEY)).toBe(true)
    expect(consumeDocsTrialIntent(1_000 + 60_000)).toBe(true)
    expect(consumeDocsTrialIntent(1_000 + 60_000)).toBe(false)
  })

  it('a stale or garbage mark is ignored (and removed)', () => {
    markDocsTrialIntent(1_000)
    expect(consumeDocsTrialIntent(1_000 + DOCS_TRIAL_INTENT_TTL_MS + 1)).toBe(false)
    store.set(DOCS_TRIAL_INTENT_KEY, 'abc')
    expect(consumeDocsTrialIntent(5_000)).toBe(false)
    expect(store.has(DOCS_TRIAL_INTENT_KEY)).toBe(false)
  })

  it('blocked storage never throws', () => {
    vi.stubGlobal('window', { localStorage: { getItem: () => { throw new Error('denied') }, setItem: () => { throw new Error('denied') }, removeItem: () => {} } })
    expect(() => markDocsTrialIntent()).not.toThrow()
    expect(consumeDocsTrialIntent()).toBe(false)
  })
})
