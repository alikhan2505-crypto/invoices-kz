import { almatyHm } from '@/lib/planner/bookingConflict'
import { quotable, type DialogExchange, type SaidLine, type UnansweredEntry } from './dialogHistory'
import { activeRows, ADMITS, ADVISES, asksForDetails, type BookingFact, type BookingFacts } from './bookingClaims'
import { clientTexts, mentionsService, type BookingField, type DialogLine, type DialogWords } from './bookingGrounding'
import { missingFromDialog, type OpenRequest } from './bookingTurn'
import { foldRe, plain } from './bookingTime'
import { splitSentences } from './sentences'
import type { BookingToolInput } from './bookingDrafts'

// Запись через агента салона: что модель узнаёт из базы, когда инструмент вызывается принудительно и
// что говорит клиенту код, если модель не справилась. Чистые функции; порядок вызовов в generateAiReply.

export type BookingToolOutcome =
  | { created: true; outcome: 'created'; draftId: string | null; fact: BookingFact; message: string }
  | { created: false; outcome: 'not_created'; missing?: BookingField[]; error?: string; reason?: 'busy' | 'past' | 'invalid' | 'internal'; message: string }

export interface BookingTool {
  execute: (input: BookingToolInput, words: DialogWords) => Promise<BookingToolOutcome>
  loadFacts: () => Promise<BookingFacts>
}

const WEEKDAY = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']
const MONTH = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const local = (startsAt: string) => new Date(new Date(startsAt).getTime() + 5 * 3_600_000)
const dayRu = (startsAt: string) => `${local(startsAt).getUTCDate()} ${MONTH[local(startsAt).getUTCMonth()]}`

// ── что видит модель ──

const FIELD_RU: Record<BookingField, string> = {
  service_name: 'услуга', requested_date: 'дата', requested_time: 'время', customer_name: 'имя', customer_phone: 'номер телефона',
}

const STATE_RU: Record<BookingFact['state'], string> = {
  pending: 'заявка создана и ждёт подтверждения владельца, запись ещё НЕ подтверждена',
  confirmed: 'запись подтверждена владельцем',
  rejected: 'заявка отклонена владельцем, записи нет',
  cancelled: 'запись отменена владельцем, записи нет',
}

const describeRow = (r: BookingFact) =>
  `${quotable(r.service)}, ${dayRu(r.startsAt)} (${WEEKDAY[local(r.startsAt).getUTCDay()]}), ${almatyHm(r.startsAt)}${r.master ? `, мастер ${quotable(r.master)}` : ''}${r.customerName ? `, на имя ${quotable(r.customerName)}` : ''}${new Date(r.startsAt).getTime() < Date.now() ? ' (это время уже прошло)' : ''}`

// canBook: false там, где инструмента нет («Другой вариант», салон не загрузился).
export function bookingFactsBlock(facts: BookingFacts, canBook = true): string {
  const head = '\n\nПРОВЕРЕНО ПО БАЗЕ, это важнее того, что написано в переписке.'
  if (!facts.loaded) return `${head} Узнать состояние заявок сейчас не удалось: не говори ни что заявка есть, ни что её нет.`
  if (facts.rows.length === 0) {
    return `${head} Заявок и записей из этого чата нет. Если выше клиенту уже сказали, что заявка создана или передана, это была ошибка: извинись${canBook ? ' и оформи её сейчас через инструмент' : ''}. Если клиент записывался другим способом, здесь этого не видно, посоветуй уточнить в салоне.`
  }
  return `${head} Заявки и записи из этого чата:\n${facts.rows.map(r => `- ${describeRow(r)}: ${r.moved ? 'владелец изменил время, ' : ''}${STATE_RU[r.state]}.`).join('\n')}\nДругих нет.${canBook ? ' Для ещё одной записи нужен новый вызов инструмента.' : ''}`
}

export const BOOKING_TOOL_LINE = `\n\nЕсли клиент назвал конкретную услугу и удобные дату и время, вызови инструмент create_booking_draft сразу с тем, что уже известно: не выспрашивай имя и телефон по одному перед вызовом, инструмент сам вернёт, чего не хватает. Передавай только то, что клиент сам написал или с чем согласился; чего он не называл, не заполняй. Когда недостающее пришло следующим сообщением, вызови инструмент ещё раз со всеми данными. Заявка появляется ТОЛЬКО от вызова инструмента с результатом created: true, твои слова её не создают и владелец их не увидит. created: true: скажи, что заявка передана владельцу и он её подтвердит, но не пиши, что клиент уже «записан» или запись подтверждена. created: false: заявки НЕТ, не говори, что она создана, оформлена, принята или передана и что владелец её подтвердит или свяжется; по полю missing спроси недостающее, по полю error объясни причину и предложи другой вариант. Перенести или отменить запись ты не можешь, инструмента для этого нет: не говори, что перенёс, отменил или передашь такую просьбу, а честно скажи об этом и посоветуй связаться с салоном напрямую (назови телефон салона, если он есть в описании выше).`

