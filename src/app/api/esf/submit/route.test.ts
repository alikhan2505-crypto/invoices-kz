import { describe, it, expect, vi, beforeEach } from 'vitest'

// Шлюз тарифа у /api/esf/submit: профиль читается явным списком колонок, и база
// отдаёт ТОЛЬКО их. Без is_admin в списке админ без Про получал 403, хотя
// интерфейс (getActivePlan с is_admin) отправку ему разрешает.
const h = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  profile: {} as Record<string, unknown>,
  loadConnection: vi.fn(),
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
        insert: async () => ({ error: null }),
        maybeSingle: async () => ({ data: pick(h.profile, cols), error: null }),
        single: async () => ({ data: pick(h.profile, cols), error: null }),
      }
      return b
    },
  }),
}))
vi.mock('@/lib/esfXml/connection', () => ({ loadEsfConnectionByUserId: h.loadConnection }))
vi.mock('@/lib/esfXml/client', () => ({ createEsfSession: vi.fn(), syncInvoice: vi.fn() }))
vi.mock('@/lib/esfXml/extractSignatureAndCertificate', () => ({ extractSignatureAndCertificate: vi.fn() }))
vi.mock('@/lib/esfXml/buildEsfInvoiceInputForInvoice', () => ({ buildEsfInvoiceInputForInvoice: vi.fn() }))
vi.mock('@/lib/esfXml/buildInvoiceXml', () => ({ buildInvoiceXml: () => '<invoice/>' }))
vi.mock('@/lib/binLookup', () => ({ lookupVatStatus: vi.fn(), normalizeBin: (s: string) => s, isValidBin: () => true }))

import { NextRequest } from 'next/server'
import { POST } from './route'

const post = (body: unknown) =>
  POST(new NextRequest('http://localhost/api/esf/submit', {
    method: 'POST',
    headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  }))
const body = { invoiceId: 'inv1', cmsSignatureBase64: 'c2ln', lines: [{ name: 'x' }], date: '15.12.2026' }

beforeEach(() => {
  vi.clearAllMocks()
  h.user = { id: 'u1' }
  // Дальше шлюза проверяем только то, что запрос до него дошёл: ЭСФ не подключён.
  h.loadConnection.mockResolvedValue(null)
})

describe('POST /api/esf/submit plan gate', () => {
  it('admin without Pro passes', async () => {
    h.profile = { is_admin: true, plan: 'free', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    const res = await post(body)
    expect(res.status).toBe(400)
    expect((await res.json()).errorCode).toBe('not_connected')
    expect(h.loadConnection).toHaveBeenCalledWith('u1')
  })

  it('a free non-admin still gets 403 not_pro', async () => {
    h.profile = { is_admin: false, plan: 'free', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    const res = await post(body)
    expect(res.status).toBe(403)
    expect((await res.json()).errorCode).toBe('not_pro')
    expect(h.loadConnection).not.toHaveBeenCalled()
  })
})
