import { describe, it, expect, beforeEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'
import type { SupabaseClient } from '@supabase/supabase-js'
import { loadHintFacts, loadHintProfile, recordHintEvent } from './store'

const NOW = new Date('2026-12-21T10:00:00Z')
const LATER = new Date('2026-12-21T12:00:00Z')
let fake: FakeDb
const db = () => fake as unknown as SupabaseClient

beforeEach(() => {
  fake = new FakeDb()
  fake.tables.profiles = [{ id: 'u1', plan: 'free', is_admin: false }, { id: 'u2', plan: 'pro', is_admin: true }]
})

describe('loadHintProfile', () => {
  it('reads the plan columns of the user', async () => {
    expect(await loadHintProfile(db(), 'u2')).toMatchObject({ plan: 'pro', is_admin: true })
    expect(await loadHintProfile(db(), 'nobody')).toBeNull()
  })
})

describe('loadHintFacts', () => {
  it('history: counts own non-cancelled invoices and acts from both sources', async () => {
    fake.tables.invoices = [
      { id: 'a', user_id: 'u1', status: 'draft' },
      { id: 'b', user_id: 'u1', status: 'paid' },
      { id: 'c', user_id: 'u1', status: 'cancelled' },
      { id: 'd', user_id: 'u2', status: 'draft' },
    ]
    fake.tables.avr_documents = [{ user_id: 'u1' }, { user_id: 'u2' }]
    fake.tables.tool_events = [
      { user_id: 'u1', event: 'doc', tool: 'avr' },
      { user_id: 'u1', event: 'view', tool: 'avr' },
      { user_id: 'u1', event: 'doc', tool: 'kp' },
    ]
    const f = await loadHintFacts(db(), 'u1', { plan: 'free' }, 'history', null, NOW)
    expect(f).toMatchObject({ invoiceCount: 2, avrCount: 2, invoice: null })
  })

  it('invoice: only the own invoice, watch count and limit', async () => {
    fake.tables.invoices = [
      { id: 'i1', user_id: 'u1', status: 'overdue', viewed_at: null, client_bin: '123456789012', client_name: 'ТОО' },
      { id: 'i2', user_id: 'u2', status: 'overdue', viewed_at: null, client_bin: '123456789012', client_name: 'Чужой' },
    ]
    fake.tables.bin_watch = [{ user_id: 'u1', bin: '111111111111' }, { user_id: 'u2', bin: '1' }]
    const own = await loadHintFacts(db(), 'u1', { plan: 'free' }, 'invoice', 'i1', NOW)
    expect(own.invoice).toMatchObject({ id: 'i1', status: 'overdue', client_bin: '123456789012' })
    expect(own).toMatchObject({ watchCount: 1, watchAvailable: true, watchLimit: 5 })
    const other = await loadHintFacts(db(), 'u1', { plan: 'free' }, 'invoice', 'i2', NOW)
    expect(other.invoice).toBeNull()
  })

  it('reads the hint states of the user only', async () => {
    fake.tables.cabinet_hints = [
      { user_id: 'u1', hint: 'avr', first_shown_at: 'x', clicked_at: null, dismissed_at: null },
      { user_id: 'u2', hint: 'avr', first_shown_at: 'y', clicked_at: null, dismissed_at: null },
    ]
    const f = await loadHintFacts(db(), 'u1', null, 'history', null, NOW)
    expect(f.states).toEqual([{ hint: 'avr', first_shown_at: 'x', clicked_at: null, dismissed_at: null }])
  })
})

describe('recordHintEvent', () => {
  const rows = () => fake.tables.cabinet_hints ?? []

  it('view creates the row once', async () => {
    await recordHintEvent(db(), 'u1', 'avr', 'view', null, NOW)
    await recordHintEvent(db(), 'u1', 'avr', 'view', null, LATER)
    expect(rows()).toHaveLength(1)
    expect(rows()[0]).toMatchObject({ user_id: 'u1', hint: 'avr', first_shown_at: NOW.toISOString(), clicked_at: null })
  })

  it('click without a row creates it with the click time and the invoice', async () => {
    await recordHintEvent(db(), 'u1', 'reminder', 'click', 'inv-1', NOW)
    expect(rows()[0]).toMatchObject({ hint: 'reminder', invoice_id: 'inv-1', clicked_at: NOW.toISOString() })
  })

  it('click does not overwrite an earlier click; dismiss sets its own time', async () => {
    await recordHintEvent(db(), 'u1', 'bin_watch', 'view', null, NOW)
    await recordHintEvent(db(), 'u1', 'bin_watch', 'click', null, NOW)
    await recordHintEvent(db(), 'u1', 'bin_watch', 'click', null, LATER)
    await recordHintEvent(db(), 'u1', 'bin_watch', 'dismiss', null, LATER)
    expect(rows()[0]).toMatchObject({ clicked_at: NOW.toISOString(), dismissed_at: LATER.toISOString() })
  })

  it('rows of other users are untouched', async () => {
    fake.tables.cabinet_hints = [{ user_id: 'u2', hint: 'avr', first_shown_at: 'y', clicked_at: null, dismissed_at: null }]
    await recordHintEvent(db(), 'u1', 'avr', 'click', null, NOW)
    expect(rows().find((r) => r.user_id === 'u2')).toMatchObject({ clicked_at: null })
  })
})
