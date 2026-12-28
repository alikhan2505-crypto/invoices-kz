import { describe, it, expect, vi, beforeEach } from 'vitest'

const h = vi.hoisted(() => ({
  profile: { data: { vat_type: 'vat_16' } as { vat_type: string | null } | null },
  inserted: null as Record<string, unknown> | null,
}))

vi.mock('./channelSend', () => ({ sendIntoConversation: async () => null }))
vi.mock('./catalogContext', () => ({ loadAgentCatalog: async () => [], storePinFor: () => null }))
vi.mock('./productPhoto', () => ({ pickProductPhoto: () => null }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/notificationPrefsServer', () => ({ loadNotifyProfile: async () => null }))
vi.mock('@/lib/notificationPrefs', () => ({ preferenceFor: () => true }))

import { sendInvoiceForDraft } from './invoiceSend'

const draft = {
  id: 'd1', agent_id: 'a1', conversation_id: 'c1', invoice_id: null,
  customer_name: 'Айгерим', customer_phone: '+77001112233', total: 2000,
  items: [{ name: 'Товар', qty: 2, unitPrice: 1000 }],
}

function fakeSupabase() {
  const rows: Record<string, unknown> = {
    ai_agent_invoice_drafts: draft,
    ai_agents: { id: 'a1', user_id: 'u1' },
    ai_agent_conversations: { id: 'c1', channel: 'whatsapp', external_thread_id: 't', agent_id: 'a1' },
  }
  return {
    rpc: async () => ({ data: 'N-1', error: null }),
    from: (table: string) => {
      if (table === 'profiles') {
        return { select: () => ({ eq: () => ({ maybeSingle: async () => h.profile }) }) }
      }
      if (table === 'invoices') {
        return {
          insert: (row: Record<string, unknown>) => {
            h.inserted = row
            return { select: () => ({ single: async () => ({ data: { id: 'i1', number: 'N-1', public_token: 'tok' }, error: null }) }) }
          },
        }
      }
      const chain: any = {
        select: () => chain,
        // захват черновика: update().eq().in().select() -> массив
        update: () => chain,
        eq: () => chain,
        in: () => chain,
        single: async () => ({ data: rows[table], error: null }),
        then: (res: (v: unknown) => void) => res({ data: [{ id: 'd1' }], error: null }),
      }
      return chain
    },
  } as any
}

describe('sendInvoiceForDraft: налоговые поля счёта из чата', () => {
  beforeEach(() => { h.inserted = null; h.profile = { data: { vat_type: 'vat_16' } } })

  // Решение основателя 28.12: без КНП счёт печатался с 849, которого нет в таблице
  // Нацбанка. Теперь код пишется по позициям: товары 710, иначе 890.
  it('режим НДС продавца записывается в счёт, КНП по позициям (без типа это услуга: 890)', async () => {
    const r = await sendInvoiceForDraft(fakeSupabase(), 'd1', { auto: true })
    expect(r.ok).toBe(true)
    expect(h.inserted?.vat_type).toBe('vat_16')
    expect(h.inserted?.knp).toBe('890')
  })

  it('КНП: только товары 710, товары и услуги вместе 890, никогда 849', async () => {
    try {
      draft.items = [{ name: 'Термокружка', qty: 1, unitPrice: 1000, type: 'product' }] as unknown as typeof draft.items
      await sendInvoiceForDraft(fakeSupabase(), 'd1', { auto: true })
      expect(h.inserted?.knp).toBe('710')
      draft.items = [
        { name: 'Термокружка', qty: 1, unitPrice: 1000, type: 'product' },
        { name: 'Доставка', qty: 1, unitPrice: 500, type: 'service' },
      ] as unknown as typeof draft.items
      await sendInvoiceForDraft(fakeSupabase(), 'd1', { auto: true })
      expect(h.inserted?.knp).toBe('890')
    } finally {
      draft.items = [{ name: 'Товар', qty: 2, unitPrice: 1000 }]
    }
  })

  it('позиции из каталога владельца попадают в счёт товарами, остальные и старые черновики - услугами (п. 1.9 аудита)', async () => {
    draft.items = [
      { name: 'Термокружка', qty: 1, unitPrice: 1000, type: 'product' },
      { name: 'Доставка', qty: 1, unitPrice: 500, type: 'service' },
      { name: 'Старая позиция', qty: 1, unitPrice: 300 },
    ] as typeof draft.items
    try {
      await sendInvoiceForDraft(fakeSupabase(), 'd1', { auto: true })
      expect((h.inserted?.services as Array<{ type: string }>).map(s => s.type)).toEqual(['product', 'service', 'service'])
    } finally {
      draft.items = [{ name: 'Товар', qty: 2, unitPrice: 1000 }]
    }
  })

  it('режим у продавца не задан: no_vat; профиль не прочитался: null', async () => {
    h.profile = { data: { vat_type: null } }
    await sendInvoiceForDraft(fakeSupabase(), 'd1', { auto: true })
    expect(h.inserted?.vat_type).toBe('no_vat')
    h.profile = { data: null }
    await sendInvoiceForDraft(fakeSupabase(), 'd1', { auto: true })
    expect(h.inserted?.vat_type).toBeNull()
  })
})
