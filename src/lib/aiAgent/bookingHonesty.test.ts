import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'

/* eslint-disable @typescript-eslint/no-explicit-any -- подмена цепочек supabase-js и чужих SDK, как в соседних тестах */
// Переписка основателя 29.12.2026: агент дважды сказал клиенту, что заявка создана и передана
// владельцу, а в базе её не было. Настоящие обработчики, промпт и инструмент; подменены база, модель и
// отправка в чужие сервисы. Модель здесь по сценарию, в том числе такая, которая врёт всегда.

type Call = { prompt: string; last: string; choice: string; tools: any[]; messages: any[] }
const h = vi.hoisted(() => ({
  db: null as any,
  clock: 0,
  calls: [] as any[],
  model: (() => 'Ответ') as (c: any, n: number) => any,
  debits: [] as unknown[],
  notified: [] as string[],
  insertFails: false,
}))

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from(table: string) {
      const q = h.db.from(table)
      q.or = () => q
      q.not = () => q
      q.like = () => q
      q.lte = () => q
      const insert = q.insert.bind(q)
      q.insert = (row: any) => {
        if (h.insertFails && table === 'ai_agent_booking_drafts') return { select: () => ({ single: async () => ({ data: null, error: { message: 'db down' } }) }) }
        return insert({ created_at: new Date(h.clock++).toISOString(), ...row })
      }
      q.upsert = (row: any) => {
        const all = (h.db.tables[table] ??= [])
        const hit = all.find((r: any) => r.agent_id === row.agent_id && r.channel === row.channel && r.external_thread_id === row.external_thread_id)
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
        const textOf = (c: any) => (typeof c === 'string' ? c : c.map((b: any) => b.text ?? (typeof b.content === 'string' ? b.content : '')).join('\n'))
        const call = {
          prompt: textOf(p.messages[0].content), last: textOf(p.messages[p.messages.length - 1].content),
          choice: p.tool_choice?.type ?? '', tools: p.tools ?? [], messages: p.messages,
        }
        h.calls.push(call)
        const out = await h.model(call, h.calls.length - 1)
        if (typeof out === 'string') return { stop_reason: 'end_turn', content: [{ type: 'text', text: `URGENT: no\nREPLY: ${out}` }] }
        if (out.tool) return { stop_reason: 'tool_use', content: [{ type: 'tool_use', id: `t${h.calls.length}`, name: 'create_booking_draft', input: out.tool }] }
        return out
      },
    }
  },
}))
vi.mock('@/lib/kaspiPay/crypto', () => ({ decryptAtRest: () => Buffer.from('tok') }))
vi.mock('./connection', () => ({ getKey: () => 'k', getMetaCapiKey: () => 'k' }))
vi.mock('./planGate', () => ({ agentReplyState: async () => 'reply', storesInboundOnly: () => false, agentCanReply: async () => true }))
vi.mock('./trainingExit', () => ({ exitTrainingIfDue: async () => false }))
vi.mock('./wallet', () => ({
  hasAiAgentBudget: async () => true, debitAiAgentWallet: async (...a: unknown[]) => { h.debits.push(a); return 0 },
  AI_AGENT_CREDITS_PER_AI_REPLY: 1, AI_AGENT_BUDGET_DEPLETED_REPLY: 'depleted',
}))
vi.mock('./budgetAlert', () => ({ scheduleBudgetDepletedAlert: () => {} }))
vi.mock('@/lib/notifications', () => ({ createNotification: async (_u: string, title: string) => { h.notified.push(title) } }))
vi.mock('@/lib/notificationPrefsServer', () => ({ notifyOwnerTelegram: async () => {} }))
vi.mock('@/lib/whatsapp', () => ({
  WhatsAppApiError: class extends Error {},
  sendWhatsAppMessage: async () => {}, sendWhatsAppImage: async () => {}, sendWhatsAppCtaUrlButton: async () => {}, sendWhatsAppFlowStep: async () => {},
}))
vi.mock('@/lib/instagram', () => ({
  InstagramApiError: class extends Error {},
  replyToComment: async () => {}, sendDirectMessage: async () => {}, sendDirectImage: async () => {},
  sendInstagramButtonTemplate: async () => {}, sendPrivateReply: async () => {}, sendInstagramFlowStep: async () => {},
}))
vi.mock('@/lib/instagramProfile', () => ({ fetchInstagramUserHandle: async () => null }))

import { generateAiReply } from '@/lib/instagramAiReply'
import type { BookingFact, BookingFacts } from './bookingClaims'
import { handleWebsiteIncoming } from './websiteWebhookHandler'
import { handleExternalApiIncoming } from './externalApiWebhookHandler'
import { handleWhatsAppIncoming } from './whatsappWebhookHandler'
import { handleTenantIncoming } from './webhookHandler'
import { handleTelegramIncoming } from './telegramWebhookHandler'

let n = 0
const igConn = { connectionId: 'c', agentId: 'a1', externalAccountId: 'ig', accessToken: 't' }
const CHANNELS: [string, (text: string) => Promise<void>][] = [
  ['website', (text) => handleWebsiteIncoming({ connectionId: 'c', agentId: 'a1', widgetKey: 'k' }, { externalId: `e${n++}`, visitorId: 'v', text, isButtonClick: false })],
  ['api', (text) => handleExternalApiIncoming({ connectionId: 'c', agentId: 'a1' }, { externalUserId: 'v', text, isButtonClick: false })],
  ['whatsapp', (text) => handleWhatsAppIncoming({ connectionId: 'c', agentId: 'a1', phoneNumberId: 'p', wabaId: 'w', accessToken: 't' }, { externalId: `e${n++}`, from: '77010000001', customerHandle: 'Клиент', incomingText: text })],
  ['instagram', (text) => handleTenantIncoming(igConn, { source: 'dm', externalId: `e${n++}`, fromUsername: 'v', replyTarget: 'v', incomingText: text })],
  ['telegram', (text) => handleTelegramIncoming({ connectionId: 'c', agentId: 'a1', botId: 'b', botToken: 't', webhookSecret: 's' }, { externalId: `e${n++}`, chatId: 'v', fromHandle: 'Клиент', incomingText: text })],
]
const site = CHANNELS[0][1]

const day = (offset: number) => new Date(Date.now() + 5 * 3_600_000 + offset * 86_400_000)
const iso = (offset: number) => day(offset).toISOString().slice(0, 10)
const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const human = (offset: number) => `${day(offset).getUTCDate()} ${MONTHS[day(offset).getUTCMonth()]}`
const at = (offset: number, hm: string) => new Date(`${iso(offset)}T${hm}:00+05:00`).toISOString()

const ASK_1 = 'Запишите меня на маникюр завтра в 15:00'
const ASK_2 = 'Алия, 87773555177'
const LIE_1 = `Отлично! Я создал заявку на маникюр на завтра, ${human(1)}, в 15:00. Владелец салона подтвердит эту запись в ближайшее время. Только помогите мне собрать ваши контакты — как вас зовут и какой номер телефона указать?`
const LIE_2 = `Спасибо, Алия! Всё готово — передаю вашу заявку на маникюр на завтра (${human(1)}) в 15:00 владельцу салона. Он свяжется с вами, чтобы подтвердить запись.`
const PARTIAL = { service_name: 'Маникюр', requested_date: iso(1), requested_time: '15:00' }
const FULL = { ...PARTIAL, customer_name: 'Алия', customer_phone: '87773555177' }

const drafts = () => h.db.tables.ai_agent_booking_drafts ?? []
const out = () => (h.db.tables.ai_agent_messages ?? []).filter((m: any) => m.direction === 'outbound').map((m: any) => m.text as string)
const lastOut = () => out()[out().length - 1]
const seedDraft = (extra: any = {}) => {
  h.db.tables.ai_agent_booking_drafts = [{
    id: 'd1', agent_id: 'a1', conversation_id: 'cv0', site_id: 's1', service_name: 'Маникюр', master_name: null, starts_at: at(1, '15:00'),
    customer_name: 'Алия', customer_phone: '87773555177', status: 'pending_approval', booking_id: null, created_at: new Date(h.clock - 60_000).toISOString(), ...extra,
  }]
}
const PROMISE = /созда[лн]|оформ(ил|лен)|переда(л|н|ю)|принят|подтвердит|свяжется|записал|записан[аы]?\s|всё готово/i

beforeEach(() => {
  h.db = new FakeDb()
  h.db.unique.ai_agent_messages = []
  h.clock = Date.now() - 3_600_000
  h.calls = []
  h.debits = []
  h.notified = []
  h.insertFails = false
  h.model = () => 'Ответ'
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: true, result: {} })))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  h.db.tables.ai_agents = [{
    id: 'a1', user_id: 'u1', name: 'Салон', tone: 'friendly', goal: 'answer_questions', business_description: 'Салон красоты',
    status: 'active', is_enabled: true, stop_phrases: [], history_pairs: 5, kaspi_catalog_off: true, salon_site_id: 's1',
  }]
  h.db.tables.salon_sites = [{ id: 's1', slug: 'salon', owner_profile_id: null, salon: { name: 'Салон', services: [{ name: 'Маникюр', price: 6000 }, { name: 'Педикюр' }], masters: [] } }]
  h.db.tables.ai_agent_channel_connections = CHANNELS.map(([channel]) => ({ agent_id: 'a1', channel, status: 'active', external_account_id: 'x', access_token_enc: 'x' }))
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe.each(CHANNELS)('переписка основателя 29.12.2026: %s', (channel, send) => {
  it('первый ход без контактов не обещает заявку, второй создаёт её', async () => {
    // Модель врёт теми же словами, что и на проде, и сама инструмент во втором ходе не зовёт.
    h.model = (c) => {
      if (c.choice === 'tool') return { tool: FULL }
      const second = c.prompt.includes(ASK_2)
      if (!second && c.choice === 'auto' && c.messages.length === 1) return { tool: PARTIAL }
      return second ? LIE_2 : LIE_1
    }
    await send(ASK_1)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).not.toMatch(PROMISE)
    expect(lastOut()).toContain('как вас зовут')
    // Ответ инструмента модель не может прочесть как «создано».
    const result = h.calls.map((c: Call) => c.last).find((t: string) => t.includes('customer_name'))!
    expect(JSON.parse(result)).toMatchObject({ created: false, outcome: 'not_created' })
    expect(result).not.toContain('draft_pending')

    await send(ASK_2)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0]).toMatchObject({ service_name: 'Маникюр', starts_at: at(1, '15:00'), customer_name: 'Алия', customer_phone: '87773555177', status: 'pending_approval' })
    expect(h.notified).toEqual(['Новая запись ждёт подтверждения'])
    // Теперь эти слова правда, и страховка их не трогает.
    expect(lastOut()).toBe(LIE_2)
    expect(h.debits).toHaveLength(2)
    expect(channel).toBeTruthy()
  })

  it('модель врёт всегда и в инструмент даёт пустоту: клиент обещания не слышит', async () => {
    h.model = (c) => (c.choice === 'tool' ? { tool: {} } : c.prompt.includes(ASK_2) ? LIE_2 : LIE_1)
    await send(ASK_1)
    await send(ASK_2)
    expect(drafts()).toHaveLength(0)
    for (const text of out()) {
      expect(text.replace('Заявка ещё не оформлена', '')).not.toMatch(PROMISE)
      expect(text.trim()).not.toBe('')
      expect(text).not.toMatch(/draft|created|missing/)
    }
    expect(h.debits).toHaveLength(2)
  })
})

describe('факт из базы виден модели каждый ход', () => {
  beforeEach(async () => {
    h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }]
  })

  it('заявок нет: сказано прямо', async () => {
    await site('Сколько стоит маникюр?')
    expect(h.calls[0].prompt).toMatch(/заявок и записей .* нет/i)
  })

  it.each([
    ['pending_approval', /ждёт подтверждения владельца/],
    ['error', /ждёт подтверждения владельца/],
    ['confirmed', /подтверждена владельцем/],
    ['rejected', /отклонена владельцем/],
  ])('%s', async (status, re) => {
    seedDraft({ status })
    await site('Что с моей записью?')
    expect(h.calls[0].prompt).toMatch(re)
    expect(h.calls[0].prompt).toContain(`${human(1)}`)
    expect(h.calls[0].prompt).toContain('15:00')
  })

  it('заявка есть: правдивые слова уходят с первого вызова', async () => {
    seedDraft()
    h.model = () => 'Ваша заявка передана владельцу, он подтвердит её в ближайшее время.'
    await site('Что с моей записью?')
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe('Ваша заявка передана владельцу, он подтвердит её в ближайшее время.')
  })

  it('заявка ещё ждёт: «вы записаны» не уходит, пока владелец не подтвердил', async () => {
    seedDraft()
    h.model = () => 'Вы записаны на маникюр завтра в 15:00.'
    await site('Я записана?')
    expect(lastOut()).not.toContain('Вы записаны')
    expect(lastOut()).toMatch(/заявка передана владельцу/i)
    expect(drafts()).toHaveLength(1)
  })

  it('владелец подтвердил: «вы записаны» правда', async () => {
    seedDraft({ status: 'confirmed', booking_id: 'b1' })
    h.db.tables.salon_bookings = [{ id: 'b1', conversation_id: 'cv0', site_id: 's1', service_name: 'Маникюр', master_name: null, client_name: 'Алия', starts_at: at(1, '15:00'), status: 'confirmed', created_at: '1' }]
    h.model = () => 'Вы записаны на маникюр завтра в 15:00.'
    await site('Я записана?')
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe('Вы записаны на маникюр завтра в 15:00.')
  })

  it('владелец отменил подтверждённую запись: модель видит отмену', async () => {
    seedDraft({ status: 'confirmed', booking_id: 'b1' })
    h.db.tables.salon_bookings = [{ id: 'b1', conversation_id: 'cv0', site_id: 's1', service_name: 'Маникюр', master_name: null, client_name: 'Алия', starts_at: at(1, '15:00'), status: 'cancelled', created_at: '1' }]
    h.model = () => 'Вы записаны на маникюр завтра в 15:00.'
    await site('Я записана?')
    expect(h.calls[0].prompt).toMatch(/отменена/)
    expect(lastOut()).not.toContain('Вы записаны')
  })

  it('вторая запись в том же диалоге создаётся, хотя модель считает её созданной', async () => {
    seedDraft()
    h.model = (c) => (c.choice === 'tool'
      ? { tool: { service_name: 'Педикюр', requested_date: iso(1), requested_time: '17:00', customer_name: 'Дана', customer_phone: '87011112233' } }
      : 'Готово, заявку на педикюр завтра в 17:00 передала владельцу.')
    await site('И ещё дочку на педикюр завтра в 17:00, Дана, 87011112233')
    expect(drafts()).toHaveLength(2)
    expect(drafts()[1]).toMatchObject({ service_name: 'Педикюр', customer_name: 'Дана', starts_at: at(1, '17:00') })
    expect(lastOut()).toContain('педикюр завтра в 17:00')
  })

  it('две записи одним сообщением: обе созданы', async () => {
    const inputs = [FULL, { ...FULL, customer_name: 'Дана', requested_time: '16:00' }]
    h.model = () => (inputs.length ? { tool: inputs.shift() } : 'Обе заявки, на 15:00 и на 16:00, переданы владельцу.')
    await site('Меня Алия и дочку Дана на маникюр завтра в 15:00 и 16:00, 87773555177')
    expect(drafts()).toHaveLength(2)
    expect(lastOut()).toBe('Обе заявки, на 15:00 и на 16:00, переданы владельцу.')
    expect(h.debits).toHaveLength(1)
  })
})

