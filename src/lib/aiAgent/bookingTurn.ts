import { activeRows, ASKING, ASKS_CONTACTS, matching, type BookingFact, type BookingFacts, type Mentions } from './bookingClaims'
import {
  agreedDays, agreedTimes, asksBack, BOOK_VERB, booksPerson, booksSelf, clientTexts, currentText, INFO, lastSaidPhone, mastersIn, mentionsService, refuses, slotNamed, type BookingField, type DialogWords,
} from './bookingGrounding'
import { leftover, type Leftover } from './bookingLeftover'
import { almatyDay, foldRe, hintsMoreDays, mentionedDays, mentionedTimes, phonesIn, plain } from './bookingTime'
import { splitSentences } from './sentences'

// Что клиент делает этим сообщением: записывается, просит ещё одну запись, меняет прежнюю, отказывается
// или спрашивает о другом. Решается по тому, ЧТО названо (услуга, день, время, номер), а не по слову
// «запись»: «Хочу на маникюр завтра в 15:00» такая же просьба.

const BOOKING_WORDS = foldRe(/запис|запиш|заявк|брон|жазыл|жазы[пң]|жаз[аы]|book|appointment|reserv/u)
const ASKS_NAME = foldRe(/зовут|(?<!\p{L})имя|(?<!\p{L})аты(?:ңыз|\s)|есім|name/u)
const ASKS_OWN = foldRe(/запис(?:ан|али)|(?<!\p{L})мо\p{L}{1,3}\s+(?:запис|заявк|брон)|(?:запис|заявк|брон)\p{L}*\s+(?:прин|оформ|созда|подтв|есть)|my\s+(?:booking|request|appointment|reservation)|am\s+i\s+(?:booked|scheduled)|жазылдым|жазылуым|өтінімім/u)
const WANTS = foldRe(/(?<!\p{L})(?:хочу|хотел\p{L}*|можно|можете|сможете|давайте|нужн\p{L}*|бола\s+ма|керек|want|like|could|can)(?!\p{L})/u)
const DESIRES = foldRe(/(?<!\p{L})(?:хочу|хотел\p{L}*|нужн\p{L}*|керек|want|like)(?!\p{L})/u)
const ASKS_SLOT = foldRe(/^[^\p{L}]*(?:а\s+)?(?:есть|свободн\p{L}*)(?!\p{L})/u)
const CONSENT = foldRe(/^[^\p{L}\d]*(?:да|ага|угу|ок|окей|okay|хорошо|конечно|верно|подходит|подойдет|устраивает|согласн\p{L}*|давайте|можно|именно|иә|ия|жарайды|болады|мақұл|дұрыс|yes|yeah|yep|sure|ok|correct|right)(?!\p{L})|(?:этот|тот|осы|same)\s+(?:же|нөмір|number)/u)
const SAME_SLOT = foldRe(/(?:то|это|туда)\s+же|(?<!\p{L})(?:тоже|вместе|бірге)(?!\p{L})|сол\s+уақыт|same\s+(?:time|day)/u)
const ANOTHER = foldRe(/(?<!\p{L})(?:еще|также|тоже|втор\p{L}*|друг(?:ая|ую|ой)|тағы|another|also|second)(?!\p{L})/u)
const NAMED_PERSON = /(?:[Зз]апиш\p{L}*|[Bb]ook)\s+(?:(?:еще|ещё|также|и|мою|моего|my)\s+)*(\p{Lu}\p{Ll}+)|(?<!\p{L})[Ии]\s+(\p{Lu}\p{Ll}+[уюая])\s+(?:на|в|к|завтра|послезавтра|сегодня)(?!\p{L})/u
// ── просьба перенести или отменить ──
// «Не смогу так оплатить», «цвет потом можно поменять?», «отмена бесплатная?» это вопросы о другом: ответ
// на них нельзя менять на «перенести не могу».
const COME = 'прийти|приехать|подойти|подъехать|быть|попасть|успеть|явиться|добраться|дойти|доехать'
const MOVES = foldRe(/(?<!\p{L})(?:отмен(?:и|ите|ить|яю|яем|им)|перенес\p{L}*|перенест\p{L}*|переноси\p{L}*|перезапи\p{L}*|передвин\p{L}*|сдвин\p{L}*|не\s+(?:приду|придем|приеду|приедем)|бас\s+тарт\p{L}*|болдырма\p{L}*|(?:келе|бара)\s+алмай\p{L}*|алмаймын|cancel|reschedule|can't\s+(?:come|make))(?!\p{L})/u)
const EDITS = foldRe(/(?<!\p{L})(?:поменя\p{L}*|измени\p{L}*|ауыстыр\p{L}*|өзгерт\p{L}*|(?:move|change)\s+(?:my|the|it))(?!\p{L})/u)
const REMOVES = foldRe(/(?<!\p{L})(?:снимите|уберите|удалите|(?:delete|remove)\s+(?:my|the|it|me))(?!\p{L})/u)
const CANNOT_COME = new RegExp(`(?<!\\p{L})не\\s+(?:смогу|успе\\p{L}*|получ(?:ится|ается))(?!\\p{L})(?!\\s+(?:\\p{L}+\\s+)?(?!(?:${COME})(?!\\p{L}))\\p{L}+(?:ть|ти|чь)(?:ся)?(?!\\p{L}))`, 'u')
// «На час позже», «пораньше»: сдвигает прежнюю запись.
const SHIFTS = foldRe(/(?<!\p{L})(?:можно|давайте|хочу|лучше|приду|прийти|подойти|приехать)\s+(?:(?:мне|я|на|немного|чуть|приду|прийти|подойти|подъехать|приехать)\s+)*(?:позже|попозже|раньше|пораньше)(?!\p{L})|(?<!\p{L})(?:час|минут)\p{L}*\s+(?:позже|попозже|раньше|пораньше)|кешірек|ертерек|(?:hours?|minutes|bit)\s+(?:later|earlier)/u)
const VISIT = foldRe(/(?<!\p{L})(?:врем\p{L}*|дат[ауы]|день|мастер\p{L}*|визит\p{L}*|уақыт\p{L}*|күн\p{L}*|time|date|day|visit|прийти|приехать|подойти|быть)(?!\p{L})/u)
const POLICY = foldRe(/(?<!\p{L})(?:если|бесплатн\p{L}*|платн\p{L}*|штраф\p{L}*|за\s+сколько|до\s+(?:какого|скольки)|правил\p{L}*|услови\p{L}*|предупре\p{L}*|потом|free|fee|penalty|if|егер|тегін)(?!\p{L})/u)
const ENDS = /(?<!\p{L})не\s+\p{L}+[^\p{L}]*$/u

function changes(sentence: string): boolean {
  const t = plain(sentence)
  if (t.includes('?') && POLICY.test(t)) return false
  if (MOVES.test(t) || SHIFTS.test(t)) return true
  if (REMOVES.test(t)) return BOOKING_WORDS.test(t) || /(?<!\p{L})(?:меня|me)(?!\p{L})/u.test(t)
  const cannot = CANNOT_COME.test(t)
  return (cannot || EDITS.test(t)) && (BOOKING_WORDS.test(t) || VISIT.test(t) || mentionedDays(t).length > 0 || mentionedTimes(t, 'client').length > 0 || (cannot && t.split(',').some(p => ENDS.test(p))))
}
const INSTEAD = foldRe(/(?<!\p{L})(?:лучше|вместо|одан\s+да|дұрысы|instead|rather)(?!\p{L})/u)

// Жалоба, забытая вещь, сертификат, вчерашний визит: услуга и телефон названы, но это не запись.
const COMPLAINS = foldRe(/(?<!\p{L})(?:жалоб\p{L}*|пожалова\p{L}*|ужасн\p{L}*|испорт\p{L}*|возврат\p{L}*|верните|шағым\p{L}*|complain\p{L}*|refund)(?!\p{L})/u)
const OTHER_TOPIC = foldRe(/(?<!\p{L})(?:вчера|позавчера|забыл[аи]?(?!\s+(?:сказать|указать|написать|добавить|назвать|уточнить|имя|номер|телефон))|потерял[аи]?|сертификат\p{L}*|ваканси\p{L}*|резюме|был[аи]?\s+у\s+вас|кеше|ұмыт\p{L}*|yesterday|forgot(?!\s+to)|vacanc\p{L}*|certificate|voucher)(?!\p{L})/u)
function otherTopic(text: string, services: string[], at: number): boolean {
  const t = plain(text)
  if (BOOK_VERB.test(t)) return false
  const { times, days, services: named } = readClient(text, services, at)
  return COMPLAINS.test(t) || (OTHER_TOPIC.test(t) && days.length === 0 && times.length + named.length > 0)
}

/** Новая просьба, строки под которую в базе нет. another: сказано «ещё», «дочку». */
export interface OpenRequest extends Mentions {
  another: boolean
  slot: boolean
  // Осталась от сообщения с двумя записями: имя известно (или запись себе).
  left?: Pick<Leftover, 'name' | 'person'>
}

export interface Turn {
  about: boolean
  refuses: boolean
  // Спросил о другом (цена, адрес): ответ на это терять нельзя.
  asksInfo: boolean
  // Спросил, а не попросил: «Есть время в 15:00?». Тогда «есть!» это ответ.
  asked: boolean
  // Просит отменить или перенести: инструмента нет, ответ обязан это сказать.
  change: boolean
  // Вместе с этим спросил и о другом: ответ на вопрос остаётся.
  asksBesides: boolean
  // Просит именно ещё одну запись, а не другое время для прежней.
  separate: boolean
  // «Я записана?»: ответ обязан назвать настоящее состояние.
  own: boolean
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

function otherPerson(text: string, rows: BookingFact[], masters: string[] = []): boolean {
  if (booksPerson(text)) return !rows.some(r => r.customerName && plain(text).includes(plain(r.customerName).slice(0, 4)))
  const named = text.match(NAMED_PERSON)
  const name = named?.[1] ?? named?.[2]
  if (named?.[2] && mastersIn(named[2], masters).length > 0) return false
  return !!name && !rows.some(r => r.customerName && plain(name).startsWith(plain(r.customerName).slice(0, 3)))
}

// Следующая реплика уточняет ту же просьбу: названное заново заменяет прежнее.
const addTo = (prev: OpenRequest | null, m: Mentions, another: boolean, slot: boolean): OpenRequest => ({
  times: m.times.length ? m.times : prev?.times ?? [], days: m.days.length ? m.days : prev?.days ?? [], services: m.services.length ? m.services : prev?.services ?? [],
  another: another || !!prev?.another, slot: slot || !!prev?.slot, ...(prev?.left ? { left: prev.left } : {}),
})

export const openFrom = (left: Leftover): OpenRequest => ({ times: left.times, days: left.days, services: left.services, another: true, slot: false, left: { name: left.name, person: left.person } })

// Вторая запись из прежнего сообщения, которую так и не оформили. Дальше трёх реплик её не тянем.
function leftBefore(w: DialogWords, facts: BookingFacts, rows: BookingFact[], since: number, now: number): OpenRequest | null {
  const past = w.lines.slice(0, -1).filter(l => l.from === 'client' && l.at !== undefined)
  if (past.filter(l => l.at! > since).length > 2) return null
  const found = past.filter(l => l.at! <= since).slice(-3).map(l => leftover(l, facts, rows, now)).filter(l => l !== null)
  return found.length ? openFrom(found[found.length - 1]) : null
}

// Просьба открыта, пока под неё нет строки, даже если с неё прошло несколько реплик («ещё дочку» ходом
// раньше). Сообщения до создания последней заявки уже учтены ею. Без времени смотрим только новое.
function findOpen(w: DialogWords, facts: BookingFacts, rows: BookingFact[], now: number, someoneElse: boolean): { open: OpenRequest | null; lines: DialogWords } {
  const since = Math.max(...rows.map(r => (r.createdAt ? new Date(r.createdAt).getTime() : Infinity)))
  const last = w.lines.length - 1
  const lines = w.lines.filter((l, i) => i === last || (l.at !== undefined && l.at > since))
  let open: OpenRequest | null = leftBefore(w, facts, rows, since, now)
  let asked = ''
  for (const l of lines) {
    if (l.from !== 'client') { asked = l.text; continue }
    if (refuses(l.text)) { open = null; continue }
    if (otherTopic(l.text, facts.services, l.at ?? now)) continue
    const t = plain(l.text)
    const m = readClient(l.text, facts.services, l.at ?? now)
    const another = (ANOTHER.test(t) || otherPerson(l.text, rows, facts.masters) || (someoneElse && l === w.lines[last])) && (BOOKING_WORDS.test(t) || BOOK_VERB.test(t) || !isEmpty(m))
    if (open?.left?.person && !open.left.name && givesName(l.text, ASKS_NAME.test(plain(asked)))) open = { ...open, left: { ...open.left, name: l.text } }
    if (!another) {
      if (isEmpty(m)) continue
      if (!open?.left && matching(rows, m).length > 0) { open = null; continue }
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

/** someoneElse: в вызове инструмента названо имя другого человека («Дану на маникюр в 16:00»). */
export function readTurn(w: DialogWords, facts: BookingFacts, now = Date.now(), someoneElse = false): Turn {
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

  const found = rows.length ? findOpen(w, facts, rows, now, someoneElse) : { open: null, lines: w }
  let open = found.open
  const newService = said.services.some(s => !rows.some(r => mentionsService(r.service, s)))
  const asksChange = splitSentences(incoming).some(s => changes(s.text))
  // «Хочу на маникюр 15 января в 14:00», а есть запись на завтра: названо всё и другой день.
  const whole = DESIRES.test(t) && !asksChange && said.services.length > 0 && said.times.length > 0 && said.days.length > 0
    && !rows.some(r => said.days.some(d => d.includes(almatyDay(new Date(r.startsAt).getTime()))))
  // «Запишите меня лучше на 17:00» это другое время, а не вторая запись.
  const separate = !!open && (open.another || newService || ((BOOK_VERB.test(t) || whole) && !INSTEAD.test(t)))
  const parts = splitSentences(incoming).flatMap(s => s.text.split(/(?<=[,;])/))
  const moves = rows.length > 0 && !!open && !separate && (said.times.length > 0 || said.days.length > 0) && (INSTEAD.test(t) || !back)
  const change = (asksChange && (rows.length > 0 ? !separate || MOVES.test(t) : MOVES.test(t) && BOOKING_WORDS.test(t) && !BOOK_VERB.test(t))) || moves
  const asksBesides = parts.some(p => asksBack(p) && !changes(p) && !BOOKING_WORDS.test(plain(p)) && readClient(p, [], now).times.length === 0)
  if (change && !separate) open = null

  // Для новой просьбы день и время прежней заявки не годятся.
  const scope = open ? found.lines : w
  const slot = slotNamed(scope, now) || !!open?.slot || (!!open?.left && open.times.length > 0 && open.days.length > 0)
  const waiting = rows.length === 0 || !!open
  const asking = splitSentences(plain(lastToClient)).filter(s => ASKING.test(s.text)).map(s => s.text)
  const askedContacts = asking.some(s => ASKS_CONTACTS.test(s))
  const other = otherTopic(incoming, facts.services, now)
  const contacts = slot && !refused && !change && !other && (askedContacts
    ? (phone || (waiting && !back && (CONSENT.test(t) || givesName(incoming, asking.some(s => ASKS_NAME.test(s))))))
    : phone && about && waiting)

  const names = said.times.length > 0 || said.days.length > 0 || phone
  const asksOnly = back && !(BOOK_VERB.test(t) || (!INFO.test(t) && (said.services.length > 0 || WANTS.test(t))))
  const agreed = CONSENT.test(t) && slot && asking.some(s => s.includes('?') && (BOOKING_WORDS.test(s) || mentionedTimes(s, 'agent').length > 0))
  const own = ASKS_OWN.test(t) && !change && splitSentences(t).some(s => ASKS_OWN.test(s.text) && (s.text.includes('?') || /(?<!\p{L})что\s+с/u.test(s.text)) && !INFO.test(s.text))
  const step = !refused && !change && !other && (contacts || ASKS_OWN.test(t) || agreed || (about && !asksOnly && (names || BOOK_VERB.test(t))))
  return { about, refuses: refused, asksInfo: INFO.test(t), asked: back || ASKS_SLOT.test(t), change, asksBesides, separate, own, open, slot, contacts, step }
}

const SEVERAL = foldRe(/(?<!\p{L})(?:двое|двоих|двоим|вдвоем|трое|троих|втроем|обе|обеих|оба|обоих|екеуі\p{L}*|both|две|два\s+раза)(?!\p{L})/u)
/** В последних словах клиента ровно одна запись: ни «ещё», ни второго дня, времени, услуги или человека. */
export const asksOnce = (w: DialogWords, services: string[], now = Date.now()): boolean =>
  clientTexts(w).slice(-3).every(text => {
    const m = readClient(text, services, now)
    return m.days.length < 2 && m.times.length < 2 && m.services.length < 2 && !ANOTHER.test(plain(text)) && !SEVERAL.test(plain(text))
      && !hintsMoreDays(text, now) && !(booksPerson(text) && booksSelf(text))
  })

/** Чего не хватает, если инструмент так и не был вызван. */
export function missingFromDialog(w: DialogWords, open: OpenRequest | null, now = Date.now()): BookingField[] {
  const day = open ? open.days.length > 0 || open.slot : agreedDays(w, now).length > 0
  const time = open ? open.times.length > 0 || open.slot : agreedTimes(w).length > 0
  if (open?.left) {
    const { person, name } = open.left
    return [
      ...(open.services.length ? [] : ['service_name' as const]), ...(day ? [] : ['requested_date' as const]), ...(time ? [] : ['requested_time' as const]),
      ...(person && !name ? ['customer_name' as const] : []), ...(lastSaidPhone(clientTexts(w)) ? [] : ['customer_phone' as const]),
    ]
  }
  return [
    ...(day ? [] : ['requested_date' as const]), ...(time ? [] : ['requested_time' as const]),
    'customer_name' as const, ...(lastSaidPhone(clientTexts(w)) ? [] : ['customer_phone' as const]),
  ]
}