export const NO_BOOKING_HERE_LINE = '\n\nЗаписать клиента отсюда ты не можешь: не говори, что записал его, создал или передал заявку.'

export const createdMessage = (fact: BookingFact) =>
  `Заявка СОЗДАНА и передана владельцу на подтверждение: ${describeRow(fact)}. Запись ещё не подтверждена.`

export function missingMessage(missing: BookingField[], services: string[]): string {
  const hints: string[] = []
  if (missing.includes('service_name') && services.length) hints.push(` Назови услугу точно как в списке (${services.join(', ')}).`)
  if (missing.includes('requested_date') || missing.includes('requested_time')) hints.push(' Предлагая день и время, назови их цифрами (например, 30 декабря в 15:00) и дождись согласия.')
  return `Заявка НЕ создана. Клиент ещё не назвал: ${missing.map(f => FIELD_RU[f]).join(', ')}. Спроси это.${hints.join('')} Не говори, что заявка создана или передана.`
}

export const failedMessage = (error: string) => `Заявка НЕ создана. ${error} Не говори, что она создана или передана.`

// Вызов инструмента, после которого заявки нет, и что в нём передавала модель.
export interface FailedCall { input: BookingToolInput; outcome: Extract<BookingToolOutcome, { created: false }> }

export function correctionPrompt(facts: BookingFacts, falseTexts: string[], failures: FailedCall[], turn: { change: boolean; open: boolean }): string {
  const rows = facts.rows.length ? `В базе сейчас:\n${facts.rows.map(r => `- ${describeRow(r)}: ${STATE_RU[r.state]}.`).join('\n')}` : ''
  const state = [
    !facts.loaded && failures.length === 0 ? 'Узнать состояние заявок сейчас не удалось: не говори ни что заявка есть, ни что её нет.' : rows,
    ...failures.map(f => f.outcome.message),
    failures.length === 0 && turn.open && rows ? 'Новая просьба клиента НЕ оформлена, прежняя заявка к ней не относится.' : '',
    facts.loaded && !rows && failures.length === 0 ? 'В базе НЕТ ни заявки, ни записи этого клиента.' : '',
  ].filter(Boolean).join('\n')
  const wrong = falseTexts.length ? `в нём неправда: ${falseTexts.map(t => `«${quotable(t)}»`).join('; ')}`
    : turn.change ? 'из него не видно, что ты не можешь перенести или отменить запись.' : 'из него не видно, что заявка ещё не оформлена.'
  return `Проверка перед отправкой: ответ клиенту НЕ ушёл, ${wrong}\n${state}${turn.change ? '\nПеренести или отменить запись ты не можешь и передать такую просьбу тоже: посоветуй связаться с салоном напрямую.' : ''}\nПерепиши ответ целиком на языке клиента и в том же формате (URGENT, REPLY и остальное). Оставь полезное, убери неправду, ничего не обещай за владельца, если заявки нет, и спроси недостающее. Об этой проверке не упоминай.`
}

// ── разговор ──

/** Переписка, которую видит модель, по порядку. said: она же с временем сообщений (живые каналы). */
export function dialogWords(incoming: string, history?: DialogExchange[], unanswered?: UnansweredEntry[], said?: SaidLine[]): DialogWords {
  const side = (from: string): DialogLine['from'] => (from === 'client' ? 'client' : 'agent')
  const lines: DialogLine[] = said ? said.map(l => ({ from: side(l.from), text: l.text, at: l.at })) : [
    ...(history ?? []).flatMap((e): DialogLine[] => ('lines' in e ? e.lines.map(l => ({ from: side(l.from), text: l.text }))
      : [{ from: 'client', text: e.incoming }, { from: 'agent', text: e.reply }])),
    ...(unanswered ?? []).filter(e => e.from !== 'in_progress').map(e => ({ from: side(e.from), text: e.text })),
  ]
  return { lines: [...lines, { from: 'client', text: incoming, at: Date.now() }] }
}

