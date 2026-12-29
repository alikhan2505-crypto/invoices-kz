import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'
import { SALON_STARTER_DEFINITION } from '@/lib/aiAgent/salonStarterFlow'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена цепочек supabase-js и чужих SDK, как в соседних тестах */
// Тестовый чат обязан вести себя как живой канал: на первый же вопрос отвечает ИИ, а не кнопки.
const h = vi.hoisted(() => ({ db: null as any, prompts: [] as string[], debits: 0 }))
vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from(table: string) { const q = h.db.from(table); q.or = () => q; q.not = () => q; return q },
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
  }),
}))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = { create: async (p: any) => { h.prompts.push(p.messages[0].content); return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'URGENT: no\nREPLY: Ответ ИИ' }] } } }
  },
}))
vi.mock('@/lib/aiAgent/wallet', () => ({
  hasAiAgentBudget: async () => true, debitAiAgentWallet: async () => { h.debits++; return 0 },
  AI_AGENT_CREDITS_PER_AI_REPLY: 1, AI_AGENT_BUDGET_DEPLETED_REPLY: 'depleted',
}))

import { POST } from './route'

const QUESTION = 'Добрый вечер! Есть у вас маникюр, сколько стоит и сколько длится?'
const GREETING = SALON_STARTER_DEFINITION.steps[0].text
const ask = async (message: string, history: unknown[] = []) => {
  const res = await POST(new NextRequest('http://localhost/api/ai-agent/test-chat', {
    method: 'POST', headers: { authorization: 'Bearer t' }, body: JSON.stringify({ agentId: 'a1', message, history }),
  }))
  return res.json()
}

beforeEach(() => {
  h.db = new FakeDb()
  h.prompts = []
  h.debits = 0
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  h.db.tables.profiles = [{ id: 'u1', is_admin: true }]
  h.db.tables.ai_agents = [{ id: 'a1', user_id: 'u1', name: 'Салон', tone: 'friendly', goal: 'answer_questions', business_description: 'Салон', status: 'active', stop_phrases: [], history_pairs: 5, kaspi_catalog_off: true, salon_site_id: null }]
  h.db.tables.ai_agent_flows = [{ id: 'f1', agent_id: 'a1', is_start: true, created_at: '1', trigger_words: ['=запись'], definition: SALON_STARTER_DEFINITION }]
})
afterEach(() => { vi.unstubAllEnvs() })

describe('тестовый чат: первое сообщение', () => {
  it('вопрос: отвечает ИИ, одно списание', async () => {
    expect(await ask(QUESTION)).toEqual({ replyText: 'Ответ ИИ', source: 'ai' })
    expect(h.prompts[0]).toContain(QUESTION)
    expect(h.debits).toBe(1)
  })
  it('приветствие: стартовый сценарий, бесплатно', async () => {
    const r = await ask('Здравствуйте')
    expect(r.source).toBe('flow')
    expect(r.replyText).toContain(GREETING)
    expect(h.prompts).toHaveLength(0)
    expect(h.debits).toBe(0)
  })
})

describe('тестовый чат: история', () => {
  it('ответ сценария не приписан модели, вопрос без ответа не потерян', async () => {
    await ask('Я уже задал вопрос.', [{ role: 'user', text: QUESTION }, { role: 'agent', text: GREETING, source: 'flow' }])
    expect(h.prompts[0]).toContain(QUESTION)
    expect(h.prompts[0]).toContain(`не от тебя (автоматическое сообщение или сотрудник): "${GREETING}"`)
    expect(h.prompts[0]).not.toContain('Ты уже ответил(а)')
  })
  it('своим ответом модель считает только source: ai; без source или с незнакомым это чужой текст', async () => {
    await ask('Ещё вопрос', [
      { role: 'user', text: 'один' }, { role: 'agent', text: 'ответ один', source: 'ai' },
      { role: 'user', text: 'два' }, { role: 'agent', text: 'ответ два', source: 'нечто' },
      { role: 'user', text: 'три' }, { role: 'agent', text: 'ответ три' },
    ])
    expect(h.prompts[0]).toContain('Ты уже ответил(а): "ответ один"')
    expect(h.prompts[0]).not.toContain('Ты уже ответил(а): "ответ два"')
    expect(h.prompts[0]).not.toContain('Ты уже ответил(а): "ответ три"')
  })
})
