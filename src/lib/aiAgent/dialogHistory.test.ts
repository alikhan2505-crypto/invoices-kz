import { describe, it, expect } from 'vitest'
import { buildDialogHistory, unansweredPromptBlock, MAX_UNANSWERED_MESSAGES, type HistoryRow } from './dialogHistory'
import { pairConversationHistory } from './telegram'

const NOW = Date.parse('2026-12-29T12:00:00Z')
const ago = (sec: number) => new Date(NOW - sec * 1000).toISOString()
const inb = (text: string, extra: Partial<HistoryRow> = {}): HistoryRow => ({ direction: 'inbound', text, status: 'sent', created_at: ago(3600), ...extra })
const out = (text: string, extra: Partial<HistoryRow> = {}): HistoryRow => ({ direction: 'outbound', text, status: 'sent', is_ai_generated: true, created_at: ago(3500), ...extra })
const canned = (text: string) => out(text, { is_ai_generated: false })
const build = (rows: HistoryRow[], opts: Partial<Parameters<typeof buildDialogHistory>[1]> = {}) => buildDialogHistory(rows, { maxPairs: 5, now: NOW, ...opts })

describe('buildDialogHistory', () => {
  it('диалог, где на всё ответила модель: ровно то же, что раньше', () => {
    const rows = Array.from({ length: 8 }, (_, i) => [inb(`in${i}`), out(`out${i}`)]).flat()
    expect(build(rows, { maxPairs: 3 })).toEqual({ conversationHistory: pairConversationHistory(rows, 3) })
    expect(build([])).toEqual({})
  })

  it('на вопрос ответила заготовка: вопрос не потерян, заготовка не стала репликой модели', () => {
    expect(build([inb('Сколько стоит?'), canned('Хотите записаться?')])).toEqual({
      unanswered: [{ from: 'client', text: 'Сколько стоит?' }, { from: 'other', text: 'Хотите записаться?' }],
    })
  })

  it('на вопрос не ответил никто', () => {
    expect(build([inb('Привет'), out('Здравствуйте'), inb('Есть парковка?')])).toEqual({
      conversationHistory: [{ incoming: 'Привет', reply: 'Здравствуйте' }],
      unanswered: [{ from: 'client', text: 'Есть парковка?' }],
    })
  })

  it('модель ответила позже: сообщения до ответа остаются в паре, в неотвеченных их больше нет', () => {
    expect(build([inb('Сколько стоит?'), canned('Меню'), inb('Ау'), out('6000 тенге')])).toEqual({
      conversationHistory: [{ incoming: 'Сколько стоит?\nАу', reply: '6000 тенге' }],
    })
  })

  it('ссылка на счёт между вопросом и ответом модели пару не ломает', () => {
    expect(build([inb('Оформляйте'), canned('Ваш счёт'), out('Счёт отправлен')])).toEqual({
      conversationHistory: [{ incoming: 'Оформляйте', reply: 'Счёт отправлен' }],
    })
  })

  it('текущее сообщение и всё, что пришло после него, в историю не попадает', () => {
    const rows = [inb('Первый вопрос'), inb('Текущее', { external_id: 'cur' }), inb('Следом')]
    expect(build(rows, { currentExternalId: 'cur' })).toEqual({ unanswered: [{ from: 'client', text: 'Первый вопрос' }] })
  })

  it('черновик на проверке и только что пришедшее: ответ уже готовится', () => {
    expect(build([inb('Вопрос'), out('черновик', { status: 'pending_review' })]).unanswered?.map(e => e.from)).toEqual(['client', 'in_progress'])
    expect(build([inb('Вопрос', { created_at: ago(5) })]).unanswered?.map(e => e.from)).toEqual(['client', 'in_progress'])
    // Черновик пропущен владельцем: клиент ответа не получил.
    expect(build([inb('Вопрос'), out('черновик', { status: 'skipped' })]).unanswered?.map(e => e.from)).toEqual(['client'])
    // Заготовка уже ушла: модель на это сообщение сама не ответит, даже если оно свежее.
    expect(build([inb('Вопрос', { created_at: ago(5) }), canned('Меню')]).unanswered?.map(e => e.from)).toEqual(['client', 'other'])
  })

  it('кнопки: подпись вместо служебного кода, без подписи тоже без кода', () => {
    const labels = new Map([['btn:greeting:1', 'Сначала узнать цены']])
    const rows = [inb('[кнопка] btn:greeting:1'), inb('[кнопка] btn:old:0'), inb('[кнопка] Каталог')]
    expect(build(rows, { labels }).unanswered?.map(e => e.text)).toEqual([
      '[нажал(а) кнопку «Сначала узнать цены»]', '[нажал(а) кнопку меню]', '[нажал(а) кнопку «Каталог»]',
    ])
  })

  it('объём ограничен: число сообщений, длина, глубина памяти', () => {
    const many = Array.from({ length: 12 }, (_, i) => inb(`${i} ${'я'.repeat(3000)}`))
    const { unanswered } = build(many)
    expect(unanswered).toHaveLength(MAX_UNANSWERED_MESSAGES)
    expect(unanswered![0].text.startsWith('7 ')).toBe(true)
    expect(unanswered!.every(e => e.text.length <= 503)).toBe(true)
    expect(build([inb('a'), out('b'), inb('c')], { maxPairs: 0 })).toEqual({})
  })
})

describe('unansweredPromptBlock', () => {
  it('нечего показывать: пустая строка', () => {
    expect(unansweredPromptBlock(undefined)).toBe('')
    expect(unansweredPromptBlock([])).toBe('')
  })
  it('чужой текст подписан как чужой', () => {
    const block = unansweredPromptBlock([{ from: 'client', text: 'Сколько стоит?' }, { from: 'other', text: 'Хотите записаться?' }])
    expect(block).toContain('Клиент: "Сколько стоит?"')
    expect(block).toContain('не от тебя (автоматическое сообщение или сотрудник): "Хотите записаться?"')
    expect(block).not.toContain('Ты уже ответил')
  })
})
