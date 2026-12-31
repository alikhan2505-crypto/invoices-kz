import { describe, it, expect, vi, beforeEach } from 'vitest'

// Находка основателя 28.12: путь ИИ-агента тоже не проверял, занят ли мастер. Агент не создаёт
// черновик на занятое время, а подтверждение черновика не ставит запись поверх чужой.
const h = vi.hoisted(() => ({
  conflict: null as null | Record<string, unknown>,
  conflictCalls: [] as unknown[][],
  inserts: [] as { table: string; row: Record<string, unknown> }[],
  updates: [] as { table: string; patch: Record<string, unknown> }[],
  draft: null as null | Record<string, unknown>,
}))

vi.mock('@/lib/planner/bookingConflictDb', () => ({
  loadMasterConflict: async (...args: unknown[]) => { h.conflictCalls.push(args); return h.conflict },
  loadMasterConflicts: async (...args: unknown[]) => { h.conflictCalls.push(args); return new Map(h.conflict ? [['Лариса', h.conflict]] : []) },
}))
vi.mock('./salonContext', () => ({ loadAgentSalonInfo: async () => ({ services: ['Маникюр'], masters: ['Лариса'], masterCategories: [], serviceMinutes: { 'маникюр': 90 } }) }))
vi.mock('./channelSend', () => ({ sendIntoConversation: async () => null }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {} }))

import { buildBookingToolExecutor, confirmBookingDraft } from './bookingSend'

// Цепочки supabase-js, которыми пользуется bookingSend: всё, что не вставка, отдаёт черновик/строку.
function fakeSupabase() {
  return {
    from(table: string) {
      let op: 'select' | 'insert' | 'update' = 'select'
      let row: Record<string, unknown> = {}
      const b: any = {
        select: () => b,
        eq: () => b,
        in: () => b,
        is: () => b,
        neq: () => b,
        limit: () => b,
        insert: (r: Record<string, unknown>) => { op = 'insert'; row = r; h.inserts.push({ table, row: r }); return b },
        update: (p: Record<string, unknown>) => { op = 'update'; h.updates.push({ table, patch: p }); return b },
        single: async () => {
          if (op === 'insert') return { data: { id: `${table}-new`, ...row }, error: null }
          if (table === 'ai_agent_conversations') return { data: { collected_name: 'Айгерим', collected_phone: '+77010000000', channel: 'instagram' }, error: null }
          if (table === 'ai_agents') return { data: { user_id: 'u1' }, error: null }
          return { data: h.draft, error: null }
        },
        maybeSingle: async () => ({ data: null, error: null }),
        then: (res: any, rej: any) => Promise.resolve({ data: op === 'update' ? [{ id: 'd1' }] : [], error: null }).then(res, rej),
      }
      return b
    },
  } as any
}

const kz = (hm: string) => new Date(`2027-01-15T${hm}:00+05:00`).toISOString()
const busy = { bookingId: 'b9', masterName: 'Лариса', clientName: 'Салтанат', startsAt: kz('15:00'), endsAt: kz('16:30') }

beforeEach(() => {
  h.conflict = null
  h.conflictCalls = []
  h.inserts = []
  h.updates = []
  h.draft = {
    id: 'd1', site_id: 's1', service_name: 'Маникюр', master_name: 'Лариса', starts_at: kz('15:30'),
    duration_minutes: null, customer_name: 'Айгерим', customer_phone: '+77010000000', conversation_id: 'c1', booking_id: null, status: 'pending_approval',
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('create_booking_draft: мастер занят', () => {
  const salon = { siteId: 's1', services: ['Маникюр'], masters: ['Лариса'], masterCategories: [], serviceMinutes: { 'маникюр': 90 } }
  const input = { service_name: 'Маникюр', master_name: 'Лариса', requested_date: '2027-01-15', requested_time: '16:00' }
  const words = { lines: [{ from: 'client' as const, text: 'Запишите к Ларисе на маникюр 15 января в 16:00' }] }

  it('время мастера занято: черновика нет, модель получает ошибку с занятым интервалом без имени клиента', async () => {
    h.conflict = busy
    const out = await buildBookingToolExecutor(fakeSupabase(), { id: 'a1' }, 'c1', salon).execute(input, words)
    expect(out).toMatchObject({ created: false, outcome: 'not_created', reason: 'busy' })
    expect((out as { error?: string }).error).toContain('15:00–16:30')
    expect((out as { error?: string }).error).not.toContain('Салтанат')
    expect(h.inserts.filter((i) => i.table === 'ai_agent_booking_drafts')).toHaveLength(0)
    expect(h.conflictCalls[0].slice(2, 4)).toMatchObject([['Лариса'], { startsAt: kz('16:00'), minutes: 90 }])
  })

  it('время свободно: черновик создаётся как раньше', async () => {
    const out = await buildBookingToolExecutor(fakeSupabase(), { id: 'a1' }, 'c1', salon).execute(input, words)
    expect(out).toMatchObject({ created: true, outcome: 'created', draftId: 'ai_agent_booking_drafts-new' })
  })
})

describe('confirmBookingDraft: мастер занят', () => {
  it('время уже занято: записи в salon_bookings нет, черновик в ошибке с понятной строкой, code master_busy', async () => {
    h.conflict = busy
    const r = await confirmBookingDraft(fakeSupabase(), 'd1')
    expect(r).toMatchObject({ ok: false, code: 'master_busy', conflict: busy })
    expect(h.inserts.filter((i) => i.table === 'salon_bookings')).toHaveLength(0)
    expect(h.updates.some((u) => u.patch.status === 'error' && String(u.patch.error_message).includes('15:00–16:30, Салтанат'))).toBe(true)
  })

  it('время свободно: запись создана с длительностью услуги', async () => {
    const r = await confirmBookingDraft(fakeSupabase(), 'd1')
    expect(r.ok).toBe(true)
    const booking = h.inserts.find((i) => i.table === 'salon_bookings')
    expect(booking?.row).toMatchObject({ master_name: 'Лариса', duration_minutes: 90 })
  })
})