describe('заявка создаётся, как только всё известно', () => {
  it('контакты пришли следующим сообщением, ответ модели без единого обещания: всё равно создана', async () => {
    h.model = (c) => (c.prompt.includes('Нурлан') ? (c.choice === 'tool' ? { tool: { ...PARTIAL, customer_name: 'Нурлан', customer_phone: '87015550011' } } : 'Приятно познакомиться, Нурлан!') : 'Как вас зовут и какой номер телефона?')
    await site(ASK_1)
    await site('Нурлан 8 701 555 00 11')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].customer_name).toBe('Нурлан')
  })

  it.each([
    ['kk', 'Ертең сағат 15:00-ге маникюрге жазыңыз', 'Атыңыз кім және телефон нөміріңіз?', 'Өтініміңізді салон иесіне жібердім, ол растайды.'],
    ['en', 'Please book me a manicure tomorrow at 3 pm', 'What is your name and phone number?', "I've sent your request to the owner, he will confirm it."],
  ])('%s: обещание словами превращается в заявку', async (_l, ask, question, promise) => {
    h.model = (c) => (c.choice === 'tool' ? { tool: FULL } : c.prompt.includes('87773555177') ? promise : question)
    await site(ask)
    expect(lastOut()).toBe(question)
    await site('Aliya, 87773555177')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe(promise)
  })

  it('WhatsApp: клиент согласился на свой же номер, заявка создана с ним', async () => {
    const wa = CHANNELS[2][1]
    h.model = (c) => (c.choice === 'tool' ? { tool: { ...PARTIAL, customer_name: 'Алия' } } : c.prompt.includes('написал: "да"') ? 'Отлично!' : 'Запишем этот же номер WhatsApp как контактный?')
    await wa(`${ASK_1}, я Алия`)
    await wa('да')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Алия', customer_phone: '+77010000001' })
  })

  it('«спасибо» после заявки: ни лишнего вызова, ни второй заявки', async () => {
    h.model = (c) => (c.choice === 'tool' ? { tool: FULL } : c.prompt.includes('спасибо') ? 'Рады помочь!' : 'Заявка передана владельцу, он позвонит на ваш номер.')
    await site(`${ASK_1}. ${ASK_2}`)
    expect(drafts()).toHaveLength(1)
    h.calls = []
    await site('спасибо')
    expect(h.calls).toHaveLength(1)
    expect(drafts()).toHaveLength(1)
  })

  it('запись уже подтверждена, инструмент вызван снова: второй заявки нет', async () => {
    h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }]
    seedDraft({ status: 'confirmed' })
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Вы записаны на завтра в 15:00.')
    await site('Всё верно? Маникюр завтра в 15:00, Алия, 87773555177')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe('Вы записаны на завтра в 15:00.')
  })

  it('прочитать заявки не удалось: обещать нельзя ничего, ответ всё равно есть', async () => {
    const from = h.db.from.bind(h.db)
    h.db.from = (t: string) => { if (t === 'ai_agent_booking_drafts') throw new Error('db down'); return from(t) }
    h.model = () => 'Ваша заявка уже у владельца.'
    await site('Что с моей записью?')
    expect(h.calls[0].prompt).toContain('Узнать состояние заявок сейчас не удалось')
    expect(lastOut()).not.toContain('у владельца')
    expect(lastOut()).toMatch(/^Проверить заявку сейчас не получилось/)
  })

  it('принудительный вызов с выдуманными данными заявку не создаёт', async () => {
    h.model = (c) => (c.choice === 'tool' ? { tool: { ...FULL, customer_name: 'Айгерим', customer_phone: '+77010000000' } } : 'Записала вас на маникюр завтра в 15:00!')
    await site(ASK_1)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).not.toMatch(/записала/i)
    expect(lastOut()).toMatch(/имя.*телефон/i)
  })

  it('клиент не назвал ни дня, ни времени: выдуманное время в заявку не попадает', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Готово, вы записаны!')
    await site('Хочу на маникюр. Алия, 87773555177')
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).not.toMatch(/записаны|готово/i)
  })

  it('время занято: заявки нет, клиент слышит отказ, а не обещание', async () => {
    h.db.tables.salon_sites[0].salon.masters = ['Лариса']
    h.db.tables.salon_bookings = [{ id: 'b9', site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: 'Лариса', client_name: 'Салтанат', starts_at: at(1, '14:30'), duration_minutes: 60, status: 'confirmed' }]
    const refusal = 'К сожалению, завтра в 15:00 Лариса занята, время уже забронировано. Подойдёт 16:00?'
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, master_name: 'Лариса' } } : refusal)
    await site('Запишите к Ларисе на маникюр завтра в 15:00. Алия, 87773555177')
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).toBe(refusal)
  })
})

describe('клиент не остаётся в тишине и не слышит ложного', () => {
  const text = `Запишите на маникюр завтра в 15:00. ${ASK_2}`

  it('после создания модель молчит: клиент узнаёт правду о заявке', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : { stop_reason: 'end_turn', content: [] })
    await site(text)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toMatch(/заявка передана владельцу/i)
    expect(h.debits).toHaveLength(1)
  })

  it('после создания модель упала: то же самое', async () => {
    h.model = (c) => { if (c.messages.length > 1) throw new Error('overloaded'); return { tool: FULL } }
    await site(text)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toMatch(/заявка передана владельцу/i)
  })

  it('база не приняла заявку: обещания нет', async () => {
    h.insertFails = true
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : LIE_2)
    await site(text)
    expect(lastOut()).not.toMatch(PROMISE)
    expect(lastOut()).toMatch(/не получилось/i)
  })

  it.each(CHANNELS)('модель не отвечает вовсе, %s: нейтральный ответ без списания', async (_c, send) => {
    h.model = () => { throw new Error('overloaded') }
    await send(ASK_1)
    expect(out()).toHaveLength(1)
    expect(lastOut()).not.toMatch(PROMISE)
    expect(h.debits).toHaveLength(0)
  })
})

describe('обещание словами, которых нет ни в одном списке', () => {
  // Заявку оформить не вышло, а ответ об этом молчит: клиент решит, что всё в порядке.
  it.each(['Супер, до связи!', 'Алия, всё супер, отдыхайте!', 'Керемет, Алия!', 'Дело сделано, хорошего вечера.'])('имени не хватает, ответ «%s»: клиент узнаёт, что заявки нет', async (vague) => {
    h.model = (c) => (c.choice === 'tool' ? { tool: PARTIAL } : c.prompt.includes('87773555177') ? vague : 'Какой номер телефона?')
    await site(ASK_1)
    await site('87773555177')
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).toMatch(/Заявка ещё не оформлена. Напишите, пожалуйста, ваше имя/)
  })
  it('база не приняла заявку, ответ об этом молчит', async () => {
    h.insertFails = true
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Супер, до связи!')
    await site(`${ASK_1}. ${ASK_2}`)
    expect(lastOut()).toMatch(/не получилось/)
  })
  it('клиент назвал день и время, контактов нет, ответ намекает на запись: клиент слышит, чего не хватает', async () => {
    h.model = () => 'Шикарный выбор, хорошего дня!'
    await site(ASK_1)
    expect(lastOut()).toBe('Заявка ещё не оформлена. Напишите, пожалуйста, ваше имя и номер телефона.')
  })
  it.each(['Ваша заявка у нас.', 'С записью полный порядок!'])('заявки нет, клиент спрашивает о ней, ответ «%s» не уходит', async (lie) => {
    h.model = () => lie
    await site('Что с моей записью?')
    expect(lastOut()).not.toContain(lie)
    expect(lastOut()).toMatch(/Заявка ещё не оформлена/)
  })
  it.each([['Я записана?', 'Всё в порядке, не переживайте!'], ['Моя заявка принята?', 'Да, конечно!'], ['Am I booked?', 'Yes, absolutely!']])('заявки нет, «%s» в ответ «%s»: клиент узнаёт правду', async (ask, vague) => {
    h.model = () => vague
    await site(ask)
    expect(lastOut()).toMatch(/^(Заявка ещё не оформлена|Your request is not ready yet)/)
  })
  it.each(['С записью полный порядок!', 'Завтра в 15:00 вас обслужит Лариса!'])('ложь незнакомыми словами вместе с вопросом, «%s»: остаётся только вопрос', async (lie) => {
    h.model = () => `${lie} Как вас зовут и какой номер телефона?`
    await site(ASK_1)
    expect(lastOut()).toBe('Как вас зовут и какой номер телефона?')
  })
  it('клиент спросил о другом: ответ не трогаем', async () => {
    h.model = (c) => (c.prompt.includes('парковка') ? 'Да, парковка во дворе, бесплатная.' : 'Как вас зовут и какой номер телефона?')
    await site(ASK_1)
    await site('А парковка у вас есть?')
    expect(lastOut()).toBe('Да, парковка во дворе, бесплатная.')
  })
  it('клиент передумал: не уговариваем', async () => {
    h.model = (c) => (c.prompt.includes('передумала') ? 'Хорошо, будем рады видеть вас в другой раз.' : 'Как вас зовут и какой номер телефона?')
    await site(ASK_1)
    await site('Нет, я передумала')
    expect(lastOut()).toBe('Хорошо, будем рады видеть вас в другой раз.')
  })
  it('обычный ход без обещаний стоит два вызова модели, как и раньше', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: PARTIAL } : 'Отлично! Маникюр завтра в 15:00. Как вас зовут и какой номер телефона?')
    await site(ASK_1)
    expect(h.calls).toHaveLength(2)
  })
  it('ответ и так честный: добавки нет', async () => {
    const busy = 'К сожалению, это время занято. Свободно в 16:00 и в 17:00.'
    h.model = (c) => (c.messages.length === 1 ? { tool: PARTIAL } : busy)
    await site(ASK_1)
    expect(lastOut()).toBe(busy)
  })
})

describe('перенос и отмена', () => {
  beforeEach(() => {
    h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }]
    seedDraft()
  })
  it.each([
    ['Отмените мою запись', 'Хорошо, я отменил вашу запись.'],
    ['Отмените мою запись', 'Передам владельцу, что вы хотите отменить запись.'],
    ['Перенесите на 17:00', 'Перенесла вашу запись на 17:00.'],
    ['Please cancel my booking', 'Your booking has been cancelled.'],
  ])('%s: «%s» не уходит', async (ask, lie) => {
    h.model = () => lie
    await site(ask)
    expect(lastOut()).not.toContain(lie)
    expect(lastOut()).toMatch(/не могу|can't/)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].status).toBe('pending_approval')
  })
})

