import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  source: {} as Record<string, unknown>,
  inserted: null as Record<string, unknown> | null,
  html: [] as string[],
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    rpc: async () => ({ data: 'R-1', error: null }),
    from: () => {
      const chain: any = {
        select: () => chain,
        eq: () => chain,
        gte: () => chain,
        limit: async () => ({ data: [], error: null }),
        // загрузка оригиналов: цепочка заканчивается на .is(...)
        is: async () => ({ data: [h.source], error: null }),
        update: () => chain,
        or: () => chain,
        insert: (row: Record<string, unknown>) => {
          h.inserted = row
          return { select: () => ({ single: async () => ({ data: { public_token: 'tok' }, error: null }) }) }
        },
      }
      return chain
    },
  }),
}))
vi.mock('resend', () => ({ Resend: class { emails = { send: async (m: { html: string }) => { h.html.push(m.html); return {} } } } }))
vi.mock('@/lib/cronAuth', () => ({ isCronAuthorized: () => true }))
vi.mock('@/lib/plan', async importOriginal => ({ ...(await importOriginal<typeof import('@/lib/plan')>()), getActivePlan: () => 'pro' }))
vi.mock('@/lib/recurringGuard', () => ({
  currentPeriodStart: () => new Date('2026-11-01T00:00:00Z'),
  shouldSkipRecurringOwner: () => false,
}))

import { GET } from './route'
import { formatDate } from '@/lib/date'

const base = {
  id: 'inv1', user_id: 'u1', amount: 1000, client_name: 'Клиент', client_bin: null,
  client_email: null, client_address: null, services: [], note: null,
}

describe('GET /api/cron/recurring: налоговые поля копии', () => {
  beforeEach(() => { h.inserted = null })

  it('копия берёт КНП и режим НДС у оригинала, а не из текущего профиля', async () => {
    h.source = { ...base, knp: '859', vat_type: 'vat_0', profiles: { vat_type: 'vat_16' } }
    await GET(new Request('http://localhost/x'))
    expect(h.inserted?.knp).toBe('859')
    expect(h.inserted?.vat_type).toBe('vat_0')
  })

  // Копия это новый счёт: КНП 849 и 119 в неё не переносим (решение основателя 28.12),
  // код ставим по позициям: товары 710, услуги 890.
  it('старый оригинал без значений: КНП по позициям (услуги 890), НДС по профилю продавца', async () => {
    h.source = { ...base, knp: null, vat_type: null, profiles: { vat_type: 'vat_16' } }
    await GET(new Request('http://localhost/x'))
    expect(h.inserted?.knp).toBe('890')
    expect(h.inserted?.vat_type).toBe('vat_16')
  })

  it('оригинал с КНП 849 или 119: в копию идёт код по позициям, а не 849/119', async () => {
    h.source = { ...base, knp: '849', services: [{ name: 'Бумага', price: 10, qty: 1, type: 'product' }], profiles: { vat_type: null } }
    await GET(new Request('http://localhost/x'))
    expect(h.inserted?.knp).toBe('710')
    h.source = { ...base, knp: '119', services: [{ name: 'Уборка', price: 10, qty: 1, type: 'service' }], profiles: { vat_type: null } }
    await GET(new Request('http://localhost/x'))
    expect(h.inserted?.knp).toBe('890')
  })

  it('копия переносит договор, банк, телефон клиента, привязку клиента, флаг НДС и срок оплаты', async () => {
    h.source = {
      ...base, knp: null, vat_type: null, profiles: { vat_type: null },
      client_id: 'c1', client_phone: '+77001112233', contract_number: 'Д-5', contract_date: '2026-01-10',
      bank_id: 'b1', is_vat_payer: true, due_date: '2026-10-15', created_at: '2026-10-01 10:00:00',
    }
    await GET(new Request('http://localhost/x'))
    expect(h.inserted).toMatchObject({
      client_id: 'c1', client_phone: '+77001112233', contract_number: 'Д-5', contract_date: '2026-01-10',
      bank_id: 'b1', is_vat_payer: true,
    })
    expect(h.inserted?.due_date).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  // № 43: у копии новый срок, а в письме стояла фраза оригинала со старой датой.
  it('письмо: срок копии, а не оригинала, и свой текст продавца', async () => {
    h.html = []
    h.source = {
      ...base, client_email: 'c@example.kz', due_date: '2026-10-15', created_at: '2026-10-01 10:00:00',
      note: 'Принимается оплата до 15 окт. 2026 г.\nБез <b>НДС</b>', profiles: { vat_type: null },
    }
    await GET(new Request('http://localhost/x'))
    const due = formatDate(String(h.inserted?.due_date)).replaceAll('\u00a0', ' ')
    const html = h.html[0].replaceAll('\u00a0', ' ')
    expect(html).toContain(`Принимается оплата до ${due}<br>Без &lt;b&gt;НДС&lt;/b&gt;`)
    expect(html).not.toContain('15 окт. 2026')
  })

  it('оригинал без колонок КНП и НДС в select *: КНП по позициям, НДС по профилю', async () => {
    h.source = { ...base, profiles: { vat_type: null } }
    await GET(new Request('http://localhost/x'))
    expect(h.inserted?.knp).toBe('890')
    expect(h.inserted?.vat_type).toBe('no_vat')
  })
})
