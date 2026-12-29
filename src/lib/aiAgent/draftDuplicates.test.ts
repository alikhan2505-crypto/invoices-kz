import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена базы в памяти */
// Клиент пишет очередью: второе сообщение видит первое, и оба запроса могут позвать инструмент.
// Одна и та же запись или счёт не должны появиться дважды.
const h = vi.hoisted(() => ({ notified: 0 }))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => { h.notified++ } }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {}, loadNotifyProfile: async () => null }))

import { createBookingDraft } from './bookingSend'
import { createDraft } from './invoiceSend'

let db: FakeDb
beforeEach(() => {
  h.notified = 0
  db = new FakeDb()
  db.tables.ai_agents = [{ id: 'a1', user_id: 'u1' }]
})

describe('createBookingDraft', () => {
  const base = { agentId: 'a1', conversationId: 'cv', siteId: 's1', serviceName: 'Маникюр', startsAt: '2027-01-15T10:00:00.000Z', customerName: 'Айгуль', customerPhone: '+77011234567' }
  const book = (extra: Partial<typeof base> & { masterName?: string; notes?: string } = {}) => createBookingDraft(db as any, { ...base, ...extra })
  const drafts = () => db.tables.ai_agent_booking_drafts

  it('та же запись с уточнённым мастером: черновик один, мастер дописан, владелец уведомлён один раз', async () => {
    const id = await book()
    expect(await book({ customerName: 'айгуль ', masterName: 'Динара' })).toBe(id)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0]).toMatchObject({ master_name: 'Динара', status: 'pending_approval' })
    expect(h.notified).toBe(1)
    // Повтор без мастера уже названного мастера не стирает.
    await book()
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBe('Динара')
  })

  it.each([
    ['другой человек', { customerName: 'Дана' }],
    ['другая услуга', { serviceName: 'Педикюр' }],
    ['другое время', { startsAt: '2027-01-15T11:00:00.000Z' }],
    ['другой диалог', { conversationId: 'cv2' }],
  ])('%s: это отдельная запись', async (_what, extra) => {
    await book()
    await book(extra)
    expect(drafts()).toHaveLength(2)
  })

  it('клиент назвал другой номер: заявка та же, номер новый; номер чата названного не затирает', async () => {
    await book()
    await createBookingDraft(db as any, { ...base, customerPhone: '87019998877', phoneIsSaid: true })
    await createBookingDraft(db as any, { ...base, customerPhone: '+77010000001', phoneIsSaid: false })
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].customer_phone).toBe('87019998877')
  })

  it('прежний черновик уже решён владельцем: создаётся новый', async () => {
    await book()
    drafts()[0].status = 'confirmed'
    await book()
    expect(drafts()).toHaveLength(2)
  })
})

describe('createDraft (счёт)', () => {
  const item = { name: 'Чехол', qty: 1, unitPrice: 3000 }
  const base = { agentId: 'a1', conversationId: 'cv', customerName: 'Айгуль', customerPhone: '+77011234567', items: [item], total: 3000, source: 'ai_tool' as 'ai_tool' | 'flow_step', autoSend: false }
  const make = (extra: Partial<typeof base> = {}) => createDraft(db as any, { ...base, ...extra })
  const drafts = () => db.tables.ai_agent_invoice_drafts
  const seed = (status: string, secAgo: number) => {
    db.tables.ai_agent_invoice_drafts = [{ id: 'd0', conversation_id: 'cv', customer_name: 'Айгуль', customer_phone: '+77011234567', source: 'ai_tool', status, total: 3000, items: [{ qty: 1, unitPrice: 3000, name: 'Чехол', type: 'product' }], created_at: new Date(Date.now() - secAgo * 1000).toISOString() }]
  }

  it('тот же счёт следом: второй черновик не создаётся', async () => {
    seed('pending_approval', 10)
    expect(await make()).toEqual({ draftId: 'd0', sent: false })
    expect(drafts()).toHaveLength(1)
    expect(h.notified).toBe(0)
  })
  it('первый уже ушёл клиенту сам: второй раз не отправляется', async () => {
    seed('auto_sent', 10)
    expect(await make({ autoSend: true })).toEqual({ draftId: 'd0', sent: true })
    expect(drafts()).toHaveLength(1)
  })
  it('то же имя другими буквами и тот же номер через 8: это повтор', async () => {
    seed('auto_sent', 10)
    expect(await make({ autoSend: true, customerName: ' айгуль', customerPhone: '8 (701) 123-45-67' })).toEqual({ draftId: 'd0', sent: true })
    expect(drafts()).toHaveLength(1)
  })
  it.each([
    ['имя', { customerName: 'ТОО Ромашка' }, { customer_name: 'ТОО Ромашка', customer_phone: '+77011234567' }],
    ['телефон', { customerPhone: '87019998877' }, { customer_name: 'Айгуль', customer_phone: '87019998877' }],
  ])('клиент исправил %s, счёт ждёт владельца: обновлён тот же черновик', async (_what, extra, saved) => {
    seed('pending_approval', 10)
    expect(await make(extra)).toEqual({ draftId: 'd0', sent: false })
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0]).toMatchObject({ ...saved, status: 'pending_approval' })
  })
  it.each(['auto_sent', 'approved_sent', 'sending'])('клиент исправил имя, прежний счёт уже ушёл (%s): новый счёт, старый не тронут', async (status) => {
    seed(status, 10)
    expect(await make({ customerName: 'ТОО Ромашка' })).toMatchObject({ sent: false })
    expect(drafts().map((d: any) => d.customer_name)).toEqual(['Айгуль', 'ТОО Ромашка'])
  })
  it('владелец одобрил прежний счёт в этот же миг: он не меняется, создаётся новый', async () => {
    seed('pending_approval', 10)
    const from = db.from.bind(db)
    db.from = (table: string) => {
      const q = from(table)
      const update = q.update.bind(q)
      q.update = (patch) => { if (table === 'ai_agent_invoice_drafts') drafts()[0].status = 'sending'; return update(patch) }
      return q
    }
    await make({ customerName: 'ТОО Ромашка' })
    expect(drafts().map((d: any) => d.customer_name)).toEqual(['Айгуль', 'ТОО Ромашка'])
  })
  it('после исправления повтор того же счёта узнаётся по новым данным', async () => {
    seed('auto_sent', 60)
    const fixed = await make({ customerName: 'ТОО Ромашка' })
    drafts()[1].created_at = new Date().toISOString()
    expect(await make({ customerName: 'ТОО Ромашка' })).toEqual({ draftId: fixed.draftId, sent: false })
    expect(drafts()).toHaveLength(2)
  })
  it.each([
    ['другой человек с другим номером', () => seed('pending_approval', 10), { customerName: 'Дана', customerPhone: '87019998877' }],
    ['прошло время', () => seed('pending_approval', 600), {}],
    ['другие позиции', () => seed('pending_approval', 10), { items: [{ ...item, qty: 2 }], total: 6000 }],
    ['отклонён', () => seed('rejected', 10), {}],
    ['другой диалог', () => seed('pending_approval', 10), { conversationId: 'cv2' }],
    ['шаг сценария', () => seed('pending_approval', 10), { source: 'flow_step' as const }],
  ])('%s: создаётся новый', async (_what, prepare, extra) => {
    prepare()
    await make(extra)
    expect(drafts()).toHaveLength(2)
  })
})