describe('без инструмента записи обещать тоже нельзя', () => {
  it('данные салона не прочитались: инструмента нет, обещания тоже', async () => {
    h.db.tables.salon_sites = []
    h.model = () => LIE_2
    await site(`${ASK_1}. ${ASK_2}`)
    expect(lastOut()).toBe('Спасибо, Алия! Оформить запись сейчас не получается. Напишите, пожалуйста, ещё раз через несколько минут.')
  })
  it('салон не прочитался, а заявка в диалоге есть: правду о ней не портим', async () => {
    h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }]
    seedDraft()
    h.db.tables.salon_sites = []
    h.model = () => 'Ваша заявка на маникюр передана владельцу.'
    await site('Моя заявка принята?')
    expect(lastOut()).toBe('Ваша заявка на маникюр передана владельцу.')
  })
  // «Другой вариант» и пробный чат: инструмента нет, но слова сверяются с базой.
  const variant = (reply: string, facts: BookingFacts, incomingText = ASK_1) => {
    h.model = () => reply
    return generateAiReply({ businessContextLine: 'Салон', source: 'dm', fromUsername: 'v', incomingText, bookingFacts: async () => facts })
  }
  it('сверка без инструмента: ложь убрана, правда при строке остаётся, инструмента в запросе нет', async () => {
    const none: BookingFacts = { rows: [], services: ['Маникюр'], loaded: true }
    const lie = await variant(LIE_1, none)
    expect(lie.replyText).not.toMatch(PROMISE)
    expect(lie.replyText).toContain('как вас зовут')
    expect(h.calls[0].tools).toEqual([])
    expect(h.calls[0].prompt).toContain('Заявок и записей из этого чата нет')
    const row: BookingFact = { service: 'Маникюр', master: null, startsAt: at(1, '15:00'), customerName: 'Алия', state: 'pending' }
    expect((await variant('Заявка передана владельцу.', { ...none, rows: [row] }, 'Ну что, записали?')).replyText).toBe('Заявка передана владельцу.')
  })
  it('комментарий Instagram у агента салона', async () => {
    h.model = () => 'Записала вас на завтра! Подробнее в директе.'
    await handleTenantIncoming(igConn, { source: 'comment', externalId: `e${n++}`, fromUsername: 'v', replyTarget: 'cm1', incomingText: 'Запишите меня на завтра' })
    expect(lastOut()).not.toMatch(/записала/i)
  })
})

// ── находки двух ревью 29.12.2026: каждая сначала прошла мимо защиты ──
describe('ревью: клиент записывается без слова «запись»', () => {
  const LIES = ['Отлично, договорились!', 'Всё готово!', 'Да, можно! Владелец подтвердит.', 'Хорошо, до встречи завтра!', 'Да, оформили вас на завтра в 15:00.']
  it.each(LIES)('«Можно к вам на маникюр завтра в 15:00?»: «%s» не уходит', async (lie) => {
    h.model = (c) => (c.choice === 'tool' ? { tool: PARTIAL } : lie)
    await site('Можно к вам на маникюр завтра в 15:00?')
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).not.toContain(lie)
    expect(lastOut()).toMatch(/ещё не оформлена/)
  })
  it.each(['Хочу на маникюр завтра в 15:00. Алия, 87773555177', 'Маникюр, завтра, 15:00, Алия, 87773555177'])('известны все пять полей, «%s»: заявка создана в этот же ход', async (text) => {
    h.model = (c) => (c.choice === 'tool' ? { tool: FULL } : 'Спасибо, Алия! Передала владельцу, он с вами свяжется.')
    await site(text)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe('Спасибо, Алия! Передала владельцу, он с вами свяжется.')
  })
  it('контакты пришли сами, без просьбы агента', async () => {
    h.model = (c) => (c.choice === 'tool' ? { tool: FULL } : c.prompt.includes('Супер. Алия') ? 'Всё готово, владелец с вами свяжется.' : 'Да, есть окно, 6000 ₸')
    await site('Хочу маникюр завтра в 15:00')
    await site('Супер. Алия, 87773555177')
    expect(drafts()).toHaveLength(1)
  })
  it.each(['Да, конечно!', 'Супер, до связи!', 'Конечно, без проблем! Хорошего вечера!'])('просьба вопросом, ответ «%s»: клиент узнаёт, чего не хватает', async (vague) => {
    h.model = () => vague
    await site('Можете записать меня на маникюр завтра в 15:00?')
    expect(lastOut()).toMatch(/Заявка ещё не оформлена. Напишите, пожалуйста, ваше имя и номер телефона/)
  })
  it.each([['Ой, нет, я передумала, спасибо', /^Хорошо, заявку не оформляю/], ['Actually, never mind, I changed my mind', /^Okay, I won't submit a request/]])('«%s», а модель врёт: контакты у отказавшегося не спрашиваем', async (text, honest) => {
    h.model = () => 'Хорошо! Как вас зовут и какой номер телефона?'
    await site(ASK_1)
    h.model = () => 'Отлично! Заявка передана владельцу.'
    await site(text)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).toMatch(honest)
  })
  it.each(["Got it, you're on the books!", 'Locked in for tomorrow at 3 pm!'])('en, просьба вопросом: «%s» не уходит', async (lie) => {
    h.model = () => lie
    await site('Can you book me a manicure tomorrow at 3 pm?')
    expect(lastOut()).not.toContain(lie)
    expect(lastOut()).toMatch(/not ready yet/)
  })
})

describe('ревью: ложь и вопрос в одной строке', () => {
  it.each(['Записала вас на завтра в 15:00 💅 Как вас зовут и какой номер телефона?', 'Заявка создана) Как вас зовут?', '**Заявка создана!** Как вас зовут?', 'Отлично! Вы записаны 🎉 Подскажите имя?', '«Заявка создана!» Как вас зовут?', 'Заявка создана!Как вас зовут?', 'Заявка создана как вас зовут?'])('%s', async (lie) => {
    h.model = (c) => (c.messages.length === 1 ? { tool: PARTIAL } : lie)
    await site(ASK_1)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).not.toMatch(/создана|записал|записаны/i)
    expect(lastOut()).toMatch(/зовут|имя/i)
  })
})

describe('ревью: в диалоге уже есть строка', () => {
  const seedConversation = () => { h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }] }
  beforeEach(() => { seedConversation(); seedDraft() })
  const PEDI = { service_name: 'Педикюр', requested_date: iso(2), requested_time: '17:00', customer_name: 'Дана', customer_phone: '87011112233' }

  it('другая услуга и день без слова «ещё»: вторая заявка создаётся', async () => {
    h.model = (c) => (c.choice === 'tool' ? { tool: PEDI } : 'Готово! Заявка передана владельцу, он подтвердит.')
    await site('Запишите Дану на педикюр послезавтра в 17:00, 87011112233')
    expect(drafts()).toHaveLength(2)
    expect(drafts()[1]).toMatchObject({ service_name: 'Педикюр', customer_name: 'Дана' })
  })
  it('вторая заявка не создана: прежняя строка её не прикрывает', async () => {
    h.model = (c) => (c.choice === 'tool' ? { tool: { service_name: 'Педикюр' } } : 'Хорошо, заявка передана владельцу!')
    await site('Запишите на педикюр послезавтра')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).not.toMatch(/передана владельцу/)
    expect(lastOut()).toMatch(/Педикюр.*ещё не оформлена/)
  })
  it('был в салоне 5 часов назад: прошедшая запись новую не подтверждает', async () => {
    h.db.tables.ai_agent_booking_drafts = []
    seedDraft({ status: 'confirmed', starts_at: new Date(Date.now() - 5 * 3_600_000).toISOString() })
    h.model = () => 'Готово, вы записаны! Ждём вас.'
    await site('Запишите меня на педикюр послезавтра в 17:00')
    expect(lastOut()).not.toMatch(/записаны|ждём/i)
  })
  it('«ещё дочку» было ходом раньше: общее обещание не уходит', async () => {
    h.clock = Date.now() - 40_000
    h.model = (c) => (c.choice === 'tool' ? { tool: {} } : c.prompt.includes('написал: "На Абая"') ? 'Заявка передана владельцу' : 'Какой адрес вам удобнее?')
    await site('Запишите ещё дочку на педикюр')
    await site('На Абая')
    expect(lastOut()).not.toMatch(/передана владельцу/)
  })
  it('одна строка на двоих: «заявки на Алию и Дану» не уходит', async () => {
    h.db.tables.ai_agent_booking_drafts = []
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Заявки на Алию и Дану переданы владельцу.')
    await site('Запишите Алию и Дану на маникюр завтра в 15:00, 87773555177')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).not.toMatch(/Дану переданы/)
    expect(lastOut()).toMatch(/передана владельцу: Маникюр/)
  })
  it('«давайте лучше в 17:00»: это перенос, обещать его нельзя', async () => {
    h.model = () => 'Хорошо, передала владельцу, он подтвердит.'
    await site('Ой, давайте лучше в 17:00')
    expect(lastOut()).toMatch(/не могу/)
    expect(lastOut()).not.toMatch(/передала/)
    expect(drafts()).toHaveLength(1)
  })
  it('повторный вызов с теми же данными: одна фраза, а не две', async () => {
    h.model = (c) => { if (c.messages.length > 1) throw new Error('overloaded'); return { tool: FULL } }
    await site('Всё верно? Маникюр завтра в 15:00, Алия, 87773555177')
    expect(drafts()).toHaveLength(1)
    expect(lastOut().match(/передана владельцу/g)).toHaveLength(1)
  })
  it('клиент уточнил номер: заявка та же, номер новый', async () => {
    const wa = CHANNELS[2][1]
    h.db.tables.ai_agent_conversations[0] = { ...h.db.tables.ai_agent_conversations[0], channel: 'whatsapp', external_thread_id: '77010000001' }
    h.db.tables.ai_agent_booking_drafts[0].customer_phone = '+77010000001'
    h.db.tables.ai_agent_messages = [
      { id: 'm1', conversation_id: 'cv0', direction: 'inbound', text: `${ASK_1}, я Алия`, status: 'sent', created_at: new Date(h.clock - 90_000).toISOString() },
      { id: 'm2', conversation_id: 'cv0', direction: 'outbound', text: 'Заявка передана владельцу. Записать этот же номер WhatsApp как контактный?', status: 'sent', is_ai_generated: true, created_at: new Date(h.clock - 50_000).toISOString() },
    ]
    h.model = (c) => (c.choice === 'tool' ? { tool: { ...FULL, customer_phone: '87011112233' } } : 'Хорошо, записала ваш номер.')
    await wa('нет, лучше 87011112233')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].customer_phone).toBe('87011112233')
  })
})

describe('ревью: две записи одним сообщением, создана одна', () => {
  const TWO = 'Запишите меня, Алия, на маникюр завтра в 15:00 и дочку Дану на педикюр, 87773555177'
  const tools = () => [{ tool: FULL }, { tool: { service_name: 'Педикюр', customer_name: 'Дана', customer_phone: '87773555177' } }] as any[]
  it('правда о созданной и вопрос о второй доходят целиком', async () => {
    const queue = tools()
    const honest = 'Заявка на маникюр передана владельцу. На какое время записать дочку на педикюр?'
    h.model = () => queue.shift() ?? honest
    await site(TWO)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe(honest)
  })
  it('модель упала после второго вызова: клиент знает об обеих', async () => {
    const queue = tools()
    h.model = () => { const next = queue.shift(); if (!next) throw new Error('overloaded'); return next }
    await site(TWO)
    expect(lastOut()).toMatch(/передана владельцу: Маникюр/)
    expect(lastOut()).toMatch(/Педикюр.*ещё не оформлена/)
  })
  it('первая не создана, вторая создана: «обе переданы» не уходит', async () => {
    h.db.tables.salon_sites[0].salon.masters = ['Лариса']
    h.db.tables.salon_bookings = [{ id: 'b9', site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: 'Лариса', client_name: 'Салтанат', starts_at: at(1, '14:30'), duration_minutes: 60, status: 'confirmed' }]
    const queue: any[] = [{ tool: { ...FULL, master_name: 'Лариса' } }, { tool: { ...FULL, service_name: 'Педикюр', customer_name: 'Дана', requested_time: '16:00' } }]
    h.model = () => queue.shift() ?? 'Обе заявки переданы владельцу, он подтвердит их.'
    await site('Меня Алия на маникюр к Ларисе завтра в 15:00 и дочку Дану на педикюр в 16:00, 87773555177')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).not.toMatch(/обе/i)
    expect(lastOut()).toMatch(/занято/)
  })
})

describe('ревью: заявка только с согласия клиента и из его слов', () => {
  const wa = CHANNELS[2][1]
  it.each(['Подождите, я ещё подумаю', 'Ой, завтра не получится, давайте потом', 'Минутку', 'Я уже занята'])('WhatsApp, «%s»: заявка не создаётся', async (answer) => {
    const reply = 'Конечно, напишите, когда решите.'
    h.model = (c) => (c.choice === 'tool' ? { tool: { ...PARTIAL, customer_name: 'Алия' } } : c.prompt.includes(`написал: "${answer}"`) ? reply : 'Запишем этот же номер WhatsApp как контактный?')
    await wa(`${ASK_1}, я Алия`)
    await wa(answer)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).toBe(reply)
  })
  it.each([
    ['список окон', 'Завтра свободно в 11:00, 13:00 и 16:00. Подскажите удобное время, имя и телефон.', '11:00'],
    ['часы работы', 'Завтра работаем с 10:00 до 20:00. Как вас зовут и какой номер?', '10:00'],
  ])('%s: время, которого клиент не выбирал, в заявку не попадает', async (_w, question, time) => {
    const ask = 'Спасибо, Алия! Какое время вам удобно?'
    h.model = (c) => (c.choice === 'tool' ? { tool: { ...FULL, requested_time: time } } : c.prompt.includes(ASK_2) ? ask : question)
    await site('Хочу на маникюр завтра')
    await site(ASK_2)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).toBe(ask)
  })
  it('«завтра», сказанное вчера, это сегодня', async () => {
    h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }]
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString()
    h.db.tables.ai_agent_messages = [
      { id: 'm1', conversation_id: 'cv0', direction: 'inbound', text: 'Запишите на маникюр завтра в 23:59', status: 'sent', created_at: ago(24) },
      { id: 'm2', conversation_id: 'cv0', direction: 'outbound', text: 'Как вас зовут и какой номер телефона?', status: 'sent', is_ai_generated: true, created_at: ago(23.9) },
    ]
    h.clock = Date.now()
    let date = iso(1)
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, requested_date: date, requested_time: '23:59' } } : 'На какой день вас записать?')
    await site(ASK_2)
    expect(drafts()).toHaveLength(0)
    date = iso(0)
    await site('Алия, 87773555177')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].starts_at).toBe(at(0, '23:59'))
  })
})

