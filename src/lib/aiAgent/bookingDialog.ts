import type Anthropic from '@anthropic-ai/sdk'
import { almatyHm } from '@/lib/planner/bookingConflict'
import { activeRows, asksForDetails, dropSentences, findFalseClaims, isKazakh, mentionsIn, NO_BOOKING_FACTS, tellsTruth, type BookingFact, type BookingFacts, type ClaimContext, type FalseClaim, type Mentions } from './bookingClaims'
import type { BookingToolInput } from './bookingDrafts'
import { clientTexts, currentText, lastSaidPhone, mentionsService, PERSON, saidName, type DialogWords } from './bookingGrounding'
import { leftover } from './bookingLeftover'
import {
  admitsNoChange, correctionPrompt, deniesRow, failedMessage, fallbackLang, honestReply, leavesOpen, leftText, MOVE_MESSAGE, noToolReply, refusesWithOffer, salonPhoneLine, saysRefusal, tellsPending,
  type BookingTool, type FallbackLang, type BookingToolOutcome, type FailedCall,
} from './bookingReply'
import { almatyDay, phonesIn, plain, writtenPhones } from './bookingTime'
import { unquoted } from './dialogHistory'
import { splitSentences } from './sentences'
import { asksOnce, missingFromDialog, openFrom, readTurn, type Turn } from './bookingTurn'

// Ход агента салона целиком: ответ модели, вызовы инструмента, принудительный вызов и последняя
// проверка. Клиенту отсюда не может уйти обещание, за которым нет строки в базе: что бы модель ни
// написала, последнее слово за findFalseClaims и словами из honestReply.

export interface ParsedReply { replyText: string; urgent: boolean; extractedFields?: Record<string, string> }

// Клиент платит за ответ один раз, сколько бы раз ни вызывалась модель, поэтому вызовов не больше
// четырёх. Этого хватает и на три записи одним сообщением.
const MAX_MODEL_CALLS = 4
const CHANGES = new Set<FalseClaim['kind']>(['cancel', 'move', 'relay'])
const CHEER = /^(?:отлично|супер|прекрасно|замечательно|здорово|хорошо|тамаша|керемет|great|perfect|awesome|wonderful)[^\p{L}]*$/iu

const isChange = (claims: FalseClaim[]) => claims.some(c => CHANGES.has(c.kind))
const log = (what: string, err: unknown) => console.error(`generateAiReply: ${what}:`, err instanceof Error ? err.message : err)

// ── последнее слово ──

const recentWords = (words: DialogWords) => clientTexts(words).slice(-3).join(' ')
const samePhone = (a: string, b: string) => phonesIn(a)[0]?.slice(-10) === phonesIn(b)[0]?.slice(-10)

/**
 * Собирает ответ из правды модели и слов кода. enough: оставшегося довольно, добавлять нечего.
 * Запасных слов по-казахски нет, а половина ответа на другом языке хуже целого: казахский текст модели
 * уходит один, если в нём ответ на вопрос клиента, иначе уходит один запасной.
 */
function settle(o: {
  reply: string; claims: FalseClaim[]; vague: boolean; enough: (kept: string) => boolean; honest: (kept: string) => string; lang: FallbackLang
  words: DialogWords; turn: Turn; change: boolean; failed: boolean; context: string; said: string[]
}): string {
  const { reply, claims, lang, turn } = o
  if (claims.length === 0 && !o.vague) return reply
  const kept = dropSentences(reply, new Set(claims.map(c => c.sentence)))
  const honest = o.honest(kept)
  // «Я записана?» и просьба о переносе: сам ответ негоден, остаётся только то, что о другом.
  const answers = kept !== '' && (o.change ? turn.asksBesides : turn.asksInfo || (!turn.own && /[\d₸]/.test(kept)))
  const kazakh = isKazakh(reply) || isKazakh(recentWords(o.words))
  const text = claims.length > 0 && o.enough(kept) ? kept
    : kazakh ? (answers && turn.asksInfo && !o.failed ? kept : honest)
      // Обещания не было, но о заявке ни слова: ответ на вопрос клиента (цена, адрес) остаётся.
      : (claims.length > 0 ? kept && !CHEER.test(kept) : answers) ? `${kept} ${honest}` : honest

  // Телефон салона, который модель назвала, мог уйти вместе с ложной фразой.
  const phone = o.said.flatMap(writtenPhones).find(p => writtenPhones(o.context).some(known => samePhone(known, p)))
  if (!phone || writtenPhones(text).some(p => samePhone(p, phone))) return text
  return `${text} ${text !== honest && kazakh ? `☎ ${phone}` : salonPhoneLine(lang, phone)}`
}