// ── запасные слова клиенту ──
// Казахского варианта пока нет: он ждёт вычитки основателя, до неё уходит русский.

export type FallbackLang = 'ru' | 'en'
export function fallbackLang(incoming: string): FallbackLang {
  const letters = incoming.match(/\p{L}/gu) ?? []
  return letters.length > 0 && letters.filter(c => /[a-z]/i.test(c)).length > letters.length / 2 ? 'en' : 'ru'
}

export const salonPhoneLine = (lang: FallbackLang, phone: string) => (lang === 'en' ? `Salon phone: ${phone}.` : `Телефон салона: ${phone}.`)

const ASK: Record<FallbackLang, Record<BookingField, string>> = {
  ru: { service_name: 'услугу', requested_date: 'дату', requested_time: 'время', customer_name: 'ваше имя', customer_phone: 'номер телефона' },
  en: { service_name: 'the service', requested_date: 'the date', requested_time: 'the time', customer_name: 'your name', customer_phone: 'your phone number' },
}
const list = (items: string[], and: string) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`)

// second: одна заявка уже есть, поэтому «заявка ещё не оформлена» без уточнения прочтут про неё.
function notReady(lang: FallbackLang, missing: BookingField[], service: string | undefined, second: boolean): string {
  const ru = lang === 'ru'
  const names = second ? { ...ASK[lang], customer_name: ru ? 'имя' : 'the name' } : ASK[lang]
  const fields = list(missing.map(f => names[f]), ru ? 'и' : 'and')
  if (ru) return `${!second ? 'Заявка' : service ? `Заявка на услугу «${service}»` : 'Вторая заявка'} ещё не оформлена. Напишите, пожалуйста, ${fields}.`
  return `${!second ? 'Your request' : service ? `Your request for ${service}` : 'Your other request'} is not ready yet. Please send me ${fields}.`
}

interface Known { facts: BookingFacts; words: DialogWords; open?: OpenRequest | null }

// Чего правда не хватает. Модель могла не передать то, что клиент уже назвал: спрашивать это снова нельзя.
function stillMissing(f: FailedCall, { facts, words, open }: Known): BookingField[] {
  // Названные день и время уже заняты созданной заявкой: чьи они, код не знает.
  if (activeRows(facts).length > 0 && !open) return f.outcome.missing ?? []
  const dialog = missingFromDialog(words, open ?? null)
  const service = open ? open.services.length > 0 : clientTexts(words).some(t => facts.services.some(s => mentionsService(t, s)))
  return (f.outcome.missing ?? []).filter(field => f.input[field] || field === 'customer_name' || (field === 'service_name' ? !service : dialog.includes(field)))
}

function failureText(lang: FallbackLang, f: FailedCall, known: Known): string {
  const ru = lang === 'ru'
  const { reason } = f.outcome
  const missing = stillMissing(f, known)
  if (missing.length) {
    return notReady(lang, missing, known.facts.services.find(s => s === f.input.service_name) ?? known.open?.services[0], activeRows(known.facts).length > 0)
  }
  if (reason === 'busy') return ru ? 'К сожалению, это время занято. Какое другое время вам подойдёт?' : 'Unfortunately, this time is taken. What other time works for you?'
  if (reason === 'past') return ru ? 'Это время уже прошло. На какой день и время вам удобно?' : 'That time has already passed. What day and time work for you?'
  return ru ? 'Оформить заявку сейчас не получилось. Напишите, пожалуйста, ещё раз через пару минут.' : "I couldn't submit your request just now. Please write again in a couple of minutes."
}

function rowText(lang: FallbackLang, r: BookingFact): string {
  const ru = lang === 'ru'
  const d = local(r.startsAt)
  const when = ru ? `${dayRu(r.startsAt)} в ${almatyHm(r.startsAt)}` : `${MONTH_EN[d.getUTCMonth()]} ${d.getUTCDate()} at ${almatyHm(r.startsAt)}`
  if (r.state === 'confirmed') return ru ? `Запись подтверждена: ${r.service}, ${when}.` : `Your booking is confirmed: ${r.service}, ${when}.`
  return ru ? `Ваша заявка передана владельцу: ${r.service}, ${when}. Запись станет действительной, когда он её подтвердит.`
    : `Your request has been sent to the owner: ${r.service}, ${when}. The booking is valid once the owner confirms it.`
}

/** Правда о заявке словами кода. Не проходит через модель, поэтому верна всегда. created: созданные в этот ход. */
export function honestReply(lang: FallbackLang, o: {
  facts: BookingFacts
  words: DialogWords
  change?: boolean
  // Отказался или передумал.
  refuses?: boolean
  open?: OpenRequest | null
  failures?: FailedCall[]
  created?: BookingFact[]
}): string {
  const ru = lang === 'ru'
  const active = activeRows(o.facts)
  const { failures = [], created = [] } = o
  if (o.change) {
    if (o.facts.loaded && active.length === 0) {
      return ru ? 'В этом чате ваших заявок нет, отменять или переносить нечего. Если вы записывались другим способом, свяжитесь, пожалуйста, с салоном напрямую.'
        : 'There are no requests from you in this chat, so there is nothing to move or cancel. If you booked another way, please contact the salon directly.'
    }
    return ru ? 'Перенести или отменить запись я сам не могу. Пожалуйста, свяжитесь с салоном напрямую.'
      : "I can't move or cancel a booking myself. Please contact the salon directly."
  }
  if (o.refuses && active.length === 0) {
    return ru ? 'Хорошо, заявку не оформляю. Если захотите записаться, напишите.' : "Okay, I won't submit a request. If you'd like to book later, just write to me."
  }
  if (failures.length || created.length) {
    return [...created.map(r => rowText(lang, r)), ...new Set(failures.map(f => failureText(lang, f, o)))].join(' ')
  }
  if (!o.facts.loaded) {
    return ru ? 'Проверить заявку сейчас не получилось. Напишите, пожалуйста, ещё раз через пару минут.' : "I couldn't check your request just now. Please write again in a couple of minutes."
  }
  if (active.length && !o.open) return active.map(r => rowText(lang, r)).join(' ')
  return notReady(lang, missingFromDialog(o.words, o.open ?? null), o.open?.services[0], active.length > 0)
}

// «Больше ничего не нужно» это не просьба.
const NOTHING_NEEDED = /(?<!\p{L})(?:не|ничего)\s+(?:\p{L}+\s+)?(?:нужн|понадоб)\p{L}*/gu
const OFFERS = foldRe(/подойд|подход|удобн|устро|запис|запиш|хотите|верно|услов|(?<!\p{L})(?:или|как(?:ой|ая|ую|ое)|әлде|or|which)(?!\p{L})|suit|work|would\s+you|ыңғайлы|қай|жаз/u)
/**
 * Из ответа видно, что дело не закончено: в нём вопрос о записи, просьба или отказ. Нужно там, где заявку
 * оформить не вышло: «Супер, до связи!» не ложь по словам, но клиент решит, что он записан.
 */
export function leavesOpen(reply: string): boolean {
  const t = plain(reply).replace(NOTHING_NEEDED, ' ')
  return asksForDetails(reply) || ADMITS.test(t) || (t.includes('?') && OFFERS.test(t))
}

const REFUSES_CHANGE = foldRe(/(?<!\p{L})не\s+(?:могу|можем|умею|получится|в\s+силах)|невозможно|can't|cannot|can\s+not|unable|алма(?:ймын|ймыз)|мүмкін\s+емес/u)
const ABOUT_CHANGE = foldRe(/отмен|перен(?:ос|ест)|какую\s+запис|cancel|move|reschedul|ауыстыр|бас\s+тарт/u)
/** Клиент просил перенести или отменить: из ответа видно, что агент этого не сделал. */
export const admitsNoChange = (reply: string) =>
  REFUSES_CHANGE.test(plain(reply)) || ADVISES.test(plain(reply)) || splitSentences(plain(reply)).some(s => s.text.includes('?') && ABOUT_CHANGE.test(s.text))

/** Там, где записать нельзя вовсе. */
export function noToolReply(lang: FallbackLang, source: 'comment' | 'dm'): string {
  if (source === 'comment') return lang === 'en' ? 'To book, please message us directly.' : 'Чтобы записаться, напишите нам, пожалуйста, в личные сообщения.'
  return lang === 'en' ? "I can't take a booking right now. Please write again in a few minutes." : 'Оформить запись сейчас не получается. Напишите, пожалуйста, ещё раз через несколько минут.'
}

/** Модель не ответила вовсе. О записи ни слова: что с ней, в этот момент неизвестно. */
export const modelDownReply = (incoming: string) => (fallbackLang(incoming) === 'en'
  ? "Sorry, I couldn't reply just now. Please write again in a couple of minutes."
  : 'Извините, сейчас не получилось ответить. Напишите, пожалуйста, ещё раз через пару минут.')