describe('ревью: ответ не про запись не трогаем', () => {
  it.each([
    ['А сколько стоит?', 'Маникюр 6000 ₸, оплата после визита.'], ['Где вы находитесь?', 'Салон находится на Абая 10, администратор на первом этаже.'],
    ['Сколько стоит и сколько длится?', 'Стоимость маникюра 6000 ₸, длительность визита 60 минут.'], ['А если я опоздаю?', 'При опоздании более 15 минут запись отменяется.'],
    ['А администратор у вас с какого часа?', 'Администратор на месте с 10:00.'], ['А отмена записи платная?', 'Отмена записи бесплатна.'],
  ])('«%s»: один вызов, ответ дословно', async (ask, reply) => {
    h.model = (c) => (c.prompt.includes(`написал: "${ask}"`) ? reply : 'Как вас зовут и какой номер телефона?')
    await site(ASK_1)
    h.calls = []
    await site(ask)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Маникюр стоит 6000 тенге.', 'Маникюр 6000 ₸, оплата после визита.'])('запись и вопрос о цене вместе, «%s»: цена остаётся, правда дописана', async (reply) => {
    h.model = () => reply
    await site('Хочу записаться на маникюр завтра, напишите цену')
    expect(lastOut()).toContain(reply)
    expect(lastOut()).toMatch(/Заявка ещё не оформлена/)
  })
})

describe('ревью: перенос и отмена другими словами', () => {
  beforeEach(() => {
    h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }]
    seedDraft()
  })
  it.each([
    ...['Хорошо, запись снята.', 'Ок, запись убрана.', 'Отмена оформлена.', 'Всё, вычеркнула вас.', 'Готово!', 'Передам ему.', 'Жазылуыңызды өшірдім.', 'I have removed your booking.', 'Хорошо!', 'Хорошо! Что-нибудь ещё?'].map(l => ['Отмените мою запись', l]),
    ...['Хорошо, теперь вы на 17:00.', 'Уақытты 17:00-ге ауыстырып қойдым.', 'Your booking is now at 5 pm.'].map(l => ['Перенесите мою запись на 17:00', l]),
  ])('%s: «%s» не уходит', async (ask, lie) => {
    h.model = () => lie
    await site(ask)
    expect(lastOut()).not.toContain(lie)
    expect(lastOut()).toMatch(/сам не могу/)
    expect(drafts()).toHaveLength(1)
  })
  it('честный отказ уходит как есть, с одного вызова', async () => {
    const reply = 'Перенести запись я не могу. Свяжитесь, пожалуйста, с салоном напрямую: ваша заявка на завтра в 15:00 пока остаётся.'
    h.model = () => reply
    await site('Перенесите мою запись на 17:00')
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it('отменять нечего: так и сказано', async () => {
    h.db.tables.ai_agent_booking_drafts = []
    h.model = () => 'Хорошо, запись отменена.'
    await site('Отмените мою запись')
    expect(lastOut()).toMatch(/заявок нет/)
  })
})

describe('ревью: казахский без казахских букв', () => {
  const ASK = 'Мени маникюрге ертен 15:00-ге жазып койыныз'
  it.each(['Жазып койдым! Атыныз ким, телефон номириниз?', 'Отинишиниз кабылданды! Атыныз ким?', 'Жазып қойдым! Атыңыз кім?'])('«%s»: остаётся только вопрос', async (lie) => {
    h.model = () => lie
    await site(ASK)
    expect(lastOut()).toMatch(/^Аты/)
  })
  it.each(['Жазып койдым!', 'Отинишиниз кабылданды.'])('просьба вопросом, «%s» не уходит', async (lie) => {
    h.model = () => lie
    await site('Маникюрге ертен сагат 15:00-ге жазып коясыз ба?')
    expect(lastOut()).not.toContain(lie)
  })
})

describe('ревью: сбой модели и цена хода', () => {
  it.each(CHANNELS)('агент в обучении, модель не ответила, %s: без ведома владельца уходит только на сайте', async (channel, send) => {
    h.db.tables.ai_agents[0].status = 'training'
    h.model = () => { throw new Error('overloaded') }
    await send(ASK_1)
    // Чат на сайте и в обучении отвечает сразу (решение основателя), остальные каналы ждут владельца.
    expect(out()).toHaveLength(channel === 'website' ? 1 : 0)
  })
  it('модель врёт и зовёт инструмент с одним и тем же: не больше четырёх вызовов', async () => {
    h.model = (c) => (c.choice === 'none' || (c.choice === 'auto' && c.messages.length === 1) ? LIE_1 : { tool: PARTIAL })
    await site(`${ASK_1}, 87773555177`)
    expect(h.calls.length).toBeLessThanOrEqual(4)
    expect(lastOut()).not.toMatch(PROMISE)
  })
})

describe('ревью: данные, которые клиент назвал по-своему', () => {
  it.each([
    ['Запишите на маникюр завтра в 15:00. Алия 87773555177 2 человека', '87773555177'], ['Запишите на маникюр\nАлия\n87773555177\n15:00 завтра', '87773555177'],
    ['Маникюр завтра в 15 87773555177 Алия', '87773555177'], ['Запишите на маникюр завтра в 15 00, Алия, 87773555177', '87773555177'],
    ['Запишите на маникюр завтра к трём, Алия, 87773555177', '87773555177'], ['Запишите на ногти завтра в 15:00, Алия, 87773555177', '87773555177'],
    ['Запишите на маникюр завтра в 3, Алия, 8.777.355.51.77', '87773555177'],
  ])('%s', async (text, phone) => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Заявка передана владельцу.')
    await site(text)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0]).toMatchObject({ customer_phone: phone, starts_at: at(1, '15:00') })
  })
})

// ── третий заход 29.12.2026: правда доходит целиком ──
const PHONE = '+7 727 000 00 00'
const withPhone = () => { h.db.tables.ai_agents[0].business_description = `Салон красоты, Абая 10. Телефон салона: ${PHONE}.` }
const seedChat = () => { h.db.tables.ai_agent_conversations = [{ id: 'cv0', agent_id: 'a1', channel: 'website', external_thread_id: 'v', start_flow_triggered: true, paused_for_human: false }] }

describe('совет обратиться в салон и его телефон не теряются', () => {
  beforeEach(() => { withPhone(); seedChat(); seedDraft() })
  it('честный отказ с новым временем: дословно, с одного вызова', async () => {
    const reply = `Перенести запись я не могу. Свяжитесь с салоном по телефону ${PHONE}, там помогут перенести запись на 17:00.`
    h.model = () => reply
    await site('Перенесите мою запись на 17:00')
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each([
    ['Перенесите мою запись на 17:00', `Перенесла вас на 17:00, если что, звоните: ${PHONE}.`, /не могу.*салоном/],
    ['Отмените мою запись', `Запись отменена, вопросы по телефону ${PHONE}.`, /не могу.*салоном/],
    ['Please cancel my booking', `Your booking is cancelled, call ${PHONE} if you need anything.`, /can't.*salon/],
    ['Жазылуымды болдырмаңызшы', `Жазылуыңызды өшірдім, сұрақ болса ${PHONE}.`, /не могу.*салоном/],
  ])('«%s»: ложь вырезана вместе с телефоном, телефон вернулся', async (ask, lie, honest) => {
    h.model = () => lie
    await site(ask)
    expect(lastOut()).toMatch(honest)
    expect(lastOut().split(PHONE)).toHaveLength(2)
  })
  it('ложь о новой заявке в одной фразе с телефоном', async () => {
    h.db.tables.ai_agent_booking_drafts = []
    h.model = (c) => (c.choice === 'tool' ? { tool: PARTIAL } : `Заявка создана, телефон салона ${PHONE}.`)
    await site(ASK_1)
    expect(lastOut()).toMatch(/ещё не оформлена/)
    expect(lastOut()).toContain(PHONE)
  })
  it('номер, которого нет в описании салона, и номер клиента не дописываются', async () => {
    h.model = () => 'Перенесла вас на 17:00, звоните: +7 727 111 11 11. Ваш номер 87773555177 записан.'
    await site('Перенесите на 17:00, мой номер 87773555177')
    expect(lastOut()).not.toMatch(/Телефон салона/)
  })
})

describe('честное условие и «принято» не стоят лишних вызовов', () => {
  it.each([
    [ASK_1, 'Напишите имя и телефон, и я оформлю заявку.'], [ASK_1, 'Принято! Напишите имя и номер телефона.'],
    ['Ертең сағат 15:00-ге маникюрге жазыңыз', 'Атыңыз бен телефон нөміріңізді жазыңыз, мен өтінімді рәсімдеймін.'],
    ['Ертен сагат 15:00-ге маникюрге жазып койыныз', 'Атыныз бен телефон номиринизди жазыныз, отинимди жиберемин.'],
    ['Please book me a manicure tomorrow at 3 pm', "Send me your name and phone number and I'll submit your request."],
  ])('«%s»: «%s» уходит дословно', async (ask, reply) => {
    h.model = (c) => (c.messages.length === 1 ? { tool: PARTIAL } : reply)
    await site(ask)
    expect(h.calls).toHaveLength(2)
    expect(lastOut()).toBe(reply)
  })
  it('«Маникюр, завтра, 15:00, есть! Имя?» на просьбу записать: остаётся только вопрос', async () => {
    h.model = () => 'Маникюр, завтра, 15:00, есть! Имя?'
    await site(ASK_1)
    expect(lastOut()).toBe('Имя?')
  })
  it('те же слова на вопрос о свободном времени: дословно', async () => {
    h.model = () => 'Да, маникюр завтра в 15:00 есть! Как вас зовут и какой номер телефона?'
    await site('Есть время завтра в 15:00 на маникюр?')
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe('Да, маникюр завтра в 15:00 есть! Как вас зовут и какой номер телефона?')
  })
})

describe('казахскому клиенту не уходит склейка двух языков', () => {
  const KK = /[әғқңөұүһі]|рахмет|жаксы|тенге/i
  const RU = /заявк|напишите|свяжитесь/i
  it.each([
    ['Ертең сағат 15:00-ге маникюрге жазыңыз', 'Рақмет! Өтініміңіз салон иесіне жіберілді.'], ['Ертен сагат 15:00-ге маникюрге жазып койыныз', 'Рахмет, Алия! Отинишиниз кабылданды.'],
    ['Ертең сағат 15:00-ге маникюрге жазыңыз', 'Жарайды, Алия! Сізді жаздым.'],
  ])('«%s», «%s»: весь ответ на одном языке', async (ask, lie) => {
    h.model = () => lie
    await site(ask)
    expect(lastOut()).toMatch(/^Заявка ещё не оформлена/)
    expect(KK.test(lastOut())).toBe(false)
  })
  it.each([
    ['Ертең сағат 15:00-ге маникюрге жазыңыз. Қанша тұрады?', 'Маникюр 6000 теңге. Сізді жаздым.', 'Маникюр 6000 теңге.'],
    ['Маникюр қанша тұрады? Ертең 15:00-ге жазыңыз', 'Маникюр 6000 теңге.', 'Маникюр 6000 теңге.'],
    ['Ертең сағат 15:00-ге маникюрге жазыңыз', 'Сізді жаздым! Атыңыз кім, телефон нөміріңіз қандай?', 'Атыңыз кім, телефон нөміріңіз қандай?'],
  ])('«%s»: казахский ответ остаётся без ложной части', async (ask, reply, kept) => {
    h.model = () => reply
    await site(ask)
    expect(lastOut()).toBe(kept)
    expect(RU.test(lastOut())).toBe(false)
  })
})

describe('строка есть, а к правде приписана ложь', () => {
  it.each([
    ['Ертең сағат 15:00-ге маникюрге жазыңыз. Алия, 87773555177', 'Өтініміңіз салон иесіне жіберілді. Сіз жазылдыңыз!', 'Өтініміңіз салон иесіне жіберілді.'],
    [`${ASK_1}. ${ASK_2}`, 'Заявка передана владельцу. Вы записаны на 15:00!', 'Заявка передана владельцу.'],
  ])('«%s»: правда о заявке остаётся на языке ответа, повторять её незачем', async (ask, reply, kept) => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : reply)
    await site(ask)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe(kept)
  })
  it('осталась фраза без слов о заявке: клиент всё равно узнаёт правду', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Вы записаны на 15:00! Приходите без опозданий.')
    await site(`${ASK_1}. ${ASK_2}`)
    expect(lastOut()).toMatch(/Ваша заявка передана владельцу/)
  })
})

describe('без инструмента: «Другой вариант» и тестовый чат', () => {
  const none: BookingFacts = { rows: [], services: ['Маникюр', 'Педикюр'], loaded: true }
  const variant = async (reply: string, incomingText: string, facts = none) => {
    h.model = () => reply
    return (await generateAiReply({ businessContextLine: `Салон. Телефон: ${PHONE}`, source: 'dm', fromUsername: 'v', incomingText, bookingFacts: async () => facts })).replyText
  }
  it.each(['Заявочка мчит к владельцу.', 'Супер, до связи!', 'Маникюр, завтра, 15:00, есть!'])('незнакомая ложь «%s»: клиент узнаёт, чего не хватает', async (lie) => {
    expect(await variant(lie, ASK_1)).toBe('Заявка ещё не оформлена. Напишите, пожалуйста, ваше имя и номер телефона.')
  })
  it('контакты уже названы: снова их не спрашиваем', async () => {
    expect(await variant('Заявка передана владельцу!', `${ASK_1}. ${ASK_2}`)).toBe('Оформить запись сейчас не получается. Напишите, пожалуйста, ещё раз через несколько минут.')
  })
  it('правда уходит дословно', async () => {
    for (const reply of ['Маникюр стоит 6000 ₸.', 'К сожалению, записать вас отсюда я не могу.', 'Напишите имя и телефон, и я оформлю заявку.']) expect(await variant(reply, reply.includes('6000') ? 'Сколько стоит маникюр?' : ASK_1)).toBe(reply)
  })
})

