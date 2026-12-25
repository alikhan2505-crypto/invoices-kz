import { describe, it, expect } from 'vitest'
import {
  isPayingProfile, normalizedBin, pickHint, previewHint, previewPage,
  type HintFacts, type HintInvoice, type HintState,
} from './rules'
import { cabinetHintsOpenFor, CABINET_HINTS_ADMIN_ONLY } from './config'

const NOW = new Date('2026-12-21T10:00:00Z')
const hoursAgo = (h: number) => new Date(NOW.getTime() - h * 3_600_000).toISOString()
const daysAgo = (d: number) => hoursAgo(d * 24)
// timestamp without time zone, как отдаёт PostgREST колонки invoices: без смещения, в UTC.
const naiveDaysAgo = (d: number) => daysAgo(d).replace('Z', '')

const inv = (patch: Partial<HintInvoice> = {}): HintInvoice => ({
  id: 'i1', status: 'sent', viewed_at: null, client_bin: '123456789012', client_name: 'ТОО Ромашка', ...patch,
})

const facts = (patch: Partial<HintFacts> = {}): HintFacts => ({
  profile: { plan: 'free' },
  invoiceCount: 3,
  avrCount: 0,
  watchCount: 0,
  watchAvailable: true,
  watchLimit: 5,
  mailable: true,
  invoice: null,
  states: [],
  ...patch,
})

const state = (hint: HintState['hint'], patch: Partial<HintState> = {}): HintState => ({
  hint, first_shown_at: hoursAgo(10), clicked_at: null, dismissed_at: null, ...patch,
})

describe('avr on /history', () => {
  it('3 invoices, no acts, Free: shows avr', () => {
    expect(pickHint('history', facts(), NOW)?.key).toBe('avr')
  })
  it('fewer than 3 invoices: nothing', () => {
    expect(pickHint('history', facts({ invoiceCount: 2 }), NOW)).toBeNull()
  })
  it('already made an act: nothing', () => {
    expect(pickHint('history', facts({ avrCount: 1 }), NOW)).toBeNull()
  })
  it('active Basic (paying): nothing', () => {
    const profile = { plan: 'basic', plan_expires_at: daysAgo(-10) }
    expect(pickHint('history', facts({ profile }), NOW)).toBeNull()
  })
  it('Pro: nothing', () => {
    expect(pickHint('history', facts({ profile: { plan: 'pro', plan_expires_at: null } }), NOW)).toBeNull()
  })
  it('expired Basic counts as not paying', () => {
    const profile = { plan: 'basic', plan_expires_at: naiveDaysAgo(1) }
    expect(pickHint('history', facts({ profile }), NOW)?.key).toBe('avr')
  })
  it('trial with documents opened: acts are already in the cabinet, nothing', () => {
    const profile = { plan: 'free', trial_expires_at: daysAgo(-3), trial_docs: true }
    expect(pickHint('history', facts({ profile }), NOW)).toBeNull()
  })
  it('admin without a plan: the admin override is ignored, avr shows', () => {
    expect(pickHint('history', facts({ profile: { plan: 'free', is_admin: true } }), NOW)?.key).toBe('avr')
  })
  it('history never offers invoice hints', () => {
    expect(pickHint('history', facts({ invoiceCount: 0, invoice: inv({ status: 'overdue' }) }), NOW)).toBeNull()
  })
})

describe('reminder on /invoice', () => {
  it('overdue without viewed_at: overdue variant', () => {
    const h = pickHint('invoice', facts({ invoice: inv({ status: 'overdue' }) }), NOW)
    expect(h).toMatchObject({ key: 'reminder', variant: 'overdue', invoiceId: 'i1' })
  })
  it('overdue the client opened: viewed variant', () => {
    const h = pickHint('invoice', facts({ invoice: inv({ status: 'overdue', viewed_at: naiveDaysAgo(1) }) }), NOW)
    expect(h).toMatchObject({ key: 'reminder', variant: 'viewed' })
  })
  it('viewed 4 days ago: viewed variant', () => {
    const h = pickHint('invoice', facts({ invoice: inv({ status: 'viewed', viewed_at: naiveDaysAgo(4) }) }), NOW)
    expect(h).toMatchObject({ key: 'reminder', variant: 'viewed' })
  })
  it('viewed 2 days ago: not yet, falls through to bin_watch', () => {
    const h = pickHint('invoice', facts({ invoice: inv({ status: 'viewed', viewed_at: naiveDaysAgo(2) }) }), NOW)
    expect(h?.key).toBe('bin_watch')
  })
  it('paid: no reminder', () => {
    const h = pickHint('invoice', facts({ watchCount: 1, invoice: inv({ status: 'paid', viewed_at: naiveDaysAgo(9) }) }), NOW)
    expect(h).toBeNull()
  })
  it('shown to paying customers too', () => {
    const h = pickHint('invoice', facts({ profile: { plan: 'pro', plan_expires_at: null }, invoice: inv({ status: 'overdue' }) }), NOW)
    expect(h?.key).toBe('reminder')
  })
})

