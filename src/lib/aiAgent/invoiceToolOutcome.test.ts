import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

// Та же ловушка, что в записи (№ 47): нехватка данных и ошибка приходили модели с outcome
// 'draft_pending', то есть «черновик создан».
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {}, loadNotifyProfile: async () => null }))
vi.mock('./catalogContext', () => ({ loadAgentCatalog: async () => [{ name: 'Чехол', price: 3000 }], storePinFor: () => null }))

import { buildInvoiceToolExecutor } from './invoiceSend'

let db: FakeDb
const item = { name: 'Чехол', qty: 1, unit_price: 3000 }
const run = (raw: Record<string, unknown>) =>
  buildInvoiceToolExecutor(db as unknown as Parameters<typeof buildInvoiceToolExecutor>[0], { id: 'a1', status: 'training' }, 'cv').execute(raw)
beforeEach(() => {
  db = new FakeDb()
  db.tables.ai_agents = [{ id: 'a1', user_id: 'u1' }]
  db.tables.ai_agent_conversations = [{ id: 'cv' }]
})

describe('create_invoice_draft: ответ инструмента', () => {
  it.each([
    ['нет имени и телефона', { items: [item] }, { missing: ['customer_name', 'customer_phone'] }],
    ['нет позиций', { items: [] }, { error: expect.any(String) }],
    ['цена ниже каталога', { items: [{ ...item, unit_price: 1 }] }, { error: expect.any(String) }],
  ])('%s: не создано', async (_what, raw, rest) => {
    expect(await run(raw)).toEqual({ created: false, outcome: 'not_created', ...rest })
    expect(db.tables.ai_agent_invoice_drafts ?? []).toHaveLength(0)
  })

  it('всё есть: черновик создан', async () => {
    expect(await run({ items: [item], customer_name: 'Алия', customer_phone: '87773555177' })).toEqual({ created: true, outcome: 'draft_pending', total: 3000 })
    expect(db.tables.ai_agent_invoice_drafts).toHaveLength(1)
  })
})
