import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена цепочек supabase-js и чужих SDK, как в соседних тестах */
// «Другой вариант» обязан видеть ту же историю, что и живой канал, когда писал черновик.
const h = vi.hoisted(() => ({ db: null as any, prompts: [] as string[], debits: 0 }))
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
    messages = { create: async (p: any) => { h.prompts.push(p.messages[0].content); return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'URGENT: no\nREPLY: Другой вариант' }] } } }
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
