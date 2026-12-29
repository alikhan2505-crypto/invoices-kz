import type Anthropic from '@anthropic-ai/sdk'
import { dropSentences, findFalseClaims, NO_BOOKING_FACTS, activeRows, type BookingFacts, type ClaimContext, type FalseClaim } from './bookingClaims'
import {
  aboutBooking, asksAnother, asksForDetails, bookingStep, contactsJustGiven, correctionPrompt, failedMessage, fallbackLang, honestReply, leavesOpen, noToolReply, slotNamed,
  type BookingTool, type BookingToolOutcome,
} from './bookingReply'
import type { DialogWords } from './bookingGrounding'

// Ход агента салона целиком: ответ модели, вызовы инструмента, принудительный вызов и последняя
// проверка. Клиенту отсюда не может уйти обещание, за которым нет строки в базе: что бы модель ни
// написала, последнее слово за findFalseClaims и словами из honestReply.

export interface ParsedReply { replyText: string; urgent: boolean; extractedFields?: Record<string, string> }

// Две-три записи одним сообщением («меня на 15:00 и дочку на 16:00») это нормально, больше похоже на зацикливание.
const MAX_TOOL_CALLS = 3
const CHANGES = new Set<FalseClaim['kind']>(['cancel', 'move', 'relay'])
const CHEER = /^(?:отлично|супер|прекрасно|замечательно|здорово|хорошо|тамаша|керемет|great|perfect|awesome|wonderful)[^\p{L}]*$/iu

const isChange = (claims: FalseClaim[]) => claims.some(c => CHANGES.has(c.kind))
const log = (what: string, err: unknown) => console.error(`generateAiReply: ${what}:`, err instanceof Error ? err.message : err)

function withoutFalse(text: string, claims: FalseClaim[], honest: string, needsHonest: (kept: string) => boolean): string {
  const kept = dropSentences(text, new Set(claims.map(c => c.sentence)))
  if (!needsHonest(kept)) return kept
  return [CHEER.test(kept) ? '' : kept, honest].filter(Boolean).join(' ')
}

