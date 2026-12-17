import { describe, it, expect, vi, beforeEach } from 'vitest'
import { NextRequest } from 'next/server'

// Вечерняя сверка (12.2026): PATCH { status: 'completed', amount } ставит сумму визита, из которой
// CRM потом делает черновик реализации. Подтвердить можно только прошедшую действующую запись, а
// подтверждённый визит отменить и перенести нельзя (иначе в учёте остался бы документ без визита).
vi.hoisted(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://localhost'
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-test-key'
})
const h = vi.hoisted(() => ({
  booking: null as null | { id: string; site_id: string; status: string; starts_at: string },
  updates: [] as Record<string, unknown>[],
  // Условия последнего UPDATE: [метод, колонка, значение].
  where: [] as [string, string, unknown][],
  // Сколько строк «изменил» UPDATE: 0 значит, что запись успели поменять между чтением и записью.
  changed: 1,
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from() {
      let updating = false
      const b: any = {
        select: () => b,
        eq: (k: string, v: unknown) => { if (updating) h.where.push(['eq', k, v]); return b },
        neq: (k: string, v: unknown) => { if (updating) h.where.push(['neq', k, v]); return b },
        update: (p: Record<string, unknown>) => { updating = true; h.updates.push(p); h.where = []; return b },
        maybeSingle: async () => ({ data: h.booking, error: null }),
        then: (res: any, rej: any) =>
          Promise.resolve({ data: Array.from({ length: h.changed }, () => ({ id: 'b1' })), error: null }).then(res, rej),
      }
      return b
    },
  }),
}))
vi.mock('@/lib/plannerAuth', () => ({ requirePlannerSession: async () => ({ siteId: 'site1', ownerProfileId: 'o1' }) }))

import { PATCH } from './route'

const params = { params: Promise.resolve({ id: 'b1' }) }
const patch = (body: unknown) =>
  PATCH(new NextRequest('http://localhost/api/planner/bookings/b1', {
    method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
  }), params)

const PAST = new Date(Date.now() - 3 * 3600_000).toISOString()
const FUTURE = new Date(Date.now() + 3 * 3600_000).toISOString()

beforeEach(() => {
  h.booking = { id: 'b1', site_id: 'site1', status: 'confirmed', starts_at: PAST }
  h.updates = []
  h.where = []
  h.changed = 1
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('PATCH /api/planner/bookings/[id] completed', () => {
  it('a past confirmed booking is completed with its amount and a timestamp', async () => {
    const res = await patch({ status: 'completed', amount: '5000' })
    expect(res.status).toBe(200)
    expect(h.updates[0]).toMatchObject({ status: 'completed', amount: '5000.00' })
    expect(typeof h.updates[0].visit_confirmed_at).toBe('string')
  })

  it.each([undefined, '', '0', '-1', 'abc', '1e3'])('amount %s is refused and nothing is written', async (amount) => {
    expect((await patch({ status: 'completed', amount })).status).toBe(400)
    expect(h.updates).toHaveLength(0)
  })

  it('a booking still ahead cannot be completed', async () => {
    h.booking!.starts_at = FUTURE
    expect((await patch({ status: 'completed', amount: '5000' })).status).toBe(409)
    expect(h.updates).toHaveLength(0)
  })

  it('a cancelled booking cannot be completed', async () => {
    h.booking!.status = 'cancelled'
    expect((await patch({ status: 'completed', amount: '5000' })).status).toBe(409)
  })

  it('a completed visit can be neither cancelled nor moved', async () => {
    h.booking!.status = 'completed'
    expect((await patch({ status: 'cancelled' })).status).toBe(409)
    expect((await patch({ date: '2026-12-20', time: '12:00' })).status).toBe(409)
    expect(h.updates).toHaveLength(0)
  })

  it('cancelling a confirmed booking still works (the "did not come" button)', async () => {
    expect((await patch({ status: 'cancelled' })).status).toBe(200)
    expect(h.updates[0]).toMatchObject({ status: 'cancelled' })
  })

  it("another salon's booking is not found", async () => {
    h.booking!.site_id = 'other'
    expect((await patch({ status: 'completed', amount: '5000' })).status).toBe(404)
  })
})

describe('PATCH /api/planner/bookings/[id] race with a parallel change', () => {
  it('completing writes only while the booking is still confirmed and belongs to this salon', async () => {
    expect((await patch({ status: 'completed', amount: '5000' })).status).toBe(200)
    expect(h.where).toEqual(expect.arrayContaining([['eq', 'id', 'b1'], ['eq', 'site_id', 'site1'], ['eq', 'status', 'confirmed']]))
  })

  it.each([
    ['cancel', { status: 'cancelled' }],
    ['reschedule', { date: '2026-12-20', time: '12:00' }],
  ])('%s never touches a visit that got completed in the meantime', async (_n, body) => {
    expect((await patch(body)).status).toBe(200)
    expect(h.where).toEqual(expect.arrayContaining([['eq', 'id', 'b1'], ['eq', 'site_id', 'site1'], ['neq', 'status', 'completed']]))
  })

  it.each([
    ['complete', { status: 'completed', amount: '5000' }],
    ['cancel', { status: 'cancelled' }],
    ['reschedule', { date: '2026-12-20', time: '12:00' }],
  ])('%s answers 409 when the row changed between the read and the write', async (_n, body) => {
    h.changed = 0
    const res = await patch(body)
    expect(res.status).toBe(409)
    expect(typeof (await res.json()).error).toBe('string')
  })
})
