import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена цепочек supabase-js и чужих SDK, как в соседних тестах */
// «Другой вариант» обязан видеть ту же историю, что и живой канал, когда писал черновик.
const h = vi.hoisted(() => ({ db: null as any, prompts: [] as string[], debits: 0, reply: 'Другой вариант' }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from(table: string) {
      const q = h.db.from(table)
      q.or = () => q
      q.lte = (col: string, val: string) => { q.filters.push((r: any) => String(r[col]) <= val); return q }
      return q
    },
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
  }),
}))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: async (p: any) => { h.prompts.push(p.messages[0].content); return { stop_reason: 'end_turn', content: [{ type: 'text', text: `URGENT: no\nREPLY: ${h.reply}` }] } } }
  },
}))
vi.mock('@/lib/aiAgent/wallet', () => ({ hasAiAgentBudget: async () => true, debitAiAgentWallet: async () => { h.debits++; return 0 } }))

import { POST } from './route'

const BASE = Date.now() - 10 * 86_400_000
const at = (sec: number) => new Date(BASE + sec * 1000).toISOString()
const row = (id: string, sec: number, direction: string, text: string, extra: object = {}) =>
  ({ id, conversation_id: 'cv', direction, text, status: 'sent', is_ai_generated: false, external_id: direction === 'inbound' ? `x-${id}` : null, created_at: at(sec), ...extra })
const regenerate = () => POST(new NextRequest('http://localhost/api/ai-agent/review/regenerate', {
  method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ messageId: 'draft' }),
}))

beforeEach(() => {
  h.db = new FakeDb()
  h.prompts = []
  h.debits = 0
  h.reply = 'Другой вариант'
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  h.db.tables.profiles = [{ id: 'u1', is_admin: true }]
  h.db.tables.ai_agents = [{ id: 'a1', user_id: 'u1', name: 'Салон', tone: 'friendly', goal: 'answer_questions', business_description: 'Салон', status: 'training', history_pairs: 5, kaspi_catalog_off: true }]
})
afterEach(() => { vi.unstubAllEnvs() })

describe.each(['whatsapp', 'telegram', 'instagram', 'website', 'api'])('«Другой вариант», %s', channel => {
  beforeEach(() => { h.db.tables.ai_agent_conversations = [{ id: 'cv', agent_id: 'a1', channel, customer_handle: 'Клиент' }] })

  it('вопрос, на который ответила заготовка, виден модели; сам черновик и более поздние сообщения нет', async () => {
    h.db.tables.ai_agent_messages = [
      row('q', 0, 'inbound', 'Есть маникюр, сколько стоит?'),
      row('t', 1, 'outbound', 'Заготовка владельца'),
      row('r', 60, 'inbound', 'Я уже задал вопрос.'),
      row('draft', 65, 'outbound', 'Старый вариант', { status: 'pending_review', is_ai_generated: true, regen_count: 3 }),
      row('later', 90, 'inbound', 'Позднее сообщение'),
    ]
    expect((await regenerate()).status).toBe(200)
    const p = h.prompts[0]
    expect(p).toContain('Есть маникюр, сколько стоит?')
    expect(p).toContain('не от тебя (автоматическое сообщение или сотрудник): "Заготовка владельца"')
    expect(p).not.toContain('Старый вариант')
    expect(p).not.toContain('Позднее сообщение')
    expect(p.split('Я уже задал вопрос.')).toHaveLength(2)
    expect(h.debits).toBe(1)
    expect(h.db.tables.ai_agent_messages.find((m: any) => m.id === 'draft').text).toBe('Другой вариант')
  })

  it('длинный диалог: берутся последние сообщения, а не первые', async () => {
    const pairs = Array.from({ length: 15 }, (_, i) => [row(`i${i}`, i * 10, 'inbound', `вопрос ${i}.`), row(`o${i}`, i * 10 + 5, 'outbound', `ответ ${i}.`, { is_ai_generated: true })]).flat()
    h.db.tables.ai_agent_messages = [...pairs, row('r', 1000, 'inbound', 'Последний'), row('draft', 1005, 'outbound', 'Старый', { status: 'pending_review', is_ai_generated: true, regen_count: 0 })]
    await regenerate()
    expect(h.prompts[0]).toContain('ответ 14.')
    expect(h.prompts[0]).not.toContain('вопрос 2.')
    expect(h.debits).toBe(0)
  })
})

// Одобренный вариант уходит клиенту: слова о заявке сверяются с базой, как в живом канале.
describe('«Другой вариант»: агент салона', () => {
  const booking = (extra: object = {}) => ({ id: 'd1', conversation_id: 'cv', service_name: 'Маникюр', master_name: null, starts_at: new Date(Date.now() + 86_400_000).toISOString(), customer_name: 'Алия', status: 'pending_approval', booking_id: null, created_at: at(3), ...extra })
  const draftText = () => h.db.tables.ai_agent_messages.find((m: any) => m.id === 'draft').text
  beforeEach(() => {
    h.db.tables.ai_agents[0].salon_site_id = 's1'
    h.db.tables.salon_sites = [{ id: 's1', salon: { name: 'Салон', services: [{ name: 'Маникюр' }], masters: [] } }]
    h.db.tables.ai_agent_conversations = [{ id: 'cv', agent_id: 'a1', channel: 'whatsapp', customer_handle: 'Клиент' }]
    h.db.tables.ai_agent_messages = [row('q', 0, 'inbound', 'Моя заявка принята?'), row('draft', 5, 'outbound', 'Старый вариант', { status: 'pending_review', is_ai_generated: true, regen_count: 0 })]
    h.reply = 'Ваша заявка на маникюр передана владельцу.'
  })
  it('заявки в диалоге нет: обещание в черновик не попадает', async () => {
    h.db.tables.ai_agent_booking_drafts = [booking({ conversation_id: 'other' })]
    expect((await regenerate()).status).toBe(200)
    expect(h.prompts[0]).toContain('Заявок и записей из этого чата нет')
    expect(draftText()).not.toContain('передана владельцу')
    expect(draftText()).toMatch(/ещё не оформлена/)
  })
  it('заявка есть: правда остаётся дословно', async () => {
    h.db.tables.ai_agent_booking_drafts = [booking()]
    await regenerate()
    expect(h.prompts[0]).toContain('ждёт подтверждения владельца')
    expect(draftText()).toBe(h.reply)
  })
  it('услуги салона известны проверке', async () => {
    h.db.tables.ai_agent_messages[0].text = 'Запишите на маникюр завтра в 15:00'
    h.reply = 'Маникюр, завтра, 15:00, есть! Имя?'
    await regenerate()
    expect(draftText()).toBe('Имя?')
  })
  it('агент без салона: промпт прежний', async () => {
    h.db.tables.ai_agents[0].salon_site_id = null
    await regenerate()
    expect(h.prompts[0]).not.toContain('ПРОВЕРЕНО ПО БАЗЕ')
    expect(draftText()).toBe(h.reply)
  })
})
