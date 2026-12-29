import { almatyHm } from '@/lib/planner/bookingConflict'
import { quotable, type DialogExchange, type UnansweredEntry } from './dialogHistory'
import { activeRows, ADMITS, REQUESTS, type BookingFact, type BookingFacts } from './bookingClaims'
import { lastSaidPhone, saidAnyDay, saidAnyTime, type BookingField, type DialogWords } from './bookingGrounding'
import { phonesIn, plain } from './bookingTime'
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
  `${quotable(r.service)}, ${dayRu(r.startsAt)} (${WEEKDAY[local(r.startsAt).getUTCDay()]}), ${almatyHm(r.startsAt)}${r.master ? `, мастер ${quotable(r.master)}` : ''}${r.customerName ? `, на имя ${quotable(r.customerName)}` : ''}`

export function bookingFactsBlock(facts: BookingFacts): string {
  const head = '\n\nПРОВЕРЕНО ПО БАЗЕ, это важнее того, что написано в переписке.'
  if (!facts.loaded) return `${head} Узнать состояние заявок сейчас не удалось: не говори ни что заявка есть, ни что её нет.`
  if (facts.rows.length === 0) {
    return `${head} Заявок и записей из этого чата нет. Если выше клиенту уже сказали, что заявка создана или передана, это была ошибка: извинись и оформи её сейчас через инструмент. Если клиент записывался другим способом, здесь этого не видно, посоветуй уточнить в салоне.`
  }
  return `${head} Заявки и записи из этого чата:\n${facts.rows.map(r => `- ${describeRow(r)}: ${r.moved ? 'владелец изменил время, ' : ''}${STATE_RU[r.state]}.`).join('\n')}\nДругих нет. Для ещё одной записи нужен новый вызов инструмента.`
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

export function correctionPrompt(facts: BookingFacts, falseTexts: string[], last: BookingToolOutcome | null, aboutChange: boolean): string {
  const state = last && !last.created ? last.message
    : !facts.loaded ? 'Узнать состояние заявок сейчас не удалось: не говори ни что заявка есть, ни что её нет.'
    : facts.rows.length ? `В базе сейчас:\n${facts.rows.map(r => `- ${describeRow(r)}: ${STATE_RU[r.state]}.`).join('\n')}`
      : 'В базе НЕТ ни заявки, ни записи этого клиента.'
  return `Проверка перед отправкой: ответ клиенту НЕ ушёл, ${falseTexts.length ? `в нём неправда: ${falseTexts.map(t => `«${quotable(t)}»`).join('; ')}` : 'из него не видно, что заявка ещё не оформлена.'}\n${state}${aboutChange ? '\nПеренести или отменить запись ты не можешь и передать такую просьбу тоже: посоветуй связаться с салоном напрямую.' : ''}\nПерепиши ответ целиком на языке клиента и в том же формате (URGENT, REPLY и остальное). Оставь полезное, убери неправду, ничего не обещай за владельца, если заявки нет, и спроси недостающее. Об этой проверке не упоминай.`
}

// ── разговор ──

/** Переписка, которую видит модель, разложенная на слова клиента и всё, что ушло ему. */
export function dialogWords(incoming: string, history?: DialogExchange[], unanswered?: UnansweredEntry[]): DialogWords & { lastToClient: string } {
  const client: string[] = []
  const agent: string[] = []
  for (const e of history ?? []) {
    if ('lines' in e) for (const l of e.lines) (l.from === 'client' ? client : agent).push(l.text)
    else { client.push(e.incoming); agent.push(e.reply) }
  }
  for (const e of unanswered ?? []) {
    if (e.from === 'client') client.push(e.text)
    else if (e.from === 'other') agent.push(e.text)
  }
  return { client: [...client, incoming], agent, lastToClient: agent[agent.length - 1] ?? '' }
}

const BOOKING_WORDS = /запис|запиш|заявк|брон|жазыл|жазы[пң]|жаз[аы]|book|appointment|reserv/u
const ASKS_CONTACTS = /зовут|(?<!\p{L})(?:ваше\s+)?имя|телефон|номер|контакт|аты(?:ңыз|\s)|есім|нөмір|your\s+name|phone|number|contact/u
const ASKS_BACK = /\?|(?<!\p{L})(?:сколько|почему|какой|какая|какие|где|қанша|қайда|неге|how|what|where|why)(?!\p{L})/u
const DECLINES = /передума|(?<!\p{L})не\s+(?:надо|нужно|хочу|буду|смогу|стоит)|^\W*нет(?!\p{L})|в\s+другой\s+раз|керек\s+емес|never\s*mind|no\s+thank|changed\s+my\s+mind/u
const ASKS_OWN = /запис(?:ан|али)|(?<!\p{L})мо\p{L}{1,3}\s+(?:запис|заявк|брон)|(?:запис|заявк|брон)\p{L}*\s+(?:прин|оформ|созда|подтв|есть)|my\s+(?:booking|request|appointment|reservation)|am\s+i\s+(?:booked|scheduled)|жазылдым|жазылуым|өтінімім/u
const ANOTHER = /(?<!\p{L})(?:еще|также|тоже|втор\p{L}*|друг(?:ая|ую|ой)|тағы|another|also|second)(?!\p{L})/u

export const aboutBooking = (w: DialogWords) =>
  [...w.client.slice(-3), ...w.agent.slice(-2)].some(t => BOOKING_WORDS.test(plain(t)))

/** День и время в разговоре названы: принудительному вызову есть с чем работать. */
export const slotNamed = (w: DialogWords) => saidAnyDay(w) && saidAnyTime(w)

/**
 * Структурный признак, без списка обещаний: клиент только что ответил на просьбу о контактах (или сразу
 * дал телефон), день и время уже названы, значит заявке пора появиться, что бы модель ни написала.
 */
export function contactsJustGiven(w: DialogWords & { lastToClient: string }, facts: BookingFacts): boolean {
  const incoming = plain(w.client[w.client.length - 1])
  if (!slotNamed(w) || (DECLINES.test(incoming) && phonesIn(incoming).length === 0)) return false
  // Именно просьба: «владелец позвонит на ваш номер» и «спасибо» в ответ это не контакты.
  const asked = plain(w.lastToClient).split(/(?<=[.!?…])\s+|\n+/).some(s => ASKS_CONTACTS.test(s) && REQUESTS.test(s))
  if (asked) return incoming.length <= 200 && !(ASKS_BACK.test(incoming) && phonesIn(incoming).length === 0)
  return phonesIn(incoming).length > 0 && aboutBooking(w) && activeRows(facts).length === 0
}

/** Клиент двигает запись (дал контакты, назвал день или время) или спрашивает о своей: ответ должен быть ясным. */
export function bookingStep(w: DialogWords & { lastToClient: string }, facts: BookingFacts): boolean {
  const incoming = plain(w.client[w.client.length - 1])
  const only = { client: [incoming], agent: [] }
  return contactsJustGiven(w, facts) || ASKS_OWN.test(incoming)
    || (aboutBooking(w) && (saidAnyDay(only) || saidAnyTime(only)) && !ASKS_BACK.test(incoming) && !DECLINES.test(incoming))
}

/** В новом сообщении клиент просит ещё одну запись, хотя одна уже есть. */
export const asksAnother = (w: DialogWords) => {
  const incoming = plain(w.client[w.client.length - 1])
  return ANOTHER.test(incoming) && (BOOKING_WORDS.test(incoming) || saidAnyTime({ client: [incoming], agent: [] }))
}

// ── запасные слова клиенту ──
// Казахского варианта пока нет: он ждёт вычитки основателя, до неё уходит русский.

export type FallbackLang = 'ru' | 'en'
export function fallbackLang(incoming: string): FallbackLang {
  const letters = incoming.match(/\p{L}/gu) ?? []
  return letters.length > 0 && letters.filter(c => /[a-z]/i.test(c)).length > letters.length / 2 ? 'en' : 'ru'
}

const ASK: Record<FallbackLang, Record<BookingField, string>> = {
  ru: { service_name: 'услугу', requested_date: 'дату', requested_time: 'время', customer_name: 'ваше имя', customer_phone: 'номер телефона' },
  en: { service_name: 'the service', requested_date: 'the date', requested_time: 'the time', customer_name: 'your name', customer_phone: 'your phone number' },
}
const list = (items: string[], and: string) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} ${and} ${items[items.length - 1]}`)

function missingFromDialog(w: DialogWords): BookingField[] {
  return [
    ...(saidAnyDay(w) ? [] : ['requested_date' as const]), ...(saidAnyTime(w) ? [] : ['requested_time' as const]),
    'customer_name', ...(lastSaidPhone(w.client) ? [] : ['customer_phone' as const]),
  ]
}

/** Правда о заявке словами кода. Не проходит через модель, поэтому верна всегда. */
export function honestReply(lang: FallbackLang, o: { facts: BookingFacts; last: BookingToolOutcome | null; words: DialogWords; aboutChange: boolean }): string {
  const ru = lang === 'ru'
  if (o.aboutChange) {
    return ru ? 'Перенести или отменить запись я сам не могу. Пожалуйста, свяжитесь с салоном напрямую.'
      : "I can't move or cancel a booking myself. Please contact the salon directly."
  }
  if (o.last && !o.last.created) {
    if (o.last.missing?.length) {
      const fields = list(o.last.missing.map(f => ASK[lang][f]), ru ? 'и' : 'and')
      return ru ? `Заявка ещё не оформлена. Напишите, пожалуйста, ${fields}.` : `Your request is not ready yet. Please send me ${fields}.`
    }
    if (o.last.reason === 'busy') return ru ? 'К сожалению, это время занято. Какое другое время вам подойдёт?' : 'Unfortunately, this time is taken. What other time works for you?'
    if (o.last.reason === 'past') return ru ? 'Это время уже прошло. На какой день и время вам удобно?' : 'That time has already passed. What day and time work for you?'
    return ru ? 'Оформить заявку сейчас не получилось. Напишите, пожалуйста, ещё раз через пару минут.' : "I couldn't submit your request just now. Please write again in a couple of minutes."
  }
  if (!o.facts.loaded) {
    return ru ? 'Проверить заявку сейчас не получилось. Напишите, пожалуйста, ещё раз через пару минут.' : "I couldn't check your request just now. Please write again in a couple of minutes."
  }
  const active = activeRows(o.facts)
  if (active.length) {
    return active.map(r => {
      const d = local(r.startsAt)
      const when = ru ? `${dayRu(r.startsAt)} в ${almatyHm(r.startsAt)}` : `${MONTH_EN[d.getUTCMonth()]} ${d.getUTCDate()} at ${almatyHm(r.startsAt)}`
      if (r.state === 'confirmed') return ru ? `Запись подтверждена: ${r.service}, ${when}.` : `Your booking is confirmed: ${r.service}, ${when}.`
      return ru ? `Ваша заявка передана владельцу: ${r.service}, ${when}. Запись станет действительной, когда он её подтвердит.`
        : `Your request has been sent to the owner: ${r.service}, ${when}. The booking is valid once the owner confirms it.`
    }).join(' ')
  }
  const fields = list(missingFromDialog(o.words).map(f => ASK[lang][f]), ru ? 'и' : 'and')
  return ru ? `Заявка ещё не оформлена. Напишите, пожалуйста, ${fields}.` : `Your request is not ready yet. Please send me ${fields}.`
}

/** Ответ спрашивает то, чего не хватает для заявки. */
export const asksForDetails = (reply: string) =>
  reply.includes('?') && (ASKS_CONTACTS.test(plain(reply)) || /услуг|врем|(?<!\p{L})(?:день|дат[ау]|час)|қызмет|уақыт|күн|service|time|day|date/u.test(plain(reply)))

/**
 * Из ответа видно, что дело не закончено: в нём вопрос, просьба или отказ. Нужно там, где заявку
 * оформить не вышло: «Супер, до связи!» не ложь по словам, но клиент решит, что он записан.
 */
export const leavesOpen = (reply: string) => REQUESTS.test(plain(reply)) || ADMITS.test(plain(reply))

/** Там, где записать нельзя вовсе. */
export function noToolReply(lang: FallbackLang, source: 'comment' | 'dm'): string {
  if (source === 'comment') return lang === 'en' ? 'To book, please message us directly.' : 'Чтобы записаться, напишите нам, пожалуйста, в личные сообщения.'
  return lang === 'en' ? "I can't take a booking right now. Please write again in a few minutes." : 'Оформить запись сейчас не получается. Напишите, пожалуйста, ещё раз через несколько минут.'
}

/** Модель не ответила вовсе. О записи ни слова: что с ней, в этот момент неизвестно. */
export const modelDownReply = (incoming: string) => (fallbackLang(incoming) === 'en'
  ? "Sorry, I couldn't reply just now. Please write again in a couple of minutes."
  : 'Извините, сейчас не получилось ответить. Напишите, пожалуйста, ещё раз через пару минут.')
