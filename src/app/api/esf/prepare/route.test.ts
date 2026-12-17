import { describe, it, expect, vi, beforeEach } from 'vitest'

// Шлюз тарифа у /api/esf/prepare: профиль читается явным списком колонок, и база
// отдаёт ТОЛЬКО их. Без is_admin в списке админ без Про получал 403, хотя
// интерфейс (getActivePlan с is_admin) кнопку ему показывает.
const h = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  profile: {} as Record<string, unknown>,
  build: vi.fn(),
}))

const pick = (row: Record<string, unknown>, cols: string) =>
  Object.fromEntries(cols.split(',').map(c => c.trim()).filter(c => c in row).map(c => [c, row[c]]))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    from: () => {
      let cols = ''
      const b: any = {
        select(c: string) { cols = c; return b },
        eq() { return b },
        maybeSingle: async () => ({ data: pick(h.profile, cols), error: null }),
        single: async () => ({ data: pick(h.profile, cols), error: null }),
      }
      return b
    },
  }),
}))
vi.mock('@/lib/esfXml/buildEsfInvoiceInputForInvoice', () => ({ buildEsfInvoiceInputForInvoice: h.build }))
vi.mock('@/lib/esfXml/buildInvoiceXml', () => ({ buildInvoiceXml: () => '<invoice/>' }))
vi.mock('@/lib/binLookup', () => ({ lookupVatStatus: vi.fn(), normalizeBin: (s: string) => s, isValidBin: () => true }))

import { NextRequest } from 'next/server'
import { POST } from './route'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/esf/prepare', {
    method: 'POST',
    headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
const body = { invoiceId: 'inv1', lines: [{ name: 'x' }] }

beforeEach(() => {
  vi.clearAllMocks()
  h.user = { id: 'u1' }
  h.build.mockResolvedValue({
    input: { date: '15.12.2026', turnoverDate: '15.12.2026' },
    invoice: { is_vat_payer: true, client_bin: '123456789012' },
  })
})

describe('POST /api/esf/prepare plan gate', () => {
  it('admin without Pro passes', async () => {
    h.profile = { is_admin: true, plan: 'free', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    const res = await post(body)
    expect(res.status).toBe(200)
    expect((await res.json()).invoiceXml).toBe('<invoice/>')
  })

  it('a free non-admin still gets 403 not_pro', async () => {
    h.profile = { is_admin: false, plan: 'free', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    const res = await post(body)
    expect(res.status).toBe(403)
    expect((await res.json()).errorCode).toBe('not_pro')
    expect(h.build).not.toHaveBeenCalled()
  })

  it('Pro passes', async () => {
    h.profile = { is_admin: false, plan: 'pro', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    expect((await post(body)).status).toBe(200)
  })
})