export async function runBookingDialog(o: {
  tool: BookingTool
  facts: BookingFacts
  words: DialogWords & { lastToClient: string }
  baseMessages: Anthropic.MessageParam[]
  ask: (messages: Anthropic.MessageParam[], choice: 'auto' | 'force' | 'none') => Promise<Anthropic.Message>
  parse: (raw: string) => ParsedReply
}): Promise<ParsedReply> {
  const { words } = o
  const facts: BookingFacts = { ...o.facts, rows: [...o.facts.rows] }
  const messages = [...o.baseMessages]
  let last: BookingToolOutcome | null = null
  let urgent = false
  let extracted: Record<string, string> | undefined
  let raw = ''

  // Текст для клиента или null, если модель ничего не написала.
  const read = (message: Anthropic.Message | null): string | null => {
    const block = message?.content.find(b => b.type === 'text')
    if (!block || block.type !== 'text' || !block.text.trim()) return null
    const parsed = o.parse(block.text.trim())
    if (!parsed.replyText.trim()) return null
    raw = block.text.trim()
    urgent = urgent || parsed.urgent
    if (parsed.extractedFields) extracted = { ...extracted, ...parsed.extractedFields }
    return parsed.replyText
  }

  const runTools = async (first: Anthropic.Message): Promise<Anthropic.Message | null> => {
    let message = first
    for (let calls = 1; message.stop_reason === 'tool_use'; calls++) {
      const call = message.content.find(b => b.type === 'tool_use')
      if (!call || call.type !== 'tool_use' || calls > MAX_TOOL_CALLS) return message
      let outcome: BookingToolOutcome
      try {
        outcome = await o.tool.execute((call.input ?? {}) as Record<string, unknown>, words)
      } catch (err) {
        log('booking tool executor failed', err)
        const error = 'Внутренняя ошибка, оформить заявку сейчас не получилось.'
        outcome = { created: false, outcome: 'not_created', error, reason: 'internal', message: failedMessage(error) }
      }
      last = outcome
      if (outcome.created) facts.rows.unshift(outcome.fact)
      const { created, outcome: name, message: explain, ...rest } = outcome
      messages.push(
        { role: 'assistant', content: message.content },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify({ created, outcome: name, message: explain, ...('fact' in rest ? {} : rest) }) }] },
      )
      try {
        message = await o.ask(messages, calls < MAX_TOOL_CALLS ? 'auto' : 'none')
      } catch (err) {
        // Заявка уже создана или нет, это известно и без модели: ответит honestReply.
        log('model failed after the booking tool', err)
        return null
      }
    }
    return message
  }

  const outcomeNow = () => last as BookingToolOutcome | null
  const context = (): ClaimContext => ({
    facts,
    aboutBooking: outcomeNow() !== null || aboutBooking(words),
    newRequestOpen: outcomeNow() ? !outcomeNow()!.created : asksAnother(words),
    strict: unfinished() || (aboutBooking(words) && activeRows(facts).length === 0),
  })
  // Клиент записывался в этот ход, а заявки нет: ответ обязан это показать.
  const unfinished = () => (outcomeNow() ? !outcomeNow()!.created : bookingStep(words, facts) && activeRows(facts).length === 0)
  const isVague = (text: string | null) => text !== null && unfinished() && !leavesOpen(text)
  const check = (text: string | null) => (text === null ? [] : findFalseClaims(text, context()))

  let reply = read(await runTools(await o.ask(messages, 'auto')))
  let claims = check(reply)

  // Инструмент не вызван, а день, время и контакты уже есть или модель что-то пообещала: заявка должна
  // появиться сейчас. Без дня и времени вызывать нечего, проверка ниже просто уберёт обещание.
  if (!outcomeNow() && reply !== null && slotNamed(words) && !isChange(claims)) {
    // «Вы записаны», когда заявка ещё ждёт владельца: новую создавать не нужно.
    const confirmed = { ...facts, rows: facts.rows.map(r => (r.state === 'pending' ? { ...r, state: 'confirmed' as const } : r)) }
    const promised = findFalseClaims(reply, { ...context(), facts: confirmed }).length > 0
    if (promised || contactsJustGiven(words, facts)) {
      console.error('generateAiReply: booking details are known but the tool was not called -- forcing the tool call')
      try {
        const forced = await runTools(await o.ask(messages, 'force'))
        if (outcomeNow()) reply = read(forced)
      } catch (err) {
        log('forced booking tool call failed', err)
      }
      claims = check(reply)
    }
  }

  let change = isChange(claims)
  if (reply !== null && (claims.length > 0 || isVague(reply))) {
    console.error('generateAiReply: reply claims a booking the database does not have -- asking to rewrite')
    try {
      const fixed = read(await o.ask([
        ...messages,
        { role: 'assistant', content: raw },
        { role: 'user', content: correctionPrompt(facts, claims.map(c => c.text), outcomeNow(), change) },
      ], 'none'))
      if (fixed !== null) {
        reply = fixed
        claims = check(reply)
        change = change || isChange(claims)
      }
    } catch (err) {
      log('booking rewrite failed', err)
    }
  }

  const honest = () => honestReply(fallbackLang(words.client.slice(-3).join(' ')), { facts, last: outcomeNow(), words, aboutChange: change })
  if (reply === null) {
    if (!outcomeNow()) throw new Error('AI reply generation returned no text')
    reply = honest()
  } else if (claims.length > 0) {
    console.error('generateAiReply: the model insists on a false booking claim -- removing it')
    // Вопрос о недостающем остался: добавлять нечего. Заявка есть или речь о переносе: клиенту нужна правда.
    reply = withoutFalse(reply, claims, honest(), kept => change || !asksForDetails(kept) || (outcomeNow()?.created ?? activeRows(facts).length > 0))
  } else if (isVague(reply)) {
    // Слов обещания нет, но и о том, что заявка не оформлена, ни слова: за такой ответ не ручаемся.
    reply = honest()
  }
  return { replyText: reply, urgent, ...(extracted ? { extractedFields: extracted } : {}) }
}

/** Агент салона отвечает там, где инструмента записи нет (комментарий, салон не загрузился). */
export function removeBookingPromises(reply: string, words: DialogWords, source: 'comment' | 'dm'): string {
  const claims = findFalseClaims(reply, { facts: NO_BOOKING_FACTS, aboutBooking: aboutBooking(words), newRequestOpen: false })
  if (claims.length === 0) return reply
  return withoutFalse(reply, claims, noToolReply(fallbackLang(words.client[words.client.length - 1]), source), () => true)
}
