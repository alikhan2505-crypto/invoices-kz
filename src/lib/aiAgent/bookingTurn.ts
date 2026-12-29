import { activeRows, matching, type BookingFact, type BookingFacts, type Mentions } from './bookingClaims'
import {
  agreedDays, agreedTimes, asksBack, BOOK_VERB, clientTexts, currentText, INFO, lastSaidPhone, mentionsService, refuses, type DialogWords,
} from './bookingGrounding'
import { foldRe, mentionedDays, mentionedTimes, phonesIn, plain } from './bookingTime'
import { splitSentences } from './sentences'

// Что клиент делает этим сообщением: записывается, просит ещё одну запись, меняет прежнюю, отказывается
// или спрашивает о другом. Решается по тому, ЧТО названо (услуга, день, время, номер), а не по слову
// «запись»: «Хочу на маникюр завтра в 15:00» такая же просьба.

const BOOKING_WORDS = foldRe(/запис|запиш|заявк|брон|жазыл|жазы[пң]|жаз[аы]|book|appointment|reserv/u)
const ASKS_CONTACTS = foldRe(/зовут|обращаться|представ(?:ьтесь|иться)|(?<!\p{L})(?:ваше\s+)?имя|телефон|номер|контакт|аты(?:ңыз|\s)|есім|нөмір|your\s+name|phone|number|contact/u)
const ASKS_NAME = foldRe(/зовут|(?<!\p{L})имя|(?<!\p{L})аты(?:ңыз|\s)|есім|name/u)
const ASKING = foldRe(/\?|напиши|укажи|назови|подскажи|скажи|уточни|пришли|остав|сообщи|нужн|айтыңыз|жазыңыз|жіберіңіз|please|tell|send|need/u)
const ASKS_OWN = foldRe(/запис(?:ан|али)|(?<!\p{L})мо\p{L}{1,3}\s+(?:запис|заявк|брон)|(?:запис|заявк|брон)\p{L}*\s+(?:прин|оформ|созда|подтв|есть)|my\s+(?:booking|request|appointment|reservation)|am\s+i\s+(?:booked|scheduled)|жазылдым|жазылуым|өтінімім/u)
const WANTS = foldRe(/(?<!\p{L})(?:хочу|хотел\p{L}*|можно|можете|сможете|давайте|нужн\p{L}*|бола\s+ма|керек|want|like|could|can)(?!\p{L})/u)
const CONSENT = foldRe(/^[^\p{L}\d]*(?:да|ага|угу|ок|окей|okay|хорошо|конечно|верно|подходит|подойдет|устраивает|согласн\p{L}*|давайте|можно|именно|иә|ия|жарайды|болады|мақұл|дұрыс|yes|yeah|yep|sure|ok|correct|right)(?!\p{L})|(?:этот|тот|осы|same)\s+(?:же|нөмір|number)/u)
const SAME_SLOT = foldRe(/(?:то|это|туда)\s+же|(?<!\p{L})(?:тоже|вместе|бірге)(?!\p{L})|сол\s+уақыт|same\s+(?:time|day)/u)
const ANOTHER = foldRe(/(?<!\p{L})(?:еще|также|тоже|втор\p{L}*|друг(?:ая|ую|ой)|тағы|another|also|second)(?!\p{L})/u)
// Запись для другого человека: отдельная, даже если всё остальное совпало.
const PERSON = foldRe(/(?<!\p{L})(?:доч\p{L}*|муж(?:а|у|ем)?|жен[ауеы]|мам[ауеы]|пап[ауеы]|сестр\p{L}*|брат\p{L}*|сын\p{L}*|подруг\p{L}*|қызым\p{L}*|ұлым\p{L}*|анам\p{L}*|күйеуім\p{L}*|әпкем\p{L}*|(?:my\s+)?(?:daughter|son|husband|wife|mother|mom|sister|brother|friend))(?!\p{L})/u)
const NAMED_PERSON = /(?:[Зз]апиш\p{L}*|[Bb]ook)\s+(?:(?:еще|ещё|также|и|мою|моего|my)\s+)*(\p{Lu}\p{Ll}+)/u
const CHANGE = foldRe(/(?<!\p{L})(?:отмен(?:и|ите|ить|яю|яем|им)|перенес\p{L}*|перенест\p{L}*|переноси\p{L}*|перезапи\p{L}*|передвин\p{L}*|сдвин\p{L}*|поменя\p{L}*|измени\p{L}*|(?:снимите|уберите|удалите)|не\s+(?:приду|придем|смогу\s+при\p{L}*|получится\s+при\p{L}*)|бас\s+тарт\p{L}*|ауыстыр\p{L}*|өзгерт\p{L}*|болдырма\p{L}*|(?:келе|бара)\s+алмай\p{L}*|cancel|reschedule|(?:move|change|delete|remove)\s+(?:my|the|it)|can't\s+(?:come|make))(?!\p{L})/u)
const CANNOT_COME = foldRe(/(?<!\p{L})(?:не\s+(?:получится|получается|смогу|успе\p{L}*)|алмаймын)(?!\p{L})/u)
// «На час позже», «пораньше»: сдвигает прежнюю запись.
const SHIFTS = foldRe(/(?<!\p{L})(?:можно|давайте|хочу|приду|лучше|час\p{L}*|минут\p{L}*)\s+(?:\p{L}+\s+)?(?:позже|попозже|раньше|пораньше)|кешірек|ертерек|(?:hours?|minutes|bit)\s+(?:later|earlier)/u)
const INSTEAD = foldRe(/(?<!\p{L})(?:лучше|вместо|одан\s+да|дұрысы|instead|rather)(?!\p{L})/u)

/** Новая просьба, строки под которую в базе нет. another: сказано «ещё», «дочку». */
export interface OpenRequest extends Mentions { another: boolean; slot: boolean }

export interface Turn {
  about: boolean
  refuses: boolean
  // Спросил о другом (цена, адрес): ответ на это терять нельзя.
  asksInfo: boolean
  // Просит отменить или перенести: инструмента нет, ответ обязан это сказать.
  change: boolean
  open: OpenRequest | null
  // День и время названы: принудительному вызову есть с чем работать.
  slot: boolean
  // Только что дал контакты или согласился: заявке пора появиться, что бы модель ни написала.
  contacts: boolean
  // Клиент продвигает запись или спрашивает о своей: ответ обязан быть ясным.
  step: boolean
}

const readClient = (text: string, services: string[], at: number): Mentions => ({
  times: mentionedTimes(text, 'client'), days: mentionedDays(text, at), services: services.filter(s => mentionsService(text, s)),
})
const isEmpty = (m: Mentions) => m.times.length + m.days.length + m.services.length === 0

function otherPerson(text: string, rows: BookingFact[]): boolean {
  if (PERSON.test(plain(text))) return !rows.some(r => r.customerName && plain(text).includes(plain(r.customerName).slice(0, 4)))
  const name = text.match(NAMED_PERSON)?.[1]
  return !!name && !rows.some(r => r.customerName && plain(name).startsWith(plain(r.customerName).slice(0, 3)))
}

// Следующая реплика уточняет ту же просьбу: названное заново заменяет прежнее.
const addTo = (prev: OpenRequest | null, m: Mentions, another: boolean, slot: boolean): OpenRequest => ({
  times: m.times.length ? m.times : prev?.times ?? [], days: m.days.length ? m.days : prev?.days ?? [], services: m.services.length ? m.services : prev?.services ?? [],
  another: another || !!prev?.another, slot: slot || !!prev?.slot,
})

// Просьба открыта, пока под неё нет строки, даже если с неё прошло несколько реплик («ещё дочку» ходом
// раньше). Сообщения до создания последней заявки уже учтены ею. Без времени смотрим только новое.
function findOpen(w: DialogWords, facts: BookingFacts, rows: BookingFact[], now: number): { open: OpenRequest | null; lines: DialogWords } {
  const since = Math.max(...rows.map(r => (r.createdAt ? new Date(r.createdAt).getTime() : Infinity)))
  const last = w.lines.length - 1
  const lines = w.lines.filter((l, i) => i === last || (l.at !== undefined && l.at > since))
  let open: OpenRequest | null = null
  for (const l of lines) {
    if (l.from !== 'client') continue
    if (refuses(l.text)) { open = null; continue }
    const t = plain(l.text)
    const m = readClient(l.text, facts.services, l.at ?? now)
    const another = (ANOTHER.test(t) || otherPerson(l.text, rows)) && (BOOKING_WORDS.test(t) || BOOK_VERB.test(t) || !isEmpty(m))
    if (!another) {
      if (isEmpty(m)) continue
      if (matching(rows, m).length > 0) { open = null; continue }
      // «А сколько стоит педикюр?» ещё не просьба.
      if (INFO.test(t) && !BOOK_VERB.test(t)) continue
    }
    open = addTo(open, m, another, SAME_SLOT.test(t))
  }
  return { open, lines: { lines } }
}

const INTRODUCES = foldRe(/(?<!\p{L})(?:меня\s+зовут|зовут|мое\s+имя|имя|я|это|атым|есімім|my\s+name\s+is|i'm|i\s+am|name\s+is)[^\p{L}]+\p{L}{2,}/u)
const NOT_NAME = foldRe(/^(?:спасибо|привет|здравствуйте|хорошо|понятно|ясно|дорого|рахмет|сәлем|thanks|hello|hi)$/u)
function givesName(text: string, asked: boolean): boolean {
  const t = plain(text)
  if (INTRODUCES.test(t)) return true
  const words = t.replace(/[^\p{L}\s-]/gu, ' ').trim().split(/\s+/).filter(Boolean)
  return asked && words.length > 0 && words.length <= 3 && words.every(x => x.length > 1 && !NOT_NAME.test(x))
}

export function readTurn(w: DialogWords, facts: BookingFacts, now = Date.now()): Turn {
  const incoming = currentText(w)
  const t = plain(incoming)
  const phone = phonesIn(incoming).length > 0
  const said = readClient(incoming, facts.services, now)
  const rows = activeRows(facts, now)
  const back = asksBack(incoming)
  const refused = refuses(incoming)
  const agentLines = w.lines.filter(l => l.from === 'agent').map(l => l.text)
  const lastToClient = agentLines[agentLines.length - 1] ?? ''

  const recent = clientTexts(w).slice(-3)
  const heard = readClient(recent.join('\n'), facts.services, now)
  const recentPhone = recent.some(x => phonesIn(x).length > 0)
  const when = heard.times.length > 0 || heard.days.length > 0
  const about = [...recent, ...agentLines.slice(-2)].some(x => BOOKING_WORDS.test(plain(x)))
    || (heard.times.length > 0 && heard.days.length > 0) || ((when || recentPhone) && heard.services.length > 0) || (recentPhone && when)

  const found = rows.length ? findOpen(w, facts, rows, now) : { open: null, lines: w }
  let open = found.open
  const separate = !!open && (open.another || said.services.some(s => !rows.some(r => mentionsService(r.service, s))) || BOOK_VERB.test(t))
  const moves = rows.length > 0 && !!open && !separate && (said.times.length > 0 || said.days.length > 0) && (INSTEAD.test(t) || !back)
  const change = (CHANGE.test(t) && (rows.length > 0 || (BOOKING_WORDS.test(t) && !BOOK_VERB.test(t)))) || (rows.length > 0 && !separate && (CANNOT_COME.test(t) || SHIFTS.test(t))) || moves
  if (change && !separate) open = null

  // Для новой просьбы день и время прежней заявки не годятся.
  const scope = open ? found.lines : w
  const slot = (agreedDays(scope, now).length > 0 && agreedTimes(scope).length > 0) || !!open?.slot
  const waiting = rows.length === 0 || !!open
  const asking = splitSentences(plain(lastToClient)).filter(s => ASKING.test(s.text)).map(s => s.text)
  const askedContacts = asking.some(s => ASKS_CONTACTS.test(s))
  const contacts = slot && !refused && !change && (askedContacts
    ? (phone || (waiting && !back && (CONSENT.test(t) || givesName(incoming, asking.some(s => ASKS_NAME.test(s))))))
    : phone && about && waiting)

  const names = said.times.length > 0 || said.days.length > 0 || phone
  const asksOnly = back && !(BOOK_VERB.test(t) || (!INFO.test(t) && (said.services.length > 0 || WANTS.test(t))))
  const agreed = CONSENT.test(t) && slot && asking.some(s => s.includes('?') && (BOOKING_WORDS.test(s) || mentionedTimes(s, 'agent').length > 0))
  const step = !refused && !change && (contacts || ASKS_OWN.test(t) || agreed || (about && !asksOnly && (names || BOOK_VERB.test(t))))
  return { about, refuses: refused, asksInfo: INFO.test(t), change, open, slot, contacts, step }
}

/** Чего не хватает, если инструмент так и не был вызван. */
export function missingFromDialog(w: DialogWords, open: OpenRequest | null, now = Date.now()) {
  const day = open ? open.days.length > 0 || open.slot : agreedDays(w, now).length > 0
  const time = open ? open.times.length > 0 || open.slot : agreedTimes(w).length > 0
  return [
    ...(day ? [] : ['requested_date' as const]), ...(time ? [] : ['requested_time' as const]),
    'customer_name' as const, ...(lastSaidPhone(clientTexts(w)) ? [] : ['customer_phone' as const]),
  ]
}

const DETAILS = foldRe(/услуг|врем|(?<!\p{L})(?:день|дат[ау]|час)|қызмет|уақыт|күн|service|time|day|date/u)
/** Ответ спрашивает то, чего не хватает для заявки. */
export const asksForDetails = (reply: string) =>
  splitSentences(plain(reply)).some(s => ASKING.test(s.text) && (ASKS_CONTACTS.test(s.text) || DETAILS.test(s.text)))
