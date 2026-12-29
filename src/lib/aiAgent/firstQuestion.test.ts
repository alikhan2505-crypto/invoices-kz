import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'
import { SALON_STARTER_DEFINITION } from './salonStarterFlow'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена цепочек supabase-js и чужих SDK, как в соседних тестах */
// Сквозные тесты первого сообщения во всех каналах: настоящие обработчики и настоящий сборщик
// промпта, подменены только база, модель и отправка в чужие сервисы. Повод: чат для сайта,
// 29.12.2026, клиент первым сообщением спросил цену маникюра, а получил кнопки «Хотите записаться?».

const h = vi.hoisted(() => ({
  db: null as any,
  clock: 0,
  prompts: [] as string[],
  replies: [] as string[],
  flowSteps: [] as { channel: string; text: string }[],
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from(table: string) {
      const q = h.db.from(table)
      q.or = () => q
      q.not = () => q
      q.like = () => q
      const insert = q.insert.bind(q)
      q.insert = (row: any) => insert({ created_at: new Date(h.clock++).toISOString(), ...row })
      q.upsert = (row: any) => {
        const all = (h.db.tables[table] ??= [])
        const hit = all.find((r: any) => r.agent_id === row.agent_id && r.channel === row.channel && r.external_thread_id === row.external_thread_id)
        // Как настоящий upsert: строка появляется сразу, второй одновременный запрос находит её же.
        const target = hit ?? { id: `cv${all.length}`, start_flow_triggered: false, paused_for_human: false, active_flow_id: null, active_step_id: null }
        if (!hit) all.push(target)
        Object.assign(target, row)
        return q.eq('id', target.id)
      }
      return q
    },
  }),
}))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class {
    messages = {
      create: async (p: any) => {
        const c = p.messages[0].content
        h.prompts.push(typeof c === 'string' ? c : c.find((b: any) => b.type === 'text').text)
        return { stop_reason: 'end_turn', content: [{ type: 'text', text: `URGENT: no\nREPLY: ${h.replies.shift() ?? 'Ответ ИИ'}` }] }
      },
    }
  },
}))
vi.mock('@/lib/kaspiPay/crypto', () => ({ decryptAtRest: () => Buffer.from('tok') }))
vi.mock('./connection', () => ({ getKey: () => 'k', getMetaCapiKey: () => 'k' }))
vi.mock('./planGate', () => ({ agentReplyState: async () => 'reply', storesInboundOnly: () => false, agentCanReply: async () => true }))
vi.mock('./trainingExit', () => ({ exitTrainingIfDue: async () => false }))
vi.mock('./wallet', () => ({
  hasAiAgentBudget: async () => true, debitAiAgentWallet: async () => 0,
  AI_AGENT_CREDITS_PER_AI_REPLY: 1, AI_AGENT_BUDGET_DEPLETED_REPLY: 'depleted',
}))
vi.mock('@/lib/notifications', () => ({ createNotification: async () => {} }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {} }))
vi.mock('@/lib/whatsapp', () => ({
  WhatsAppApiError: class extends Error {},
  sendWhatsAppMessage: async () => {}, sendWhatsAppImage: async () => {}, sendWhatsAppCtaUrlButton: async () => {},
  sendWhatsAppFlowStep: async (_p: string, _to: string, step: any) => { h.flowSteps.push({ channel: 'whatsapp', text: step.text }) },
}))
vi.mock('@/lib/instagram', () => ({
  InstagramApiError: class extends Error {},
  replyToComment: async () => {}, sendDirectMessage: async () => {}, sendDirectImage: async () => {},
  sendInstagramButtonTemplate: async () => {}, sendPrivateReply: async () => {},
  sendInstagramFlowStep: async (_to: string, step: any) => { h.flowSteps.push({ channel: 'instagram', text: step?.text }) },
}))
vi.mock('@/lib/instagramProfile', () => ({ fetchInstagramUserHandle: async () => null }))

