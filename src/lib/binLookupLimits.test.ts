import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createCounterDbFake, type FakeDb } from '@/lib/aiAgent/counterDbFake.test-util'
import { dayBucket, hourBucket, windowKey, WINDOW_SENTINEL_DAY } from '@/lib/windowLimits'
import {
  BIN_LOOKUP_EXTRAS_PER_DAY, BIN_LOOKUP_EXTRAS_PER_HOUR, BIN_LOOKUP_PER_DAY, BIN_LOOKUP_PER_HOUR,
  BIN_LOOKUP_SIGNED_DAILY_GLOBAL, claimBinLookupSlots, claimSignedRegistrySlot, signedRegistryDayKey,
} from './binLookupLimits'

// Потолки проверки по БИН на настоящем claimWindowSlot поверх фейка таблицы счётчиков.
const NOW = Date.parse('2026-12-15T10:00:00Z')
let db: FakeDb

const seed = (key: string, count: number) => db.rows.set(key, { key, day: WINDOW_SENTINEL_DAY, count })
const countOf = (key: string) => db.rows.get(key)?.count ?? 0

beforeEach(() => {
  db = createCounterDbFake()
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('claimBinLookupSlots: main request', () => {
  const hKey = () => windowKey('binlookup-h', 'u1', hourBucket(NOW))
  const dKey = () => windowKey('binlookup-d', 'u1', dayBucket(NOW))

  it('takes one hourly and one daily slot of the account', async () => {
    expect(await claimBinLookupSlots(db.client, 'u1', false, NOW)).toBe('ok')
    expect(countOf(hKey())).toBe(1)
    expect(countOf(dKey())).toBe(1)
  })

  it('hourly ceiling reached: limit, and the daily slot is not spent', async () => {
    seed(hKey(), BIN_LOOKUP_PER_HOUR)
    expect(await claimBinLookupSlots(db.client, 'u1', false, NOW)).toBe('limit')
    expect(countOf(dKey())).toBe(0)
  })

  it('daily ceiling reached: limit', async () => {
    seed(dKey(), BIN_LOOKUP_PER_DAY)
    expect(await claimBinLookupSlots(db.client, 'u1', false, NOW)).toBe('limit')
  })

  it('a broken counter is reported as error, so each route decides fail-open or fail-closed', async () => {
    db.fail.read = true
    expect(await claimBinLookupSlots(db.client, 'u1', false, NOW)).toBe('error')
  })
})

describe('claimBinLookupSlots: lazy ?extras=1 request', () => {
  const xhKey = () => windowKey('binlookup-xh', 'u1', hourBucket(NOW))
  const xdKey = () => windowKey('binlookup-xd', 'u1', dayBucket(NOW))

  it('goes to its own hourly and daily windows and never touches the main ones (one BIN = one main slot)', async () => {
    expect(await claimBinLookupSlots(db.client, 'u1', true, NOW)).toBe('ok')
    expect(countOf(xhKey())).toBe(1)
    expect(countOf(xdKey())).toBe(1)
    expect(countOf(windowKey('binlookup-h', 'u1', hourBucket(NOW)))).toBe(0)
    expect(countOf(windowKey('binlookup-d', 'u1', dayBucket(NOW)))).toBe(0)
  })

  it('has a daily cap per account: the hourly window alone no longer lets 120 x 24 through', async () => {
    expect(BIN_LOOKUP_EXTRAS_PER_DAY).toBeLessThan(BIN_LOOKUP_EXTRAS_PER_HOUR * 24)
    seed(xdKey(), BIN_LOOKUP_EXTRAS_PER_DAY)
    expect(await claimBinLookupSlots(db.client, 'u1', true, NOW)).toBe('limit')
  })

  it('hourly extras ceiling reached: limit, daily extras slot is not spent', async () => {
    seed(xhKey(), BIN_LOOKUP_EXTRAS_PER_HOUR)
    expect(await claimBinLookupSlots(db.client, 'u1', true, NOW)).toBe('limit')
    expect(countOf(xdKey())).toBe(0)
  })

  it('another account is not affected by the first one hitting its extras cap', async () => {
    seed(xdKey(), BIN_LOOKUP_EXTRAS_PER_DAY)
    expect(await claimBinLookupSlots(db.client, 'u2', true, NOW)).toBe('ok')
  })
})

describe('claimSignedRegistrySlot: global daily ceiling of all signed-in accounts', () => {
  it('one readable key per Almaty day, shared by every account', () => {
    expect(signedRegistryDayKey(NOW)).toBe('binlookup-signed-day:2026-12-15')
    // 19:00 UTC = полночь в Алматы: новый день, новый счётчик.
    expect(signedRegistryDayKey(Date.parse('2026-12-15T19:00:00Z'))).toBe('binlookup-signed-day:2026-12-16')
  })

  it('takes a slot and keeps the row out of the anonymous registry fuse (sentinel day)', async () => {
    expect(await claimSignedRegistrySlot(db.client, NOW)).toBe('ok')
    expect(await claimSignedRegistrySlot(db.client, NOW)).toBe('ok')
    const row = db.rows.get(signedRegistryDayKey(NOW))
    expect(row?.count).toBe(2)
    expect(row?.day).toBe(WINDOW_SENTINEL_DAY)
  })

  it('ceiling reached: busy', async () => {
    seed(signedRegistryDayKey(NOW), BIN_LOOKUP_SIGNED_DAILY_GLOBAL)
    expect(await claimSignedRegistrySlot(db.client, NOW)).toBe('busy')
  })

  it('a broken counter: error', async () => {
    db.fail.read = true
    expect(await claimSignedRegistrySlot(db.client, NOW)).toBe('error')
  })

  it('the ceiling is well above one account daily caps, so a single account cannot exhaust it alone', () => {
    expect(BIN_LOOKUP_SIGNED_DAILY_GLOBAL).toBeGreaterThan(BIN_LOOKUP_PER_DAY + BIN_LOOKUP_EXTRAS_PER_DAY)
  })
})