describe('bin_watch on /invoice', () => {
  it('12-digit BIN and nothing watched: offers this BIN with the limit', () => {
    const h = pickHint('invoice', facts({ watchLimit: 50, invoice: inv({ client_bin: '1234 5678 9012' }) }), NOW)
    expect(h).toMatchObject({ key: 'bin_watch', bin: '123456789012', watchLimit: 50, invoiceId: 'i1' })
  })
  it('already watching something: nothing', () => {
    expect(pickHint('invoice', facts({ watchCount: 1, invoice: inv() }), NOW)).toBeNull()
  })
  it('BIN of 11 digits: nothing', () => {
    expect(pickHint('invoice', facts({ invoice: inv({ client_bin: '12345678901' }) }), NOW)).toBeNull()
  })
  it('watching unavailable: nothing', () => {
    expect(pickHint('invoice', facts({ watchAvailable: false, invoice: inv() }), NOW)).toBeNull()
  })
  it('has an address for the mail: no variant', () => {
    expect(pickHint('invoice', facts({ invoice: inv() }), NOW)?.variant).toBeNull()
  })
  it('no address for the mail (WhatsApp login): no_email variant with the same BIN', () => {
    const h = pickHint('invoice', facts({ mailable: false, invoice: inv() }), NOW)
    expect(h).toMatchObject({ key: 'bin_watch', variant: 'no_email', bin: '123456789012' })
  })
  it('reminder dismissed: bin_watch takes its place', () => {
    const h = pickHint('invoice', facts({
      invoice: inv({ status: 'overdue' }),
      states: [state('reminder', { dismissed_at: hoursAgo(1) })],
    }), NOW)
    expect(h?.key).toBe('bin_watch')
  })
})

describe('frequency', () => {
  it('started 10 hours ago and untouched: still visible', () => {
    expect(pickHint('history', facts({ states: [state('avr')] }), NOW)?.key).toBe('avr')
  })
  it('started 73 hours ago: gone for good', () => {
    expect(pickHint('history', facts({ states: [state('avr', { first_shown_at: hoursAgo(73) })] }), NOW)).toBeNull()
  })
  it('clicked: gone', () => {
    expect(pickHint('history', facts({ states: [state('avr', { clicked_at: hoursAgo(1) })] }), NOW)).toBeNull()
  })
  it('dismissed: gone', () => {
    expect(pickHint('history', facts({ states: [state('avr', { dismissed_at: hoursAgo(1) })] }), NOW)).toBeNull()
  })
  it('two other hints started recently: a third may still start', () => {
    const recent = (h: HintState['hint']) => state(h, { first_shown_at: daysAgo(2), dismissed_at: daysAgo(2) })
    expect(pickHint('history', facts({ states: [recent('bin_watch'), recent('reminder')] }), NOW)?.key).toBe('avr')
  })
  it('three started within 30 days block a new one', () => {
    // Сегодня ключей три, и таблица не даст двух строк одного ключа; функция же считает
    // строки, поэтому предел проверяем повтором строки (на случай, когда ключей станет больше).
    const recent = (h: HintState['hint']) => state(h, { first_shown_at: daysAgo(2), dismissed_at: daysAgo(2) })
    const states = [recent('bin_watch'), recent('reminder'), recent('reminder')]
    expect(pickHint('history', facts({ states }), NOW)).toBeNull()
  })
  it('the cap counts only the last 30 days', () => {
    const old = (h: HintState['hint'], d: number) => state(h, { first_shown_at: daysAgo(d), dismissed_at: daysAgo(d) })
    const states = [old('bin_watch', 31), old('reminder', 32), old('reminder', 33)]
    expect(pickHint('history', facts({ states }), NOW)?.key).toBe('avr')
  })
})

describe('preview and helpers', () => {
  it('reminder_overdue preview: overdue variant on the current invoice', () => {
    const h = previewHint('reminder_overdue', facts({ invoice: inv() }))
    expect(h).toMatchObject({ key: 'reminder', variant: 'overdue', invoiceId: 'i1' })
  })
  it('bin_watch preview carries the BIN and the limit', () => {
    expect(previewHint('bin_watch', facts({ invoice: inv() }))).toMatchObject({ key: 'bin_watch', bin: '123456789012', watchLimit: 5 })
  })
  it('bin_watch_no_email preview: no_email variant', () => {
    expect(previewHint('bin_watch_no_email', facts({ invoice: inv() }))).toMatchObject({ key: 'bin_watch', variant: 'no_email' })
    expect(previewPage('bin_watch_no_email')).toBe('invoice')
  })
  it('preview pages', () => {
    expect(previewPage('avr')).toBe('history')
    expect(previewPage('bin_watch')).toBe('invoice')
    expect(previewPage('reminder')).toBe('invoice')
    expect(previewPage('reminder_overdue')).toBe('invoice')
  })
  it('normalizedBin', () => {
    expect(normalizedBin(' 1234-5678-9012 ')).toBe('123456789012')
    expect(normalizedBin('12345')).toBeNull()
    expect(normalizedBin(null)).toBeNull()
  })
  it('isPayingProfile', () => {
    expect(isPayingProfile({ plan: 'pro', plan_expires_at: null }, NOW)).toBe(true)
    expect(isPayingProfile({ plan: 'basic', plan_expires_at: naiveDaysAgo(-1) }, NOW)).toBe(true)
    expect(isPayingProfile({ plan: 'basic', plan_expires_at: naiveDaysAgo(1) }, NOW)).toBe(false)
    expect(isPayingProfile({ plan: 'free' }, NOW)).toBe(false)
    expect(isPayingProfile(null, NOW)).toBe(false)
  })
  it('gate: admin only while the flag is on', () => {
    expect(cabinetHintsOpenFor(true)).toBe(true)
    expect(cabinetHintsOpenFor(false)).toBe(!CABINET_HINTS_ADMIN_ONLY)
  })
})