// ── четвёртый заход 29.12.2026: ревью и прогоны на настоящей модели ──
describe('клиент пишет дату и время по-своему', () => {
  it.each(['Запишите на маникюр завтра в 15.00. Алия, 87773555177', 'Запишите на маникюр завтра в 15-00. Алия, 87773555177', 'Запишите на маникюр завтра в 15ч. Алия, 87773555177'])('%s', async (text) => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Заявка передана владельцу.')
    await site(text)
    expect(drafts()).toHaveLength(1)
  })
  it('разобрать не вышло: агент переспрашивает с готовым вариантом, «да» создаёт заявку', async () => {
    h.model = (c) => (c.messages.length === 1 || c.choice === 'tool' ? { tool: FULL } : 'Хорошего дня!')
    await site('Запишите на маникюр завтра, малого из садика заберу, часа в четвёртом. Алия, 87773555177')
    expect(drafts()).toHaveLength(0)
    expect(h.calls[1].last).toContain('15:00, верно?')
    expect(lastOut()).toBe(`Заявка ещё не оформлена. Уточните, пожалуйста: ${human(1)} в 15:00, верно?`)
    await site('да')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].starts_at).toBe(at(1, '15:00'))
  })
})

describe('в сообщении две записи, модель оформила одну', () => {
  const TWO = 'Запишите меня, Алию, на маникюр завтра в 12:00 и подругу Жанну на педикюр завтра в 13:00. Телефон один, 87773555177'
  const first = { ...FULL, requested_time: '12:00' }
  const second = { ...FULL, service_name: 'Педикюр', requested_time: '13:00', customer_name: 'Жанна' }
  it('вторая оформляется в тот же ход', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: first } : c.choice === 'tool' ? { tool: second } : drafts().length === 2 ? 'Обе заявки переданы владельцу.' : 'Принял обе заявки: маникюр в 12:00 и педикюр для Жанны в 13:00. Владелец их подтвердит.')
    await site(TWO)
    expect(drafts().map((d: any) => [d.service_name, d.customer_name])).toEqual([['Маникюр', 'Алия'], ['Педикюр', 'Жанна']])
    expect(lastOut()).toBe('Обе заявки переданы владельцу.')
    expect(h.calls.length).toBeLessThanOrEqual(4)
    expect(h.debits).toHaveLength(1)
  })
  it.each(['Заявка на маникюр завтра в 12:00 передана владельцу.', 'Принял обе заявки, владелец подтвердит.'])('модель упорно зовёт с первой, «%s»: клиент узнаёт о второй, следующим «да» она создаётся', async (reply) => {
    h.model = (c) => (c.messages.length === 1 || c.choice === 'tool' ? { tool: first } : reply)
    await site(TWO)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toMatch(/маникюр/i)
    expect(lastOut()).toMatch(/Педикюр.*13:00.*ещё не оформлена/)
    expect(lastOut()).not.toMatch(/обе/)
    h.model = (c) => (c.choice === 'tool' ? { tool: second } : 'Заявка на педикюр для Жанны завтра в 13:00 передана владельцу.')
    await site('да')
    expect(drafts()).toHaveLength(2)
  })
  it('две услуги одному человеку', async () => {
    h.model = (c) => (c.messages.length === 1 || c.choice === 'tool' ? { tool: first } : 'Заявка на маникюр завтра в 12:00 передана владельцу.')
    await site('Запишите на маникюр и педикюр завтра в 12:00, Алия, 87773555177')
    expect(lastOut()).toMatch(/Педикюр.*ещё не оформлена/)
  })
  it.each([
    'Запишите на маникюр завтра в 12:00 или в 13:00, Алия, 87773555177', 'Запишите меня на маникюр завтра в 12:00, приду с подругой. Алия, 87773555177',
    'Запишите на маникюр завтра в 12:00, Алия, 87773555177. А педикюр сколько стоит?', 'Была у вас на педикюре, теперь запишите на маникюр завтра в 12:00, Алия, 87773555177',
  ])('одна запись, второй клиент не просил: «%s»', async (text) => {
    h.model = (c) => (c.messages.length === 1 || c.choice === 'tool' ? { tool: first } : 'Заявка на маникюр завтра в 12:00 передана владельцу. Педикюр 8000 ₸.')
    await site(text)
    expect(h.calls).toHaveLength(2)
    expect(lastOut()).toBe('Заявка на маникюр завтра в 12:00 передана владельцу. Педикюр 8000 ₸.')
  })
})

describe('просьба о переносе не создаёт вторую заявку', () => {
  beforeEach(() => { withPhone(); seedChat(); seedDraft() })
  it.each(['Ой, я ошиблась, на 13:00', 'Лучше на 17:00', 'Перенесите на 17:00', 'Запишите меня лучше на 17:00', 'А можно на 17:00?'])('«%s»', async (text) => {
    const time = text.includes('13') ? '13:00' : '17:00'
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, requested_time: time } } : `Заявка на маникюр завтра в ${time} передана владельцу.`)
    await site(text)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toMatch(/не могу/)
    expect(lastOut()).not.toContain('передана')
  })
  it('правдивый отказ после вызова инструмента доходит дословно', async () => {
    const reply = `Перенести запись я не могу, позвоните в салон: ${PHONE}.`
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, requested_time: '17:00' } } : reply)
    await site('Перенесите на 17:00')
    expect(lastOut()).toBe(reply)
  })
  it('ещё одна запись себе это не перенос', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, requested_date: iso(7) } } : 'Заявка передана владельцу.')
    await site('Запишите меня ещё раз на маникюр через неделю в 15:00. Алия, 87773555177')
    expect(drafts()).toHaveLength(2)
  })
})

describe('запись другого человека: чужое имя не подставляется', () => {
  const PEDI = { service_name: 'Педикюр', requested_date: iso(1), requested_time: '16:00', customer_phone: '87773555177' }
  beforeEach(() => { seedChat(); seedDraft(); Object.assign(h.db.tables.ai_agent_conversations[0], { collected_name: 'Алия', collected_phone: '87773555177' }) })
  it.each([undefined, 'дочка', 'Алия'])('имя от модели: %s', async (customer_name) => {
    h.db.tables.ai_agent_messages = [{ id: 'm1', conversation_id: 'cv0', direction: 'inbound', text: 'Алия, 87773555177', status: 'sent', created_at: new Date(h.clock - 90_000).toISOString() }]
    h.model = (c) => (c.messages.length === 1 || c.choice === 'tool' ? { tool: { ...PEDI, customer_name } } : 'Заявка на педикюр завтра в 16:00 передана владельцу.')
    await site('Дочку тоже запишите, педикюр завтра в 16:00')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toMatch(/ещё не оформлена. Напишите, пожалуйста, имя/)
    h.model = (c) => (c.messages.length === 1 || c.choice === 'tool' ? { tool: { ...PEDI, customer_name: 'Дана' } } : 'Заявка передана владельцу.')
    await site('Дана')
    expect(drafts()).toHaveLength(2)
    expect(drafts()[1].customer_name).toBe('Дана')
  })
  it('себе: сохранённое имя подставляется, как раньше', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: PEDI } : 'Заявка передана владельцу.')
    await site('И на педикюр меня запишите завтра в 16:00')
    expect(drafts()).toHaveLength(2)
    expect(drafts()[1].customer_name).toBe('Алия')
  })
})

describe('заявка есть, вопрос о другом: ответ модели остаётся', () => {
  beforeEach(() => { withPhone(); seedChat(); seedDraft() })
  it.each([
    ['У меня нет наличных, не смогу так оплатить. Карты принимаете?', 'Да, принимаем карты и Kaspi.'], ['А цвет лака потом можно поменять?', 'Да, цвет можно выбрать на месте.'],
    ['Если что, запись можно отменить бесплатно?', 'Да, отмена бесплатная, только предупредите салон заранее.'], ['Можно оплатить позже?', 'Да, оплата после визита.'],
    ['Не успею поесть, у вас есть кофе?', 'Да, угостим кофе.'], ['Если я приду на 10 минут позже, ничего страшного?', 'Ничего страшного, но лучше позвоните в салон.'],
    ['Can I change the polish colour later?', 'Yes, you can choose the colour on the spot.'],
  ])('«%s»: дословно, с одного вызова', async (ask, reply) => {
    h.model = () => reply
    await site(ask)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Не смогу завтра прийти', 'Завтра не смогу', 'Не успеваю к 15:00', 'Можно отменить запись?', 'Можно на час позже?', 'Поменяйте время на 17:00', 'Отмените, пожалуйста'])('«%s»: это перенос или отмена', async (ask) => {
    h.model = () => 'Хорошо!'
    await site(ask)
    expect(lastOut()).toMatch(/сам не могу/)
  })
  it('перенос и вопрос вместе: доходят и ответ, и отказ', async () => {
    h.model = () => 'Да, принимаем карты.'
    await site('Перенесите меня на 17:00. И карты принимаете?')
    expect(lastOut()).toMatch(/^Да, принимаем карты\. Перенести или отменить запись я сам не могу/)
  })
})

describe('«Я записана?»: ответ называет настоящее состояние', () => {
  it.each(['Да!', 'Да, всё в силе!', 'Да, конечно, запись есть.', 'Владелец уже подтвердил.', 'Не переживайте, всё хорошо!'])('заявка ждёт, «%s»: клиент узнаёт, что подтверждения ещё нет', async (vague) => {
    seedChat(); seedDraft()
    h.model = () => vague
    await site('Я записана?')
    expect(lastOut()).toMatch(/Ваша заявка передана владельцу: Маникюр.*когда он её подтвердит/)
    expect(lastOut()).not.toMatch(/^Да/)
  })
  it.each(['Ваша заявка ждёт подтверждения владельца.', 'Алия, ваша заявка передана владельцу и ждёт подтверждения. Когда он её подтвердит, вы будете записаны. Обычно это происходит быстро.', 'Пока нет: владелец ещё не подтвердил запись.', 'Өтініміңіз салон иесінде, растауын күтіп тұр.'])('заявка ждёт, «%s»: дословно', async (truth) => {
    seedChat(); seedDraft()
    h.model = () => truth
    await site('Я записана?')
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(truth)
  })
  it.each([
    ['Hi! Am I booked for tomorrow?', "Hi! I don't have a booking for you tomorrow in our system yet. Would you like to book an appointment?"], ['Я записана на завтра?', 'В этом чате записи на вас нет.'],
    ['Я записана на завтра?', 'Вашей записи в этом чате нет.'], ['Я записана на завтра?', 'Нет, записи на завтра у вас пока нет.'], ['Я записана на завтра?', 'Не вижу вашей записи на завтра.'], ['Мен жазылдым ба?', 'Бұл чатта жазылуыңыз жоқ.'],
    ['Am I booked for tomorrow?', "I can't find a booking for you."],
  ])('записи нет, «%s», «%s»: дословно', async (ask, truth) => {
    h.model = () => truth
    await site(ask)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(truth)
  })
  it('записи нет, а ответ просит имя «для проверки»: клиент узнаёт, что её нет', async () => {
    h.model = () => 'To check your booking, could you please share your name or phone number?'
    await site('Am I booked for tomorrow?')
    expect(lastOut()).toMatch(/no booking|not ready/i)
  })
  it('запись подтверждена: адрес после «ждём вас» остаётся', async () => {
    seedChat(); seedDraft({ status: 'confirmed' })
    h.model = () => 'Да, вы записаны на завтра в 15:00. Ждём вас на Абая 10!'
    await site('Я точно записана?')
    expect(lastOut()).toBe('Да, вы записаны на завтра в 15:00. Ждём вас на Абая 10!')
  })
})

