import { beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeDb } from '@/lib/cardPayments/fakeDb'

const h = vi.hoisted(() => ({
  db: null as unknown as InstanceType<typeof FakeDb>,
  cfg: { merchantId: '1', secret: 's', apiBase: 'https://x', testing: false } as unknown,
  available: true,
  blocked: false,
  init: vi.fn(),
  user: { id: 'u1', email: 'a@b.kz' } as { id: string; email: string } | null,
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => h.db.from(t),
    auth: { getUser: async () => ({ data: { user: h.user } }) },
  }),
}))
vi.mock('@/lib/freedomPay/client', () => ({
  getFreedomPayConfig: () => h.cfg,
  initPayment: (...a: unknown[]) => h.init(...a),
  siteBaseUrl: () => 'https://invoices.kz',
}))
vi.mock('@/lib/cardPayments/gate', () => ({ cardPaymentsAvailableFor: async () => h.available }))
vi.mock('@/lib/plans/downgradeGuard', () => ({ isPlanDowngradeBlockedFor: async () => h.blocked }))

import { POST } from './route'

function req(body: unknown, token: string | null = 't') {
  return new Request('https://invoices.kz/api/payment/card/create', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }) as unknown as import('next/server').NextRequest
}

beforeEach(() => {
  h.db = new FakeDb()
  h.cfg = { merchantId: '1', secret: 's', apiBase: 'https://x', testing: false }
  h.available = true
  h.blocked = false
  h.user = { id: 'u1', email: 'a@b.kz' }
  h.init.mockReset().mockResolvedValue({ ok: true, paymentId: 'fp-1', redirectUrl: 'https://pay.freedompay.kz/x' })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('POST /api/payment/card/create', () => {
  it('без ключей мерчанта: 503', async () => {
    h.cfg = null
    expect((await POST(req({ plan: 'pro', period: 'monthly' }))).status).toBe(503)
  })
  it('без входа: 401', async () => {
    h.user = null
    expect((await POST(req({ plan: 'pro' }, null))).status).toBe(401)
  })
  it('не админ, пока карты закрыты: 403 и никакой строки', async () => {
    h.available = false
    expect((await POST(req({ plan: 'pro', period: 'monthly' }))).status).toBe(403)
    expect(h.db.table('card_payments')).toHaveLength(0)
  })
  it('цену берёт сервер, присланную клиентом сумму игнорирует', async () => {
    const res = await POST(req({ plan: 'pro', period: 'annual', amount: 1 }))
    expect(res.status).toBe(200)
    expect(h.db.table('card_payments')[0]).toMatchObject({ amount: 59900, plan: 'pro', billing_period: 'annual', auto_renew: false, kind: 'first' })
    expect(h.init.mock.calls[0][1]).toMatchObject({ amount: 59900, recurringMonths: undefined })
    const body = await res.json()
    expect(body.redirect_url).toBe('https://pay.freedompay.kz/x')
    expect(body.order_id).toBe(h.db.table('card_payments')[0].id)
  })
  it('автопродление без явного согласия: 400', async () => {
    const res = await POST(req({ plan: 'pro', period: 'monthly', autoRenew: true }))
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('consent_required')
    expect(h.db.table('card_payments')).toHaveLength(0)
  })
  it('автопродление с согласием: строка помнит согласие, у Freedom Pay просим рекуррентный профиль', async () => {
    const res = await POST(req({ plan: 'basic', period: 'monthly', autoRenew: true, consent: true }))
    expect(res.status).toBe(200)
    const row = h.db.table('card_payments')[0]
    expect(row.auto_renew).toBe(true)
    expect(row.consent_at).toBeTruthy()
    expect(h.init.mock.calls[0][1].recurringMonths).toBeGreaterThan(0)
  })
  it('базовый поверх действующего Про: 409', async () => {
    h.blocked = true
    expect((await POST(req({ plan: 'basic', period: 'monthly' }))).status).toBe(409)
  })
  it('неизвестный тариф (в том числе пакет документов): 400', async () => {
    expect((await POST(req({ plan: 'docs10' }))).status).toBe(400)
    expect((await POST(req({ plan: 'enterprise' }))).status).toBe(400)
  })
  it('Freedom Pay отказал: строка failed, клиенту общий текст без подробностей', async () => {
    h.init.mockResolvedValue({ ok: false, code: '9998', description: 'секретные детали' })
    const res = await POST(req({ plan: 'pro', period: 'monthly' }))
    expect(res.status).toBe(502)
    expect(JSON.stringify(await res.json())).not.toContain('секретные')
    expect(h.db.table('card_payments')[0].status).toBe('failed')
  })
  it('прежняя незавершённая попытка закрывается новой', async () => {
    h.db.table('card_payments').push({ id: 'old', user_id: 'u1', kind: 'first', status: 'pending' })
    await POST(req({ plan: 'pro', period: 'monthly' }))
    expect(h.db.table('card_payments').find(r => r.id === 'old')?.status).toBe('expired')
  })
})