import { handleWebsiteIncoming } from './websiteWebhookHandler'
import { handleExternalApiIncoming } from './externalApiWebhookHandler'
import { handleWhatsAppIncoming, handleWhatsAppFlowButtonClick } from './whatsappWebhookHandler'
import { handleTenantIncoming } from './webhookHandler'
import { handleTelegramIncoming } from './telegramWebhookHandler'

const QUESTION = 'Добрый вечер! Есть у вас маникюр, сколько стоит и сколько длится?'
const REPEAT = 'Я уже задал вопрос. А ответа не было.'
const GREETING = SALON_STARTER_DEFINITION.steps[0].text

let n = 0
const waConn = { connectionId: 'c', agentId: 'a1', phoneNumberId: 'p', wabaId: 'w', accessToken: 't' }
const igConn = { connectionId: 'c', agentId: 'a1', externalAccountId: 'ig', accessToken: 't' }
const site = (text: string, isButtonClick = false) =>
  handleWebsiteIncoming({ connectionId: 'c', agentId: 'a1', widgetKey: 'k' }, { externalId: `e${n++}`, visitorId: 'v', text, isButtonClick })

// Обычное текстовое сообщение в каждый канал, где есть стартовый сценарий на первое сообщение.
const CHANNELS: [string, (text: string, extra?: any) => Promise<void>][] = [
  ['website', (text) => site(text)],
  ['api', (text) => handleExternalApiIncoming({ connectionId: 'c', agentId: 'a1' }, { externalUserId: 'v', text, isButtonClick: false })],
  ['whatsapp', (text, extra) => handleWhatsAppIncoming(waConn, { externalId: `e${n++}`, from: 'v', customerHandle: 'Клиент', incomingText: text, ...extra })],
  ['instagram', (text, extra) => handleTenantIncoming(igConn, { source: 'dm', externalId: `e${n++}`, fromUsername: 'v', replyTarget: 'v', incomingText: text, ...extra })],
]

const outbound = () => (h.db.tables.ai_agent_messages ?? []).filter((m: any) => m.direction === 'outbound')
// Сколько раз клиенту ушло приветствие сценария: у сайта и API это строка в базе, у остальных отправка.
const greetings = () => outbound().filter((m: any) => m.text === GREETING).length + h.flowSteps.filter(s => s.text === GREETING).length
const conv = () => h.db.tables.ai_agent_conversations[0]
const lastPrompt = () => h.prompts[h.prompts.length - 1]

