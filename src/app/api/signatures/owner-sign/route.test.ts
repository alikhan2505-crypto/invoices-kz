import { describe, it, expect, vi, beforeEach } from 'vitest'

// Шлюз ЭЦП у /api/signatures/owner-sign: профиль читается явным списком колонок,
// и база отдаёт ТОЛЬКО их. Без is_admin в списке админ без Про получал 403, хотя
// интерфейс (getActivePlan с is_admin) кнопку подписи ему показывает.
const h = vi.hoisted(() => ({
  user: { id: 'u1' } as { id: string } | null,
  profile: {} as Record<string, unknown>,
  invoice: { id: 'inv1', number: '7', client_email: null, user_id: 'u1', public_token: 'tok' } as Record<string, unknown>,
}))

const pick = (row: Record<string, unknown>, cols: string) =>
  Object.fromEntries(cols.split(',').map(c => c.trim()).filter(c => c in row).map(c => [c, row[c]]))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: h.user } }) },
    from: (table: string) => {
      let cols = ''
      const row = () => (table === 'profiles' ? h.profile : h.invoice)
      const b: any = {
        select(c: string) { cols = c; return b },
        eq() { return b },
        maybeSingle: async () => ({ data: pick(row(), cols), error: null }),
        single: async () => ({ data: pick(row(), cols), error: null }),
      }
      return b
    },
  }),
}))
vi.mock('resend', () => ({ Resend: class { emails = { send: vi.fn() } } }))
vi.mock('@/lib/sigex', () => ({
  sigexRegisterDocument: vi.fn(), sigexUploadDocumentData: vi.fn(), sigexBuildDDC: vi.fn(),
  sigexGetDocument: vi.fn(), parseSignerName: vi.fn(),
}))
// Снимок не из нашего бакета: запрос, прошедший шлюз, упирается в 400 Invalid snapshot.
vi.mock('@/lib/signedDocumentsServer', () => ({
  downloadSignedDocument: vi.fn(), resolveContractFilePath: () => null, resolveSignedDocumentPath: () => null,
}))

import { NextRequest } from 'next/server'
import { POST } from './route'

const post = () =>
  POST(new NextRequest('http://localhost/api/signatures/owner-sign', {
    method: 'POST',
    headers: { authorization: 'Bearer t', 'content-type': 'application/json' },
    body: JSON.stringify({ documentType: 'invoice', documentId: 'inv1', snapshotPdfUrl: 'https://evil.example/x.pdf', signatureCms: 'c2ln' }),
  }))

beforeEach(() => {
  vi.clearAllMocks()
  h.user = { id: 'u1' }
})

describe('POST /api/signatures/owner-sign plan gate', () => {
  it('admin without Pro passes', async () => {
    h.profile = { is_admin: true, plan: 'free', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    const res = await post()
    expect(res.status).toBe(400)
    expect((await res.json()).error).toBe('Invalid snapshot')
  })

  it('a free non-admin still gets 403', async () => {
    h.profile = { is_admin: false, plan: 'free', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    expect((await post()).status).toBe(403)
  })

  it('Pro passes', async () => {
    h.profile = { is_admin: false, plan: 'pro', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null }
    expect((await post()).status).toBe(400)
  })
})