// ── одна и та же ли это запись ──

const str = (v: unknown) => (typeof v === 'string' ? plain(v.trim()) : '')
interface Asked { service: string; date: string; time: string; name: string }
const askedIn = (i: BookingToolInput): Asked => ({ service: str(i.service_name), date: str(i.requested_date), time: str(i.requested_time), name: str(i.customer_name) })
const askedBy = (f: BookingFact): Asked => ({ service: plain(f.service), date: almatyDay(new Date(f.startsAt).getTime()), time: almatyHm(f.startsAt), name: plain(f.customerName ?? '') })
// Не названное не мешает: повтор «с недостающим» это та же заявка, а другое время, услуга или имя уже нет.
const sameRequest = (a: Asked, b: Asked) =>
  (!a.service || !b.service || mentionsService(a.service, b.service) || mentionsService(b.service, a.service))
  && (!a.date || !b.date || a.date === b.date) && (!a.time || !b.time || a.time === b.time)
  && (!a.name || !b.name || a.name.slice(0, 3) === b.name.slice(0, 3))
// Модель назвала день или время, которых клиент не говорил, получила отказ и в том же ходе исправилась.
const corrected = (f: FailedCall, fact: BookingFact): boolean => {
  const wrong = f.outcome.missing ?? []
  const asked = askedIn(f.input)
  return sameRequest({ ...asked, date: wrong.includes('requested_date') ? '' : asked.date, time: wrong.includes('requested_time') ? '' : asked.time }, askedBy(fact))
}
const sameRow = (a: BookingFact, b: BookingFact) =>
  new Date(a.startsAt).getTime() === new Date(b.startsAt).getTime() && plain(a.service) === plain(b.service) && plain(a.customerName ?? '').trim() === plain(b.customerName ?? '').trim()

