import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  FOLLOWUP_AFTER_HOURS, FOLLOWUP_LAUNCH, FOLLOWUP_MARKER, FOLLOWUP_MAX_AGE_HOURS, FOLLOWUP_TEXT, WA_FOLLOWUP_STEP,
  followupWindow, sendWhatsAppFollowups,
} from './followup'

const HOUR = 3_600_000
const NOW = new Date('2026-12-01T12:00:00Z').getTime()

type Row = Record<string, unknown>

// Минимальная подделка supabase: select/filters возвращают заранее заданные строки, insert/delete пишут в журнал.
function fakeDb(opts: { profiles: Row[]; idents: Row[]; drips?: Row[]; banks?: Row[]; insertFails?: boolean }) {
  const inserted: Row[] = []
  const deleted: Row[] = []
  const tables: Record<string, Row[]> = {
    profiles: opts.profiles, whatsapp_identities: opts.idents, email_drips: opts.drips ?? [], bank_accounts: opts.banks ?? [],
  }
  const db = {
    from(table: string) {
      const q: Record<string, unknown> = {}
      const chain = {
        select: () => chain, gte: () => chain, lte: () => chain, is: () => chain, not: () => chain, in: () => chain,
        eq: (_c: string, v: unknown) => { q[_c] = v; return chain },
        insert: (row: Row) => { inserted.push({ table, ...row }); return Promise.resolve({ error: opts.insertFails ? { message: 'dup' } : null }) },
        delete: () => ({ eq: (_c: string, v: unknown) => ({ eq: (_c2: string, v2: unknown) => { deleted.push({ table, [_c]: v, [_c2]: v2 }); return Promise.resolve({ error: null }) } }) }),
        then: (res: (v: { data: Row[]; error: null }) => unknown) => res({ data: tables[table] ?? [], error: null }),
      }
      return chain
    },
  }
  return { db: db as unknown as SupabaseClient, inserted, deleted }
}

describe('WhatsApp follow-up after a WhatsApp sign-up', () => {
  it('text is exactly the one the founder approved and starts with the echo marker', () => {
    expect(FOLLOWUP_TEXT).toBe(
      'Здравствуйте! Это invoices.kz, спасибо, что вошли через WhatsApp.\n'
      + 'Чтобы выставить первый счёт, заполните реквизиты и банк, это займёт минуту: https://invoices.kz/dashboard\n'
      + 'Если что-то не получается, напишите сюда.\n'
      + 'Чтобы не получать такие сообщения, ответьте СТОП.',
    )
    expect(FOLLOWUP_TEXT).toContain(FOLLOWUP_MARKER)
  })

  it('window: 2 to 22 hours after sign-up, never before launch, safely inside the 24 h Meta window', () => {
    expect(FOLLOWUP_AFTER_HOURS).toBe(2)
    expect(FOLLOWUP_MAX_AGE_HOURS).toBeLessThan(24)
    const w = followupWindow(NOW)
    expect(w.olderThan).toBe(new Date(NOW - 2 * HOUR).toISOString())
    expect(w.newerThan).toBe(new Date(NOW - 22 * HOUR).toISOString())
    const early = followupWindow(new Date(FOLLOWUP_LAUNCH).getTime() + HOUR)
    expect(early.newerThan).toBe(new Date(FOLLOWUP_LAUNCH).toISOString())
  })

  it('sends once to a WhatsApp sign-up without requisites, claiming the step first', async () => {
    const { db, inserted } = fakeDb({ profiles: [{ id: 'u1', company_name: null, bin_iin: null }], idents: [{ user_id: 'u1', wa_id: '77001112233' }] })
    const send = vi.fn().mockResolvedValue(undefined)
    expect(await sendWhatsAppFollowups({ db, send, now: NOW })).toEqual({ sent: 1, skipped: 0 })
    expect(send).toHaveBeenCalledWith('77001112233', FOLLOWUP_TEXT)
    expect(inserted).toEqual([{ table: 'email_drips', user_id: 'u1', step: WA_FOLLOWUP_STEP }])
  })

  it('skips accounts without a WhatsApp identity, already messaged, or already set up', async () => {
    const { db } = fakeDb({
      profiles: [
        { id: 'noWa', company_name: null, bin_iin: null },
        { id: 'done', company_name: null, bin_iin: null },
        { id: 'ready', company_name: 'ТОО', bin_iin: '123456789012' },
      ],
      idents: [{ user_id: 'done', wa_id: '1' }, { user_id: 'ready', wa_id: '2' }],
      drips: [{ user_id: 'done' }],
      banks: [{ user_id: 'ready' }],
    })
    const send = vi.fn()
    expect(await sendWhatsAppFollowups({ db, send, now: NOW })).toEqual({ sent: 0, skipped: 1 })
    expect(send).not.toHaveBeenCalled()
  })

  it('does not send when the claim fails, and rolls the claim back when sending fails', async () => {
    const a = fakeDb({ profiles: [{ id: 'u1' }], idents: [{ user_id: 'u1', wa_id: '1' }], insertFails: true })
    const send = vi.fn()
    expect((await sendWhatsAppFollowups({ db: a.db, send, now: NOW })).sent).toBe(0)
    expect(send).not.toHaveBeenCalled()

    const b = fakeDb({ profiles: [{ id: 'u1' }], idents: [{ user_id: 'u1', wa_id: '1' }] })
    const failing = vi.fn().mockRejectedValue(new Error('graph 500'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    expect((await sendWhatsAppFollowups({ db: b.db, send: failing, now: NOW })).sent).toBe(0)
    expect(b.deleted).toEqual([{ table: 'email_drips', user_id: 'u1', step: WA_FOLLOWUP_STEP }])
  })
})