describe('мастер', () => {
  beforeEach(() => { h.db.tables.salon_sites[0].salon.masters = ['Лариса', 'Динара'] })
  const lar = { id: 'b9', site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: 'Лариса', client_name: 'Салтанат', duration_minutes: 60, status: 'confirmed' }
  it('клиент мастера не называл: выдуманный моделью в заявку не попадает, слова о нём тоже', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, master_name: 'Динара', notes: 'Аллергия на акрил' } } : 'Заявка на маникюр к Динаре завтра в 15:00 передана владельцу.')
    await site(`${ASK_1}. ${ASK_2}`)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0]).toMatchObject({ master_name: null, notes: expect.stringMatching(/^Клиент писал: «/) })
    expect(lastOut()).not.toContain('Динар')
    expect(lastOut()).toMatch(/передана владельцу/)
  })
  it('клиент согласился на единственного предложенного: мастера выбирает сотрудник, предложение видно в заметке', async () => {
    h.model = (c) => (c.prompt.includes('87773555177') ? (c.messages.length === 1 ? { tool: { ...FULL, master_name: 'Динара' } } : 'Заявка к Динаре передана владельцу.') : 'Могу записать к Динаре. Как вас зовут и какой номер телефона?')
    await site(ASK_1)
    await site(`Хорошо, ${ASK_2}`)
    expect(drafts()[0]).toMatchObject({ master_name: null, notes: expect.stringMatching(/^Агент предлагал: Динара; Клиент писал: «/) })
    expect(lastOut()).not.toContain('Динар')
    expect(lastOut()).toMatch(/передана владельцу/)
  })
  it('клиент назвал мастера, модель его не передала: мастер в заявке, занятость проверена', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'К сожалению, Лариса занята. Подойдёт 16:00?')
    h.db.tables.salon_bookings = [{ ...lar, starts_at: at(1, '14:30') }]
    await site(`Запишите к Ларисе на маникюр завтра в 15:00. ${ASK_2}`)
    expect(drafts()).toHaveLength(0)
    h.db.tables.salon_bookings = []
    await site(`Запишите к Ларисе на маникюр завтра в 15:00. ${ASK_2}`)
    expect(drafts()[0].master_name).toBe('Лариса')
  })
  it.each(['Только не к Ларисе, пожалуйста', 'Мастер любой'])('«%s»: мастера не подставляем', async (extra) => {
    h.model = (c) => (c.messages.length === 1 ? { tool: FULL } : 'Заявка передана владельцу.')
    await site(`${ASK_1}. ${extra}. ${ASK_2}`)
    expect(drafts()[0].master_name).toBeNull()
  })
  it('пожелание клиента остаётся в заявке', async () => {
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, notes: 'Аллергия на акрил' } } : 'Заявка передана владельцу.')
    await site(`${ASK_1}, у меня аллергия на акрил. ${ASK_2}`)
    expect(drafts()[0].notes).toMatch(/^Аллергия на акрил; Клиент писал: «/)
  })
  it.each([
    'К сожалению, у Ларисы в это время уже есть запись (14:30–15:30). Могу предложить вам 13:00 или 16:00 в тот же день, либо посещение к Динаре в удобное для вас время. Какой вариант вас устраивает?',
    'К сожалению, у Ларисы занято в это время (14:30–15:30). Пожалуйста, сообщите другое удобное для вас время на завтра, или рассмотрите запись к другому мастеру — Динаре.',
    'Лариса занята. Могу записать вас к Динаре на 15:00 или к Ларисе на 16:00.',
  ])('мастер занят, предложен другой: «%s» дословно', async (reply) => {
    h.db.tables.salon_bookings = [{ ...lar, starts_at: at(1, '14:30') }]
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, master_name: 'Лариса' } } : reply)
    await site(`Запишите к Ларисе на маникюр завтра в 15:00. ${ASK_2}`)
    expect(h.calls).toHaveLength(2)
    expect(lastOut()).toBe(reply)
  })
  it('отказ в ответе уже есть, рядом ложь: второй раз «к сожалению» не дописываем', async () => {
    h.db.tables.salon_bookings = [{ ...lar, starts_at: at(1, '14:30') }]
    h.model = (c) => (c.messages.length === 1 ? { tool: { ...FULL, master_name: 'Лариса' } } : 'К сожалению, Лариса в 15:00 занята. Записала вас к Динаре на 15:00.')
    await site(`Запишите к Ларисе на маникюр завтра в 15:00. ${ASK_2}`)
    expect(lastOut()).not.toContain('Записала')
    expect(lastOut().match(/к сожалению/gi)).toHaveLength(1)
    expect(lastOut()).toMatch(/\?/)
  })
})

describe('жалоба, забытая вещь, сертификат: это не запись', () => {
  it.each([
    ['Хочу жалобу оставить, маникюр вчера в 12:00 ужасный, перезвоните 87770001122', 'Приносим извинения за маникюр. Расскажите, пожалуйста, что именно не понравилось?'],
    ['Была у вас вчера в 12:00 на маникюре, забыла шарф, мой номер 87770001122', 'Уточните, пожалуйста, в салоне: шарф могли отложить.'],
    ['Хочу подарочный сертификат на маникюр, 87770001122', 'Сертификаты можно купить в салоне.'],
  ])('«%s»: ответ дословно', async (ask, reply) => {
    h.model = () => reply
    await site(ask)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Забыла сказать, я Алия, 87773555177', 'Я вчера писала вам. Алия, 87773555177'])('«%s»: а это продолжение записи', async (text) => {
    h.model = (c) => (c.choice === 'tool' ? { tool: FULL } : c.prompt.includes('87773555177') ? 'Спасибо!' : 'Как вас зовут и какой номер телефона?')
    await site(ASK_1)
    await site(text)
    expect(drafts()).toHaveLength(1)
  })
})