beforeEach(() => {
  h.db = new FakeDb()
  h.db.unique.ai_agent_messages = []
  h.clock = Date.now() - 3_600_000
  h.prompts = []
  h.replies = []
  h.flowSteps = []
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.db.tables.ai_agents = [{
    id: 'a1', user_id: 'u1', name: 'Салон', tone: 'friendly', goal: 'answer_questions', business_description: 'Салон красоты',
    status: 'active', is_enabled: true, stop_phrases: ['позовите человека'], history_pairs: 5, kaspi_catalog_off: true, salon_site_id: null,
  }]
  h.db.tables.ai_agent_flows = [{
    id: 'f1', agent_id: 'a1', is_start: true, name: 'Запись на услугу', created_at: '1',
    trigger_words: ['=запись', '=записаться'], definition: SALON_STARTER_DEFINITION,
  }]
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('переписка 29.12.2026, чат для сайта', () => {
  it('на первый же вопрос отвечает ИИ, кнопок вместо ответа нет', async () => {
    h.replies = ['Маникюр есть, 6000 тенге, около часа.', 'Маникюр стоит 6000 тенге.']
    await site(QUESTION)
    expect(greetings()).toBe(0)
    expect(outbound().map((m: any) => m.text)).toEqual(['Маникюр есть, 6000 тенге, около часа.'])
    expect(lastPrompt()).toContain(QUESTION)

    await site(REPEAT)
    expect(lastPrompt()).toContain(QUESTION)
    expect(lastPrompt()).toContain('Маникюр есть, 6000 тенге, около часа.')
  })

  it('диалог, который уже начался со сценария: модель видит вопрос, оставшийся без ответа', async () => {
    h.db.tables.ai_agent_conversations = [{ id: 'cv', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }]
    h.db.tables.ai_agent_messages = [
      { id: 'm1', conversation_id: 'cv', direction: 'inbound', status: 'sent', text: QUESTION, external_id: 'old', created_at: new Date(h.clock - 2000).toISOString() },
      { id: 'm2', conversation_id: 'cv', direction: 'outbound', status: 'sent', is_ai_generated: false, text: GREETING, created_at: new Date(h.clock - 1000).toISOString() },
    ]
    await site(REPEAT)
    const p = lastPrompt()
    expect(p).toContain(QUESTION)
    expect(p).toContain(GREETING)
    // Чужой текст не приписан модели.
    expect(p).not.toContain(`Ты уже ответил(а): "${GREETING}"`)
    // Новое сообщение не попало в список неотвеченных второй раз.
    expect(p.split(REPEAT)).toHaveLength(2)
  })
})

describe.each(CHANNELS)('первое сообщение: %s', (channel, send) => {
  it('только приветствие: сценарий с кнопками, модель не вызывается', async () => {
    await send('Добрый вечер! 👋')
    expect(greetings()).toBe(1)
    expect(h.prompts).toHaveLength(0)
    expect(conv()).toMatchObject({ start_flow_triggered: true, active_flow_id: 'f1', active_step_id: 'greeting' })
  })

  it('вопрос: отвечает ИИ, отметка первого сообщения стоит, позже приветствие сценарий не запускает', async () => {
    await send(QUESTION)
    expect(greetings()).toBe(0)
    expect(h.prompts).toHaveLength(1)
    expect(lastPrompt()).toContain(QUESTION)
    expect(conv().start_flow_triggered).toBe(true)
    await send('Здравствуйте')
    expect(greetings()).toBe(0)
  })

  it('два одновременных приветствия запускают сценарий один раз', async () => {
    await Promise.all([send('Привет'), send('Здравствуйте')])
    expect(greetings()).toBe(1)
  })

  it('стоп-фраза в первом сообщении зовёт человека', async () => {
    h.db.tables.ai_agent_channel_connections = [{ agent_id: 'a1', channel, status: 'active', external_account_id: 'x', access_token_enc: 'x' }]
    await send('Здравствуйте, позовите человека')
    expect(greetings()).toBe(0)
    expect(h.prompts).toHaveLength(0)
    expect(conv().paused_for_human).toBe(true)
  })

  it('шаблон владельца срабатывает и на первое сообщение', async () => {
    h.db.tables.ai_agent_channel_connections = [{ agent_id: 'a1', channel, status: 'active', external_account_id: 'x', access_token_enc: 'x' }]
    h.db.tables.ai_agent_reply_templates = [{ id: 't', agent_id: 'a1', channel: null, trigger_words: ['адрес'], reply_text: 'Абая 10' }]
    await send('Здравствуйте, какой у вас адрес?')
    expect(outbound().map((m: any) => m.text)).toEqual(['Абая 10'])
    expect(h.prompts).toHaveLength(0)
  })

  it('слово-триггер стартового сценария работает как раньше', async () => {
    await send('Запись')
    expect(greetings()).toBe(1)
    expect(h.prompts).toHaveLength(0)
  })

  it('на вопрос ответил шаблон: следующий ответ ИИ видит и вопрос, и то, что заготовка не его', async () => {
    h.db.tables.ai_agent_channel_connections = [{ agent_id: 'a1', channel, status: 'active', external_account_id: 'x', access_token_enc: 'x' }]
    h.db.tables.ai_agent_reply_templates = [{ id: 't', agent_id: 'a1', channel: null, trigger_words: ['адрес'], reply_text: 'Абая 10' }]
    await send('Какой адрес и есть ли парковка?')
    await send('Так что с машиной?')
    expect(lastPrompt()).toContain('Какой адрес и есть ли парковка?')
    expect(lastPrompt()).toContain('Абая 10')
    expect(lastPrompt()).not.toContain('Ты уже ответил(а): "Абая 10"')
  })
})

describe('кнопки сценария в истории модели', () => {
  it('сайт: вместо служебного кода подпись кнопки', async () => {
    await site('Здравствуйте')
    await site('btn:greeting:1', true)
    await site('Маникюр')
    expect(lastPrompt()).toContain('Сначала узнать цены')
    expect(lastPrompt()).not.toContain('btn:')
  })

  it('WhatsApp: подпись берётся из сценария, в переписке её нет', async () => {
    const wa = CHANNELS[2][1]
    await wa('Здравствуйте')
    await handleWhatsAppFlowButtonClick(waConn, { externalId: 'click', from: 'v', clickedPayload: 'btn:greeting:1' })
    await wa('Маникюр')
    expect(lastPrompt()).toContain('Сначала узнать цены')
    expect(lastPrompt()).not.toContain('btn:')
  })
})

describe('картинки, голосовые, вложения: как раньше', () => {
  it.each([
    ['whatsapp', 'фото с подписью', 'Сколько стоит такой?', { media: { kind: 'image', base64: 'x', mediaType: 'image/jpeg' } }],
    ['whatsapp', 'голосовое', 'Сколько стоит маникюр?', { voice: true }],
    ['instagram', 'фото', '[Фото]', { media: { kind: 'image', base64: 'x', mediaType: 'image/jpeg' } }],
    ['instagram', 'голосовое', 'Сколько стоит маникюр?', { voice: true }],
    ['instagram', 'вложение без текста', '[Видео]', { attachmentOnly: true }],
  ])('%s, %s первым сообщением: стартовый сценарий', async (channel, _what, text, extra) => {
    await CHANNELS.find(c => c[0] === channel)![1](text, extra)
    expect(greetings()).toBe(1)
    expect(h.prompts).toHaveLength(0)
  })
})

describe('Instagram, готовый вопрос (ice breaker) первым сообщением', () => {
  it('отвечает шаблон по слову кнопки, а не стартовый сценарий', async () => {
    h.db.tables.ai_agent_reply_templates = [{ id: 't', agent_id: 'a1', channel: null, trigger_words: ['=цена'], reply_text: 'Маникюр 6000' }]
    await CHANNELS[3][1]('ЦЕНА', { fromPostback: true, loggedText: 'Сколько стоит?' })
    expect(greetings()).toBe(0)
    expect(outbound().map((m: any) => m.text)).toEqual(['Маникюр 6000'])
  })
})

describe('Telegram: сценарий только по /start, текст всегда шёл обычным путём', () => {
  it('приветствие текстом идёт в ИИ, вопрос после шаблона виден модели', async () => {
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, result: {} })))
    h.db.tables.ai_agent_reply_templates = [{ id: 't', agent_id: 'a1', channel: null, trigger_words: ['адрес'], reply_text: 'Абая 10' }]
    const tg = (text: string) => handleTelegramIncoming(
      { connectionId: 'c', agentId: 'a1', botId: 'b', botToken: 't', webhookSecret: 's' },
      { externalId: `e${n++}`, chatId: 'v', fromHandle: 'Клиент', incomingText: text })
    await tg('Привет')
    expect(h.prompts).toHaveLength(1)
    await tg('Какой адрес и есть ли парковка?')
    await tg('Так что с машиной?')
    expect(lastPrompt()).toContain('Какой адрес и есть ли парковка?')
    expect(lastPrompt()).toContain('Ушло клиенту не от тебя (автоматическое сообщение или сотрудник): "Абая 10"')
  })
})

describe('Instagram, длинный диалог', () => {
  it('неотвеченный вопрос виден и после двадцати сообщений', async () => {
    const send = CHANNELS[3][1]
    for (let i = 0; i < 12; i++) await send(`вопрос номер ${i}`)
    h.db.tables.ai_agent_messages.push({ id: 'q', conversation_id: conv().id, direction: 'inbound', status: 'sent', text: 'А парковка есть?', external_id: 'q', created_at: new Date(h.clock++).toISOString() })
    await send('Ау')
    expect(lastPrompt()).toContain('А парковка есть?')
    expect(lastPrompt()).toContain('вопрос номер 11')
  })
})