export async function runBookingDialog(o: {
  tool: BookingTool
  facts: BookingFacts
  words: DialogWords
  // Описание салона из промпта: по нему видно, что номер в ответе это телефон салона.
  context: string
  baseMessages: Anthropic.MessageParam[]
  ask: (messages: Anthropic.MessageParam[], choice: 'auto' | 'force' | 'none') => Promise<Anthropic.Message>
  parse: (raw: string) => ParsedReply
}): Promise<ParsedReply> {
  const { words } = o
  const facts: BookingFacts = { ...o.facts, rows: [...o.facts.rows] }
  let turn = readTurn(words, facts)
  const before = activeRows(facts)
  const messages = [...o.baseMessages]
  const created: BookingFact[] = []
  // Строка появилась в этот ход, а не нашлась прежняя.
  let isNew = false
  // Модель хотела оформить новую заявку вместо переноса прежней.
  let moveTried = false
  let failed: FailedCall[] = []
  let toolCalls = 0
  let calls = 0
  let urgent = false
  let extracted: Record<string, string> | undefined
  let raw = ''
  const said: string[] = []

  const ask = (list: Anthropic.MessageParam[], choice: 'auto' | 'force' | 'none') => {
    calls++
    return o.ask(list, choice)
  }

  // Текст для клиента или null, если модель ничего не написала.
  const read = (message: Anthropic.Message | null): string | null => {
    const block = message?.content.find(b => b.type === 'text')
    if (!block || block.type !== 'text' || !block.text.trim()) return null
    const parsed = o.parse(block.text.trim())
    if (!parsed.replyText.trim()) return null
    raw = block.text.trim()
    said.push(parsed.replyText)
    urgent = urgent || parsed.urgent
    if (parsed.extractedFields) extracted = { ...extracted, ...parsed.extractedFields }
    return parsed.replyText
  }

  // Запоминает результат вызова. false: дальше звать инструмент незачем.
  const record = (input: BookingToolInput, outcome: BookingToolOutcome): boolean => {
    toolCalls++
    if (outcome.created) {
      const known = facts.rows.findIndex(r => sameRow(r, outcome.fact))
      if (known >= 0) facts.rows[known] = { ...facts.rows[known], ...outcome.fact }
      else {
        facts.rows.unshift(outcome.fact)
        isNew = true
      }
      if (!created.some(r => sameRow(r, outcome.fact))) created.push(outcome.fact)
      const once = asksOnce(words, facts.services)
      failed = failed.filter(f => !(sameRequest(askedIn(f.input), askedBy(outcome.fact)) || (once && corrected(f, outcome.fact))))
      return true
    }
    const now = askedIn(input)
    // Эта же запись уже есть: неудачный повтор ничего не меняет.
    if (created.some(r => sameRequest(now, askedBy(r)))) return true
    if (now.service && now.date && now.time && activeRows(facts).some(r => sameRequest(now, askedBy(r)))) return true
    const before = failed.find(f => sameRequest(askedIn(f.input), now))
    failed = [...failed.filter(f => f !== before), { input, outcome }]
    // Второй раз не хватает того же: третий вызов ничего не даст.
    return before?.outcome.message !== outcome.message
  }

  // Вторая запись из этого же сообщения, под которую строки всё ещё нет.
  const left = () => (isNew ? leftover(words.lines[words.lines.length - 1], facts, activeRows(facts), Date.now()) : null)
  const leftReady = () => {
    const l = left()
    return !!l && missingFromDialog(words, openFrom(l)).length === 0
  }
  const leftLine = () => {
    const l = left()
    return l ? [leftText(l).service, leftText(l).details, l.name].filter(Boolean).join(', ') : ''
  }
  // «Дану на маникюр в 16:00»: что это другой человек, а не перенос, видно по имени в вызове.
  const isSomeoneElse = (input: BookingToolInput): boolean => {
    const { name } = askedIn(input)
    return !!name && created.length === 0 && before.length > 0 && saidName(name, [currentText(words)]) !== '' && before.every(r => !!r.customerName && askedBy(r).name.slice(0, 3) !== name.slice(0, 3))
  }
  // Другое время для своей же записи: вторая заявка только запутает владельца.
  const isMove = (input: BookingToolInput): boolean => {
    if (turn.change) return !turn.separate
    const now = askedIn(input)
    if (turn.separate || !now.date || !now.time) return false
    return before.some(r => {
      const old = askedBy(r)
      return sameRequest({ ...now, date: '', time: '' }, old) && (now.date !== old.date || now.time !== old.time)
    }) && !before.some(r => sameRequest(now, askedBy(r)))
  }

  const runTools = async (first: Anthropic.Message): Promise<Anthropic.Message | null> => {
    let message = first
    while (message.stop_reason === 'tool_use') {
      const call = message.content.find(b => b.type === 'tool_use')
      if (!call || call.type !== 'tool_use') return message
      const input: BookingToolInput = unquoted(call.input ?? {})
      let outcome: BookingToolOutcome
      if (!turn.separate && isSomeoneElse(input)) turn = readTurn(words, o.facts, undefined, true)
      const move = isMove(input)
      if (move) {
        moveTried = true
        toolCalls++
      }
      try {
        outcome = move ? { created: false, outcome: 'not_created', reason: 'invalid', message: MOVE_MESSAGE } : await o.tool.execute(input, words)
      } catch (err) {
        log('booking tool executor failed', err)
        const error = 'Внутренняя ошибка, оформить заявку сейчас не получилось.'
        outcome = { created: false, outcome: 'not_created', error, reason: 'internal', message: failedMessage(error) }
      }
      const useful = !move && record(input, outcome)
      const { created: ok, outcome: name, ...rest } = outcome
      const explain = outcome.message + (ok && left() ? ` Но в этом же сообщении клиент просил ещё одну запись: ${leftLine()}. Она НЕ создана. ${leftReady() ? 'Вызови инструмент ещё раз для неё.' : 'Спроси недостающее.'}` : '')
      messages.push(
        { role: 'assistant', content: message.content },
        { role: 'user', content: [{ type: 'tool_result', tool_use_id: call.id, content: JSON.stringify({ created: ok, outcome: name, ...('fact' in rest ? {} : rest), message: explain }) }] },
      )
      // Что с заявкой, известно и без модели: ответит honestReply.
      if (calls >= MAX_MODEL_CALLS) return null
      try {
        message = await ask(messages, useful && calls < MAX_MODEL_CALLS - 1 ? 'auto' : 'none')
      } catch (err) {
        log('model failed after the booking tool', err)
        return null
      }
    }
    return message
  }

  // Просьба, под которую строки нет: неудачный вызов этого хода или новая просьба мимо инструмента.
  const openNow = (): { open: Mentions | null; pending: boolean } => {
    if (failed.length > 0) {
      const { service, date, time } = askedIn(failed[failed.length - 1].input)
      return { open: mentionsIn(`${service} ${date} ${time}`, facts, Date.now(), false), pending: true }
    }
    const open = isNew ? left() : moveTried ? null : turn.open
    return { open, pending: !!open }
  }
  const isMoving = () => turn.change || moveTried
  // Клиент записывался в этот ход, а заявки нет: ответ обязан это показать.
  const unfinished = () => failed.length > 0 || !!left() || (!isNew && !isMoving() && turn.step && (activeRows(facts).length === 0 || !!turn.open))
  const context = (text = ''): ClaimContext => {
    const { open, pending } = openNow()
    return {
      // «Ваша заявка передана. Как зовут сестру?»: о второй сказано, первая фраза о созданной.
      facts, open, newRequestOpen: pending && !(isNew && failed.length === 0 && left() && tellsLeft(text)), change: isMoving(), aboutBooking: toolCalls > 0 || turn.about || turn.change,
      strict: unfinished(), asked: turn.asked, client: clientTexts(words), openName: isNew ? left()?.name : turn.open?.left?.name,
    }
  }
  // О второй записи сказано отдельно: она не оформлена или о ней спрашивают.
  const tellsLeft = (text: string) => {
    const l = left()
    return !l || splitSentences(text).some(s => leavesOpen(s.text) && (l.services.some(x => mentionsService(s.text, x)) || (!!l.name && saidName(l.name, [s.text]) !== '') || (l.person && PERSON.test(plain(s.text))) || /втор|друг(?:ая|ую)|second|other|екінші/iu.test(s.text)))
  }
  const isVague = (text: string | null) => text !== null
    && (isMoving() ? !admitsNoChange(text) : asksState(turn, facts, isNew || failed.length > 0) ? hidesState(text, facts) : unfinished() && (!leavesOpen(text) || !tellsLeft(text)))
  const check = (text: string | null) => (text === null ? [] : findFalseClaims(text, context(text)))

  let reply = read(await runTools(await ask(messages, 'auto')))
  let claims = check(reply)

  // Инструмент не вызван, а день, время и контакты уже есть или модель что-то пообещала: заявка должна
  // появиться сейчас. Без дня и времени вызывать нечего, проверка ниже просто уберёт обещание. Отказ,
  // «подумаю» и просьба о переносе согласием не считаются, что бы модель ни написала.
  const asksOwnRow = turn.own && !turn.open && activeRows(facts).length > 0
  if (toolCalls === 0 && reply !== null && turn.slot && !turn.refuses && !turn.change && !asksOwnRow && !isChange(claims)) {
    // «Вы записаны», когда заявка ещё ждёт владельца: новую создавать не нужно.
    const confirmed = { ...facts, rows: facts.rows.map(r => (r.state === 'pending' ? { ...r, state: 'confirmed' as const } : r)) }
    const promised = findFalseClaims(reply, { ...context(), facts: confirmed }).length > 0
    const silent = isVague(reply) && (lastSaidPhone(clientTexts(words)) !== null || activeRows(facts).length > 0)
    if (promised || turn.contacts || silent) {
      console.error('generateAiReply: booking details are known but the tool was not called -- forcing the tool call')
      try {
        const forced = await runTools(await ask(messages, 'force'))
        if (toolCalls > 0) reply = read(forced)
      } catch (err) {
        log('forced booking tool call failed', err)
      }
      claims = check(reply)
    }
  }

  // Оформлена одна запись из двух, а для второй всё известно: модель зовёт инструмент ещё раз.
  if (reply !== null && failed.length === 0 && leftReady() && calls <= MAX_MODEL_CALLS - 2) {
    console.error('generateAiReply: one of two requested bookings is missing -- forcing the tool call')
    try {
      const had = toolCalls
      const forced = await runTools(await ask(messages, 'force'))
      if (toolCalls > had) reply = read(forced)
    } catch (err) {
      log('forced second booking failed', err)
    }
    claims = check(reply)
  }

  let change = isMoving() || isChange(claims)
  if (reply !== null && calls < MAX_MODEL_CALLS && (claims.length > 0 || isVague(reply))) {
    console.error('generateAiReply: reply claims a booking the database does not have -- asking to rewrite')
    try {
      const fixed = read(await ask([
        ...messages,
        { role: 'assistant', content: raw },
        { role: 'user', content: correctionPrompt(facts, [...new Set(claims.map(c => c.text))], failed, { change, open: openNow().pending, own: turn.own, left: leftLine() }) },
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

  const lang = fallbackLang(recentWords(words))
  const honest = (kept = '') => honestReply(lang, {
    facts, words, change, refuses: turn.refuses, open: isNew ? null : turn.open, failures: failed, created, left: left(), refused: saysRefusal(kept), told: created.length === 1 && tellsTruth(kept, context(kept)),
  })
  if (reply === null) {
    if (toolCalls === 0) throw new Error('AI reply generation returned no text')
    return { replyText: honest(), urgent, ...(extracted ? { extractedFields: extracted } : {}) }
  }
  if (claims.length > 0) console.error('generateAiReply: the model insists on a false booking claim -- removing it')
  // Вопрос о недостающем или отказ остался: добавлять нечего. Иначе клиенту нужна правда.
  const hasRow = created.length > 0 || (failed.length === 0 && !turn.open && activeRows(facts).length > 0)
  // Одна строка, и ответ о ней уже говорит: повторять то же словами кода незачем.
  const told = (kept: string) => created.length < 2 && failed.length === 0 && tellsTruth(kept, context(kept)) && tellsLeft(kept) && !(asksState(turn, facts, isNew) && hidesState(kept, facts))
  const busy = failed.some(f => f.outcome.reason === 'busy' || f.outcome.reason === 'closed' || f.outcome.reason === 'past')
  reply = settle({
    reply, claims, vague: isVague(reply), honest, lang, words, turn, change, failed: failed.length > 0, context: o.context,
    said: change ? said : said.slice(-1), enough: kept => (change ? admitsNoChange(kept) : hasRow ? told(kept) : asksForDetails(kept) || (busy && refusesWithOffer(kept))),
  })
  return { replyText: reply, urgent, ...(extracted ? { extractedFields: extracted } : {}) }
}

// «Я записана?» «Да!»: заявка ещё ждёт владельца или её нет вовсе, а ответ этого не говорит.
const asksState = (turn: Turn, facts: BookingFacts, changed: boolean) => turn.own && facts.loaded && !changed
function hidesState(text: string, facts: BookingFacts): boolean {
  const rows = activeRows(facts)
  if (rows.length === 0) return !deniesRow(text)
  return rows.every(r => r.state === 'pending') && !tellsPending(text)
}

/**
 * Агент салона отвечает там, где инструмента записи нет. facts: что по диалогу есть в базе. unavailable:
 * записать отсюда нельзя вовсе (комментарий, салон не загрузился), тогда спрашивать данные незачем.
 */
export function removeBookingPromises(reply: string, words: DialogWords, o: { facts?: BookingFacts; unavailable?: 'comment' | 'dm'; context?: string }): string {
  const facts = o.facts ?? NO_BOOKING_FACTS
  const turn = readTurn(words, facts)
  // Базу прочитали: ответ проверяется так же строго, как в живом канале.
  const strict = !!o.facts && turn.step && (activeRows(facts).length === 0 || !!turn.open)
  const claims = findFalseClaims(reply, { facts, aboutBooking: turn.about || turn.change, newRequestOpen: !!turn.open, open: turn.open, change: turn.change, strict, asked: turn.asked, client: clientTexts(words), openName: turn.open?.left?.name })
  const lang = fallbackLang(o.facts ? recentWords(words) : currentText(words))
  const change = turn.change || isChange(claims)
  // Строка есть или речь об отмене: базу прочитали, значит, правду сказать можно.
  const known = !!o.facts && (change || activeRows(facts).length > 0)
  // Контакты названы, а оформить нечем: просить их снова незачем.
  const honest = !known && (o.unavailable || turn.contacts) ? noToolReply(lang, o.unavailable ?? 'dm')
    : honestReply(lang, { facts, words, change, refuses: turn.refuses, open: turn.open })
  const vague = !!o.facts && !o.unavailable && (turn.change ? !admitsNoChange(reply) : asksState(turn, facts, false) ? hidesState(reply, facts) : strict && !leavesOpen(reply))
  return settle({
    reply, claims, vague, honest: () => honest, lang, words, turn, change, failed: false, context: o.context ?? '', said: [reply],
    enough: kept => (change ? admitsNoChange(kept) : !o.unavailable && asksForDetails(kept)),
  })
}