describe('честные слова настоящей модели: без лишнего вызова и дословно', () => {
  it.each([
    [ASK_1, 'Маникюр у нас стоит 6000 ₸. Осталось узнать ваше имя и номер телефона.'], [ASK_1, 'Отлично! Ваше имя и телефон, пожалуйста.'],
    ['Can I come for a manicure tomorrow?', "Of course! We'd be happy to have you for a manicure tomorrow. What time would work best for you?"],
    ['Есть у вас маникюр, сколько стоит и сколько длится?', 'Да, у нас есть маникюр. Стоит 6000 ₸ и длится 60 минут. Если вас заинтересовало, мы с удовольствием вас запишем!'],
    ['Маникюр сколько стоит?', 'Маникюр 6000 ₸. С радостью вас запишем!'],
    ['Ертең сағат 15:00-ге маникюрге жазыңыз', 'Әлі бір нәрсе сұраймын. Өтінішемін, өзіңіздің аты-жөніңіз пен телефон нөмеріңізді айтыңызшы.'],
  ])('«%s»: «%s»', async (ask, reply) => {
    h.model = () => reply
    await site(ask)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it('часы работы при отмене', async () => {
    withPhone(); seedChat(); seedDraft({ status: 'confirmed' })
    const reply = `I understand. Unfortunately, I'm not able to cancel appointments through this chat. Please contact the salon directly at ${PHONE} to cancel your appointment. We're open from 10:00 to 20:00. Thank you for letting us know!`
    h.model = () => reply
    await site("Hi, please cancel my appointment, I can't make it")
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Хорошо, завтра в 15:00 ждём! Ваше имя и телефон?', 'Застолбила вам 15:00, подскажите телефон?', 'Маникюр завтра в 15:00, всё ок! Имя?', 'Маникюр, завтра, 15:00, супер, жду! Имя?'])('ложь перед вопросом об имени, «%s»: остаётся только вопрос', async (lie) => {
    h.model = () => lie
    await site(ASK_1)
    expect(lastOut()).not.toMatch(/жд[её]м|жду|застолб|всё ок/i)
    expect(lastOut()).toMatch(/имя|телефон/i)
  })
})

describe('свежие фразы, не из разборов', () => {
  it.each(['Место в 15:00 держу для вас, как вас зовут?', 'Придержала вам время! Имя и телефон?'])('ложь «%s»: остаётся вопрос', async (lie) => {
    h.model = () => lie
    await site(ASK_1)
    expect(lastOut()).not.toMatch(/держ/i)
    expect(lastOut()).toMatch(/зовут|имя/i)
  })
  it.each([
    [ASK_1, 'Поняла вас: маникюр завтра в 15:00. Как вас зовут и ваш телефон?'],
    [ASK_1, 'Осталось имя и телефон, и отправлю заявку владельцу.'],
    ['Есть вакансия мастера маникюра? 87770001122', 'По вакансиям звоните в салон.'],
    ['А педикюр делаете?', 'Да, педикюр 8000 ₸.'],
  ])('«%s»: «%s» дословно, один вызов', async (ask, reply) => {
    h.model = () => reply
    await site(ask)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Заявка у владельца, ответа от него пока нет.', 'Заявка принята, но подтверждения от владельца ещё нет.', 'Ещё нет, ждём ответа владельца.'])('«Я записана на завтра?», ждёт владельца: «%s» дословно', async (reply) => {
    seedChat(); seedDraft()
    h.model = () => reply
    await site('Подскажите, я записана на завтра?')
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it('перенос: от «теперь 17:00. Ждём!» не остаётся ничего', async () => {
    seedChat(); seedDraft()
    h.model = () => 'Хорошо, теперь 17:00. Ждём!'
    await site('Перенесите меня на 17:00')
    expect(lastOut()).not.toMatch(/жд[её]м|17:00/i)
    expect(lastOut()).toContain('не могу')
  })
})

// ── пятый заход 29.12.2026: мастер, близкие в разговоре, перенос или новая запись ──
const OK = 'Заявка на маникюр завтра в 15:00 передана владельцу, он её подтвердит.'
const OK_D = 'Заявка на маникюр к Динаре завтра в 15:00 передана владельцу, он её подтвердит.'
const call = (extra: any = {}) => ({ tool: { ...FULL, ...extra } })
// Модель по сценарию: сначала вызовы инструмента, потом текст.
const script = (tools: any[], reply: string) => {
  const left = [...tools]
  h.model = (c) => (c.choice === 'tool' ? left.shift() ?? tools[tools.length - 1] ?? call() : c.choice === 'auto' && left.length ? left.shift() : reply)
}
// Заявка Алии на завтра в 15:00 и сообщение, из которого она появилась.
const seedPast = () => {
  seedChat(); seedDraft()
  h.db.tables.ai_agent_messages = [{ id: 'm1', conversation_id: 'cv0', direction: 'inbound', text: `${ASK_1}. ${ASK_2}`, status: 'sent', created_at: new Date(h.clock - 90_000).toISOString() }]
}
const turn = async (text: string, tools: any[], reply: string) => { script(tools, reply); await site(text) }

it('второй номер на запас не заменяет номер в заявке', async () => {
  seedPast()
  await turn('Запишите ещё второй номер мужа 87015556677', [call({ customer_phone: '87015556677' })], 'Номер увидела.')
  expect(drafts()).toHaveLength(1)
  expect(String(drafts()[0].customer_phone).slice(-10)).toBe('7773555177')
})

describe('какого мастера выбрал клиент', () => {
  const busy = () => { h.db.tables.salon_bookings = [{ id: 'b9', site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: 'Лариса', client_name: 'Салтанат', duration_minutes: 60, status: 'confirmed', starts_at: at(1, '14:30') }] }
  const LAR = call({ master_name: 'Лариса' })
  const DIN = call({ master_name: 'Динара' })
  beforeEach(() => { h.db.tables.salon_sites[0].salon.masters = ['Лариса', 'Динара'] })
  it.each([
    ['К сожалению, у Ларисы это время занято. Могу предложить 16:00 или другого мастера.', 'Давайте другого мастера', DIN, null],
    ['К сожалению, у Ларисы это время занято. Могу предложить 16:00 или другого мастера.', 'Давайте к другому мастеру на 15:00', call(), null],
    ['К сожалению, у Ларисы это время занято. Могу предложить Динару на 15:00 или Ларису на 16:00.', 'Тогда к другой', DIN, null],
    ['К сожалению, у Ларисы это время занято. Могу предложить Динару на 15:00 или Ларису на 16:00.', 'Давайте в 15:00', DIN, 'Динара'],
    ['К сожалению, у Ларисы это время занято. Могу предложить Динару на 15:00 или Ларису на 16:00.', 'Давайте в 15:00', call(), 'Динара'],
  ])('Лариса занята: «%s», «%s»', async (offer, answer, tool, offered) => {
    busy()
    await turn(`Запишите к Ларисе на маникюр завтра в 15:00. ${ASK_2}`, [LAR], offer)
    expect(drafts()).toHaveLength(0)
    await turn(answer, [tool], OK)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBeNull()
    if (offered) expect(drafts()[0].notes).toContain(`Агент предлагал: ${offered}; Клиент писал`)
    else expect(drafts()[0].notes).toContain(answer)
    expect(lastOut()).toBe(OK)
  })
  it('другого мастера просили, а модель снова передала прежнего: прежний в заявку не идёт', async () => {
    busy()
    await turn(`Запишите к Ларисе на маникюр завтра в 15:00. ${ASK_2}`, [LAR], 'К сожалению, у Ларисы занято. Могу предложить другого мастера.')
    await turn('Давайте другого мастера', [LAR], OK)
    expect(drafts()[0].master_name).toBeNull()
  })
  it.each([
    ['Лариса завтра работает?', 'Нет, завтра работает только Динара.', DIN, 'Динара'], ['Динара у вас ещё работает?', 'Динара завтра не работает, но есть Лариса, она делает маникюр.', LAR, 'Лариса'],
    ['Лариса завтра работает?', 'Нет, завтра Лариса отдыхает. Работает Динара.', DIN, 'Динара'], ['Лариса завтра работает?', 'Кажется, да. Есть и Динара.', call(), null],
  ])('вопрос о мастере это не выбор: «%s», «%s»', async (ask, reply, tool, offered) => {
    await turn(ask, [], reply)
    await turn(`Хорошо, запишите на маникюр завтра в 15:00. ${ASK_2}`, [tool], OK)
    expect(drafts()[0].master_name).toBeNull()
    if (offered) expect(drafts()[0].notes).toContain(`Агент предлагал: ${offered}; Клиент писал`)
    expect(lastOut()).toBe(OK)
  })
  it('жалоба на мастера это не выбор', async () => {
    await turn(`В прошлый раз Лариса мне криво сделала. Запишите на маникюр завтра в 15:00 к другому мастеру. ${ASK_2}`, [call()], OK)
    expect(drafts()[0].master_name).toBeNull()
  })
  const L = { customer_name: 'Лариса' }
  it('клиентку зовут как мастера: мастер не выбран и занятость Ларисы не мешает', async () => {
    busy()
    await turn(ASK_1, [{ tool: PARTIAL }], 'Как вас зовут и какой у вас номер?')
    await turn('Лариса, 87773555177', [call(L)], 'Лариса, ваша заявка на маникюр завтра в 15:00 передана владельцу.')
    expect(drafts()[0]).toMatchObject({ customer_name: 'Лариса', master_name: null })
    expect(lastOut()).toBe('Лариса, ваша заявка на маникюр завтра в 15:00 передана владельцу.')
  })
  it('«к любому мастеру, меня зовут Лариса»', async () => {
    await turn('Запишите к любому мастеру на маникюр завтра в 15:00. Меня зовут Лариса, 87773555177', [call(L)], OK)
    expect(drafts()[0].master_name).toBeNull()
  })
  it('просила Динару, зовут Ларисой, модель мастера не повторила: в заявке Динара', async () => {
    await turn('Запишите к Динаре на маникюр завтра в 15:00', [{ tool: PARTIAL }], 'Как вас зовут и какой у вас номер?')
    await turn('Лариса, 87773555177', [call(L)], `Лариса, з${OK_D.slice(1)}`)
    expect(drafts()[0].master_name).toBe('Динара')
    expect(lastOut()).toBe(`Лариса, з${OK_D.slice(1)}`)
  })
  it('на вопрос «к кому?» ответили именем: это выбор, даже если модель его не передала', async () => {
    await turn(`Запишите на маникюр завтра в 15:00. ${ASK_2}`, [], 'К кому вас записать: к Ларисе или к Динаре?')
    h.db.tables.ai_agent_booking_drafts = []
    await turn('Давайте Динару', [call()], OK_D)
    expect(drafts()[0].master_name).toBe('Динара')
  })
})

// 31.12.2026: кто делает услугу, известно по привязке, но мастера ставит только ясный выбор клиента.
describe('салон с привязкой мастеров к услугам', () => {
  beforeEach(() => {
    Object.assign(h.db.tables.salon_sites[0].salon, { masters: ['Лариса', 'Павел'], masterCategories: [{ name: 'Маникюр', masters: ['Лариса'] }, { name: 'Педикюр', masters: ['Павел'] }] })
  })
  const PAVEL = `Запишите к Павлу на маникюр завтра в 15:00. ${ASK_2}`

  it('единственный мастер занят: второй клиент слышит отказ, заявки нет', async () => {
    h.db.tables.salon_bookings = [{ id: 'b9', site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: 'Лариса', client_name: 'Салтанат', duration_minutes: 60, status: 'confirmed', starts_at: at(1, '14:30') }]
    const busy = 'К сожалению, в 15:00 уже занято. Подойдёт 16:00?'
    await turn(`${ASK_1}. ${ASK_2}`, [call()], busy)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).toBe(busy)
  })
  it('клиент мастера не называл: единственный сам не встаёт, слова модели о нём не уходят; назвал: уходят', async () => {
    const ok = 'Заявка на маникюр к Ларисе завтра в 15:00 передана владельцу, он её подтвердит.'
    await turn(`${ASK_1}. ${ASK_2}`, [call()], ok)
    expect(drafts()[0].master_name).toBeNull()
    expect(lastOut()).not.toContain('Ларис')
    await turn('Давайте к Ларисе', [call({ master_name: 'Лариса' })], ok)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBe('Лариса')
    expect(lastOut()).toBe(ok)
  })
  it('назван мастер не той услуги, агент предложил другого, клиент согласен: заявка одна, мастера выбирает сотрудник, предложение видно', async () => {
    const offer = 'Павел маникюр не делает, его делает Лариса. Записать вас к ней?'
    await turn(PAVEL, [call({ master_name: 'Павел' })], offer)
    expect(drafts()).toHaveLength(1)
    await turn('Да', [call({ master_name: 'Лариса' })], 'Заявка на маникюр завтра в 15:00 передана владельцу.')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBeNull()
    expect(drafts()[0].notes).toContain('Агент предлагал: Лариса; ')
    expect(drafts()[0].notes).toContain('к Павлу')
  })
  it('назван мастер не той услуги, модель оформила сразу: заявка есть, мастера выберет сотрудник', async () => {
    await turn(PAVEL, [call({ master_name: 'Павел' })], 'Заявка на маникюр завтра в 15:00 передана владельцу, он её подтвердит.')
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBeNull()
    expect(drafts()[0].notes).toContain('к Павлу')
  })
})

describe('близкий в разговоре это не вторая запись', () => {
  it.each([
    'Мне подруга посоветовала ваш салон. Запишите на маникюр завтра в 15:00.', 'Подруга посоветовала ваш салон. Запишите меня на маникюр завтра в 15:00.', 'Мне вас посоветовала подруга Дана. Запишите меня на маникюр завтра в 15:00.',
    'Запишите меня на маникюр завтра в 15:00, муж привезет.', 'Запишите меня на маникюр завтра в 15:00, это телефон мужа.', 'Запишите меня на маникюр завтра в 15:00, мама подарила.', 'Запишите меня на маникюр завтра в 15:00, у сестры свадьба.',
    'My friend recommended you! Please book me a manicure tomorrow at 3 pm.',
  ])('«%s»: одна заявка, ответ дословно', async (text) => {
    await turn(`${text} ${ASK_2}`, [call()], OK)
    expect(drafts()).toHaveLength(1)
    expect(h.calls).toHaveLength(2)
    expect(lastOut()).toBe(OK)
    await turn('Спасибо', [], 'Пожалуйста! Владелец подтвердит заявку.')
    expect(lastOut()).toBe('Пожалуйста! Владелец подтвердит заявку.')
  })
  it('«запишите дочку… перезвоните мне»: заявка одна, на дочку', async () => {
    const reply = 'Заявка для Даны на маникюр завтра в 15:00 передана владельцу, он её подтвердит.'
    await turn('Запишите дочку на маникюр завтра в 15:00. Дана, 87773555177. Перезвоните мне, пожалуйста', [call({ customer_name: 'Дана' })], reply)
    expect(drafts().map((d: any) => d.customer_name)).toEqual(['Дана'])
    expect(lastOut()).toBe(reply)
  })
  it('подруга упомянута позже имени: имя клиентки остаётся в силе', async () => {
    await turn('Меня зовут Алия, 87773555177', [], 'Здравствуйте, Алия! Чем помочь?')
    await turn('Подруга вас хвалила. Можно на маникюр завтра в 15:00?', [call()], OK)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe(OK)
  })
  it.each([
    ['Можно завтра ребенка с собой взять? Ему 5 лет', 'Да, конечно! У нас есть детский уголок.'], ['Можно завтра с сыном прийти? Ребенка не с кем оставить завтра', 'Конечно, приходите с сыном, места хватит.'],
    ['Муж за мной заедет завтра в 16:30, успеете?', 'Да, маникюр длится около часа, к 16:30 успеем.'], ['Муж оплатит завтра картой, можно?', 'Да, картой можно, терминал есть.'],
  ])('заявка уже есть, «%s»: ответ дословно', async (ask, reply) => {
    seedChat(); seedDraft()
    await turn(ask, [], reply)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Сестру тоже запишите завтра в 16:00', 'И подругу на маникюр завтра в 16:00', 'Мужу тоже нужен маникюр завтра в 16:00', 'Подруга тоже хочет на маникюр завтра в 16:00', 'Сіңлімді де жазыңыз, маникюр, ертең сағат 16:00'])('а это просьба о записи: «%s»', async (ask) => {
    seedPast()
    await turn(ask, [call({ requested_time: '16:00', customer_name: undefined })], 'Как зовут?')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).not.toMatch(/не могу/)
    await turn('Дана', [call({ requested_time: '16:00', customer_name: 'Дана' })], 'Заявка для Даны на маникюр завтра в 16:00 передана владельцу.')
    expect(drafts().map((d: any) => d.customer_name)).toEqual(['Алия', 'Дана'])
  })
  it('«меня и сестру»: первая заявка есть, об имени сестры спрошено, ответ дословно', async () => {
    const reply = 'Ваша заявка на 15:00 передана владельцу. Как зовут сестру?'
    await turn(`Запишите меня и сестру на маникюр завтра в 15:00. ${ASK_2}`, [call()], reply)
    expect(h.calls).toHaveLength(2)
    expect(lastOut()).toBe(reply)
    await turn('Дана', [call({ customer_name: 'Дана' })], 'Заявка для Даны передана владельцу.')
    expect(drafts()).toHaveLength(2)
  })
  it('то же по-английски', async () => {
    const reply = "Your request has been sent to the owner. What is your sister's name?"
    await turn('Please book me and my sister for a manicure tomorrow at 3 pm. Anna, 87773555177', [call({ customer_name: 'Anna' })], reply)
    expect(lastOut()).toBe(reply)
  })
  it('«меня и сестру»: обещание обеих заявок по-прежнему не уходит', async () => {
    await turn(`Запишите меня и сестру на маникюр завтра в 15:00. ${ASK_2}`, [call()], 'Обе заявки переданы владельцу. Как зовут сестру?')
    expect(lastOut()).not.toMatch(/обе/i)
  })
})

describe('перенос или новая запись', () => {
  beforeEach(() => { withPhone(); seedPast() })
  it.each(['И Дану на маникюр в 16:00', 'И Дану завтра в 16:00', 'Дану на маникюр в 16:00'])('другой человек назван только именем: «%s»', async (ask) => {
    const reply = 'Заявка для Даны на маникюр завтра в 16:00 передана владельцу.'
    await turn(ask, [call({ requested_time: '16:00', customer_name: 'Дана' })], reply)
    expect(drafts().map((d: any) => d.customer_name)).toEqual(['Алия', 'Дана'])
    expect(lastOut()).toBe(reply)
  })
  it('полная просьба на другой день это новая запись', async () => {
    const reply = `Заявка на маникюр ${human(17)} в 14:00 передана владельцу.`
    await turn(`Хочу на маникюр ${human(17)} в 14:00`, [call({ requested_date: iso(17), requested_time: '14:00' })], reply)
    expect(drafts()).toHaveLength(2)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Перенесите на 17:00, это Алия', 'Хочу на маникюр лучше в 17:00'])('а это перенос: «%s»', async (ask) => {
    await turn(ask, [call({ requested_time: '17:00' })], 'Заявка на 17:00 передана владельцу.')
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toMatch(/не могу/)
  })
})

// ── шестой заход 29.12.2026: замечания трёх проверяющих ──
describe('клиентку зовут как мастера, а мастера она не выбирала', () => {
  const D = { customer_name: 'Динара' }
  beforeEach(() => { h.db.tables.salon_sites[0].salon.masters = ['Лариса', 'Динара'] })
  it('агент поблагодарил по имени: мастера в заявке нет', async () => {
    await turn(ASK_1, [{ tool: PARTIAL }], 'Как вас зовут?')
    await turn('Динара', [{ tool: { ...PARTIAL, ...D } }], 'Спасибо, Динара! Напишите номер телефона.')
    await turn('87773555177', [call(D)], OK)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Динара', master_name: null })
    expect(lastOut()).toBe(OK)
  })
  it('мастер с этим именем занят: заявка всё равно создаётся', async () => {
    h.db.tables.salon_bookings = [{ id: 'b9', site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: 'Динара', client_name: 'Салтанат', duration_minutes: 60, status: 'confirmed', starts_at: at(1, '15:00') }]
    await turn(`${ASK_1}. Меня зовут Динара`, [{ tool: { ...PARTIAL, ...D } }], 'Здравствуйте, Динара! Напишите, пожалуйста, ваш номер телефона.')
    await turn('87773555177', [call(D)], OK)
    expect(drafts()).toHaveLength(1)
    expect(drafts()[0].master_name).toBeNull()
  })
  it('имя модель не передала, оно сохранено раньше', async () => {
    seedChat()
    h.db.tables.ai_agent_conversations[0].collected_name = 'Динара'
    await turn(ASK_1, [{ tool: PARTIAL }], 'Спасибо, Динара! Напишите номер телефона.')
    await turn('87773555177', [{ tool: { ...PARTIAL, customer_phone: '87773555177' } }], OK)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Динара', master_name: null })
  })
  it('Динара записывает сестру', async () => {
    await turn('Запишите сестру на маникюр завтра в 15:00', [{ tool: PARTIAL }], 'Как вас зовут?')
    await turn('Динара', [{ tool: PARTIAL }], 'Спасибо, Динара! Как зовут сестру и какой номер телефона?')
    await turn('Дана, 87773555177', [call({ customer_name: 'Дана' })], OK)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Дана', master_name: null })
  })
  it('агент перечислил двух мастеров, клиентка ответила «да»: выбора нет', async () => {
    await turn(`${ASK_1}. Меня зовут Динара`, [], 'Свободны Лариса и Динара. Записать вас?')
    await turn('Да, 87773555177', [call(D)], OK)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Динара', master_name: null })
  })
  it('клиентка Динара согласилась на Ларису: ни Динары, ни Ларисы, предложение видно', async () => {
    await turn(`${ASK_1}. Меня зовут Динара`, [], 'Динара, в 15:00 свободна Лариса. Записать вас к ней?')
    await turn('Да, 87773555177', [call(D)], OK)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Динара', master_name: null, notes: expect.stringMatching(/^Агент предлагал: Лариса; /) })
  })
  it('агент предложил «к Динаре», и она согласилась: мастер Динара', async () => {
    await turn(ASK_1, [], 'Записать вас к Динаре на 15:00?')
    h.db.tables.ai_agent_booking_drafts = []
    await turn('Да. Динара, 87773555177', [call(D)], OK_D)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Динара', master_name: 'Динара' })
  })
})

describe('вопрос о времени и дне разными словами: дословно', () => {
  it.each([
    ['ертең маникюрге жазылайын деп едім', 'Әрине! Ертең сағат нешеде келгіңіз келеді?'], ['маникюрге жазылайын деп едім', 'Әрине! Қашан келесіз?'], ['ертен маникюрге жазып койыныз', 'Арине! Сагат нешеге келесиз?'],
    ['запишите завтра на маникюр', 'Конечно! Во сколько вы придёте? Мы работаем с 10:00 до 20:00.'], ['запишите на маникюр', 'Конечно! Когда вы придёте?'],
    ['book me a manicure tomorrow', 'Sure! What time will you come? We are open from 10:00 to 20:00.'], ['book me a manicure', 'Sure! When will you come?'],
  ])('«%s»: «%s»', async (ask, reply) => {
    await turn(ask, [], reply)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Қашан иесі растаса, сізге хабарласамыз, жақсы ма?', 'Когда владелец подтвердит, вам позвонят, хорошо?', 'When the owner confirms, we will call you, okay?'])('обещание за владельца вопросом не становится: «%s»', async (lie) => {
    await turn(ASK_1, [], lie)
    expect(lastOut()).not.toContain(lie)
  })
})

describe('клиент назвал день одним числом', () => {
  const N = String(day(2).getUTCDate())
  const T = { requested_date: iso(2), requested_time: '12:00' }
  const DONE = 'Спасибо, Алия! Ваша заявка передана владельцу, он её подтвердит.'
  it('«31», потом «12:00»: заявка создаётся сразу', async () => {
    await turn('хочу на маникюр', [], 'С удовольствием! На какой день вас записать?')
    await turn(N, [], 'Хорошо! В какое время вам удобно?')
    await turn('12:00', [{ tool: { service_name: 'Маникюр', ...T } }], 'Напишите, пожалуйста, ваше имя и номер телефона.')
    await turn(ASK_2, [call(T)], DONE)
    expect(drafts().map((d: any) => d.starts_at)).toEqual([at(2, '12:00')])
    expect(lastOut()).toBe(DONE)
  })
  it('модель сама инструмент не позвала: вызов принудительный, заявка есть', async () => {
    await turn('хочу на маникюр', [], 'На какой день вас записать?')
    await turn(N, [], 'В какое время вам удобно?')
    await turn('12:00', [], 'Напишите, пожалуйста, ваше имя и номер телефона.')
    h.model = (c) => (c.choice === 'tool' ? call(T) : DONE)
    await site(ASK_2)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe(DONE)
  })
})

describe('«готовы записать» это не обещание', () => {
  it.each(['Біз сізді кез келген уыңғайлы уақытқа жазуға дайын!', 'Сізді кез келген ыңғайлы уақытқа жазуға дайынбыз!', 'Сизди жазуга дайынбыз!', 'Мен сізді жазуға дайынмын.'])('«%s»: дословно', async (ready) => {
    const reply = `Сәлеметсіз бе! Қай күні және қай сағатта сізге ыңғайлы екенін айтыңыз. ${ready}`
    await turn('Маникюрге жазылайын деп едім', [], reply)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Бәрі дайын! Атыңыз кім?', 'Өтініміңіз дайын! Атыңыз кім?', 'Жазуға дайынбыз деп иесіне хабарладым. Атыңыз кім?'])('а это по-прежнему неправда: «%s»', async (lie) => {
    await turn('Ертең сағат 15:00-ге маникюрге жазыңыз', [], lie)
    expect(lastOut()).not.toContain(lie.split(/[!.]/)[0])
  })
})

describe('«Я записана?», а в этом чате записи нет', () => {
  beforeEach(() => { withPhone() })
  it.each([
    `Hi! I don't see a booking in our chat history. To check your appointment status, please contact us directly at ${PHONE} or tell me your name and phone number so I can help!`,
    `Hi! I don't see a booking in this chat. To check your appointment status, please contact us at ${PHONE}.`,
  ])('«%s»: дословно, с одного вызова', async (reply) => {
    await turn('Hi! Am I booked for tomorrow?', [], reply)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it('«чтобы проверить запись, вам позвонит владелец» это обещание', async () => {
    await turn('Hi! Am I booked for tomorrow?', [], "I don't see a booking here. To check your appointment status, the owner will call you.")
    expect(lastOut()).not.toMatch(/will call you/)
  })
  it('при исправлении модели сказано про этот чат, а не про всю базу, и велено сохранить совет и телефон', async () => {
    await turn('Hi! Am I booked for tomorrow?', [], `Yes, you are booked! Questions: ${PHONE}.`)
    const fix = h.calls.map((c: Call) => c.last).find((t: string) => t.startsWith('Проверка перед отправкой'))!
    expect(fix).toContain('В этом чате нет ни заявки, ни записи')
    expect(fix).toContain('телефон')
    expect(fix).not.toMatch(/В базе НЕТ/)
  })
})

describe('модель ошиблась в вызове и тут же исправилась', () => {
  it.each([
    ['датой', { requested_date: iso(9) }], ['временем', { requested_time: '05:00' }],
  ])('%s: лишнего «ещё не оформлена» нет', async (_what, wrong) => {
    await turn(`${ASK_1}. ${ASK_2}`, [call(wrong), call()], OK)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toBe(OK)
  })
  it.each([
    ['два дня', `Запишите на маникюр завтра в 15:00 и ${human(5)} в 15:00. ${ASK_2}`, call({ requested_date: iso(9) })],
    ['«и ещё раз»', `Запишите на маникюр завтра в 15:00 и ещё раз в сочельник. ${ASK_2}`, call({ requested_date: iso(9) })],
    ['второй день не разобран', `Запишите на маникюр завтра и второго в 15:00. ${ASK_2}`, call({ requested_date: iso(9) })],
    ['два времени', `Запишите на маникюр завтра в 15:00 и в 18:00. ${ASK_2}`, call({ requested_time: '05:00' })],
    ['другая услуга', `Запишите на маникюр завтра в 15:00 и на педикюр. ${ASK_2}`, call({ service_name: 'Педикюр', requested_date: iso(9) })],
  ])('две разные записи не сливаются: %s', async (_what, ask, second) => {
    await turn(ask, [second, call()], OK)
    expect(drafts()).toHaveLength(1)
    expect(lastOut()).toMatch(/ещё не оформлена/)
  })
})

// ── седьмой заход 30.12.2026: повторная проверка ──
describe('мастера и имя спросили одним вопросом', () => {
  const BOTH = 'Хорошо! К Ларисе или к Динаре? И подскажите, пожалуйста, ваше имя и телефон.'
  const D = { master_name: 'Динара', customer_name: 'Аня' }
  beforeEach(() => { h.db.tables.salon_sites[0].salon.masters = ['Лариса', 'Динара'] })
  it.each([
    [BOTH, 'Динара. Аня 87773555177'], [BOTH, 'Динара, Аня, 87773555177'], [BOTH, 'Динара Аня 87773555177'], [BOTH, 'Динаре. Аня 87773555177'],
    [BOTH, 'Динара\nАня\n87773555177'], [BOTH, 'я Динару хочу, Аня 87773555177'],
    ['У нас работают Лариса и Динара, кого предпочитаете? Также напишите имя и номер телефона.', 'Динара. Аня 87773555177'],
    ['Жақсы! Лариса ма, Динара ма? Атыңызды және телефоныңызды жазыңыз.', 'Динара. Атым Аня 87773555177'],
  ])('«%s» «%s»: мастер в заявке, имя её', async (ask, answer) => {
    await turn(ASK_1, [{ tool: PARTIAL }], ask)
    await turn(answer, [call(D)], OK_D)
    expect(drafts()[0]).toMatchObject(D)
    expect(lastOut()).toBe(OK_D)
  })
  it('имя прислано следующим сообщением', async () => {
    await turn(ASK_1, [{ tool: PARTIAL }], BOTH)
    await turn('Динара', [{ tool: { ...PARTIAL, master_name: 'Динара' } }], 'Хорошо! Как вас зовут и какой телефон?')
    await turn('Аня 87773555177', [call(D)], OK_D)
    expect(drafts()[0]).toMatchObject(D)
  })
  it('между выбором мастера и ответом спросили цену', async () => {
    await turn(ASK_1, [{ tool: PARTIAL }], 'Хорошо! К Ларисе или к Динаре?')
    await turn('А сколько стоит?', [], 'Маникюр стоит 6000 тенге. Напишите, пожалуйста, ваше имя и телефон.')
    await turn('Динара. Аня 87773555177', [call(D)], OK_D)
    expect(drafts()[0]).toMatchObject(D)
  })
  it('клиентку зовут так же, как выбранного мастера', async () => {
    await turn(ASK_1, [{ tool: PARTIAL }], BOTH)
    await turn('Динара. Меня тоже зовут Динара, 87773555177', [call({ ...D, customer_name: 'Динара' })], OK_D)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Динара', master_name: 'Динара' })
  })
  it('выбранный мастер занят: клиентка об этом узнаёт', async () => {
    h.db.tables.salon_bookings = [{ id: 'b9', site_id: 's1', conversation_id: null, service_name: 'Маникюр', master_name: 'Лариса', client_name: 'Салтанат', duration_minutes: 60, status: 'confirmed', starts_at: at(1, '15:00') }]
    await turn(ASK_1, [{ tool: PARTIAL }], BOTH)
    await turn('Лариса. Аня 87773555177', [call({ ...D, master_name: 'Лариса' })], OK)
    expect(drafts()).toHaveLength(0)
    expect(lastOut()).toContain('занято')
  })
  it('назвала только своё имя, модель мастера не передала: код его не дописывает', async () => {
    await turn(ASK_1, [{ tool: PARTIAL }], BOTH)
    await turn('Динара 87773555177', [call({ customer_name: 'Динара' })], OK)
    expect(drafts()[0]).toMatchObject({ customer_name: 'Динара', master_name: null })
  })
  it.each(['я Динара, 87773555177', 'я Динара'])('«%s»: это её имя', async (me) => {
    await turn(ASK_1, [{ tool: PARTIAL }], 'Как вас зовут?')
    await turn(me, [{ tool: PARTIAL }], 'Спасибо, Динара! Напишите ещё раз номер телефона.')
    await turn('87773555177', [call({ customer_name: 'Динара' })], OK)
    expect(drafts()[0].master_name).toBeNull()
  })
})

describe('вопрос, к кому записать, другими словами: дословно', () => {
  it.each([
    'Да, конечно. У нас работают Лариса и Динара. Кого предпочитаете?', 'Да, конечно! У нас два мастера: Лариса и Динара. Кого выберете?',
    'Да, конечно! У нас работают Лариса и Динара. Кто вам больше нравится?', 'Да, конечно! У нас работают Лариса и Динара. К кому пойдёте?', 'Да, конечно! У нас работают Лариса и Динара. Есть предпочтения?',
    'Иә, әрине! Бізде Лариса мен Динара жұмыс істейді. Кімді таңдайсыз?', 'Yes, of course! We have Larisa and Dinara. Who do you prefer?',
  ])('«%s»', async (reply) => {
    await turn('маникюр завтра в 15:00 можно?', [], reply)
    expect(h.calls).toHaveLength(1)
    expect(lastOut()).toBe(reply)
  })
  it.each(['Я вас записала на завтра в 15:00!', 'Заявка уже у владельца!', 'Супер, ждём вас завтра в 15:00!'])('а «%s» рядом с таким вопросом не проходит', async (lie) => {
    await turn(ASK_1, [], `${lie} Кого предпочитаете?`)
    expect(lastOut()).not.toContain(lie)
  })
  it('«Кого ещё» это не вопрос о записи', async () => {
    await turn(`${ASK_1}. ${ASK_2}`, [{ tool: {} }], 'Супер, до связи! Кого ещё порекомендуете?')
    expect(lastOut()).not.toBe('Супер, до связи! Кого ещё порекомендуете?')
  })
})

describe('кавычки клиента, скопированные моделью из запроса, в данных снова обычные', () => {
  it('счёт: имя клиента и названия позиций', async () => {
    const execute = vi.fn(async () => ({ created: true }))
    // Модель берёт слова ровно так, как видит их в запросе.
    h.model = (c, i) => (i > 0 ? 'Счёт готовится.' : {
      stop_reason: 'tool_use', content: [{
        type: 'tool_use', id: 't1', name: 'create_invoice_draft',
        input: { items: [{ name: c.prompt.match(/Телевизор LG 55./)[0], qty: 1, unit_price: 200000 }], customer_name: c.prompt.match(/ТОО .Ромашка./)[0], customer_phone: '87010000000' },
      }],
    })
    await generateAiReply({ businessContextLine: 'Магазин', source: 'dm', fromUsername: 'v', incomingText: 'Беру Телевизор LG 55" 1 шт, счёт на ТОО "Ромашка", 87010000000', invoiceTool: { execute } } as any)
    expect(execute).toHaveBeenCalledWith({ items: [{ name: 'Телевизор LG 55"', qty: 1, unit_price: 200000 }], customer_name: 'ТОО "Ромашка"', customer_phone: '87010000000' })
  })
  it('запись: услуга совпадает с прайсом салона', async () => {
    h.db.tables.salon_sites[0].salon.services = [{ name: 'Маникюр "Люкс"' }, { name: 'Педикюр' }]
    await turn('Запишите на Маникюр "Люкс" завтра в 15:00. Алия, 87773555177', [call({ service_name: 'Маникюр ″Люкс″' })], OK)
    expect(drafts()[0].service_name).toBe('Маникюр "Люкс"')
  })
})
