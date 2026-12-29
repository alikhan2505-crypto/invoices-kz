import { mentionsService, BOOK_VERB, booksPerson, INFO, mastersIn, PERSON, SELF, withoutRanges, type DialogLine } from './bookingGrounding'
import { matching, sameService, type BookingFact, type BookingFacts, type Mentions } from './bookingClaims'
import { foldRe, mentionedDays, mentionedTimes, plain, type TimeMention } from './bookingTime'

// Две записи одним сообщением («меня на маникюр в 12:00 и подругу Жанну на стрижку в 13:00»), а строка
// появилась одна. Здесь видно, что осталось неоформленным: иначе вторая просьба пропадает молча.

export interface Leftover extends Mentions {
  // Имя, на которое просили вторую запись. person: она для другого человека.
  name: string | null
  person: boolean
}

const PAST = foldRe(/(?<!\p{L})(?:был[аи]?|делал[аи]?|ходил[аи]?|вчера|прошл\p{L}*|кеше|yesterday|last)(?!\p{L})/u)
const CHOICE = foldRe(/(?<!\p{L})(?:или|либо|немесе|әлде|or)(?!\p{L})/u)
const AND = /^(?:и|а|также|еще|and|және|жане|мен|пен|бен)$/u
const PAIR = foldRe(/\d\s*(?:и|and|және)\s*(?:(?:в|на|at)\s*)?\d/u)
const SAME = foldRe(/(?<!\p{L})(?:вместе|одновременно|тоже|бірге|together)(?!\p{L})|(?:это|то)\s+же\s+время|same\s+time/u)

const sameName = (row: BookingFact, name: string) => plain(row.customerName ?? '').split(' ').some(k => k.length > 1 && plain(name).startsWith(k.slice(0, 3)))
const sameTime = (a: TimeMention, b: TimeMention) => a.hours.some(h => b.hours.includes(h)) && (a.minute ?? 0) === (b.minute ?? 0)

// Имена с большой буквы сразу после «запишите», «и», «подругу». Имя с фамилией остаётся одним.
function namesIn(text: string, skip: (name: string) => boolean): string[] {
  const words = text.match(/\p{L}+/gu) ?? []
  return words.filter((w, i) => {
    const before = plain(words[i - 1] ?? '')
    return i > 0 && /^\p{Lu}\p{Ll}{2,}$/u.test(w) && (AND.test(before) || BOOK_VERB.test(before) || PERSON.test(before) || SELF.test(before)) && !skip(w)
  })
}

/** Что из одного сообщения клиента ни одна строка не закрывает. rows: действующие строки. */
export function leftover(line: DialogLine, facts: BookingFacts, rows: BookingFact[], now: number): Leftover | null {
  const at = line.at ?? now
  // Вопрос о цене и рассказ о прошлом визите записью не считаются.
  const kept = line.text.split(/(?<=[,;!?\n]|\.(?!\d))/).filter(part => {
    const p = plain(part)
    if (PAST.test(p)) return false
    return BOOK_VERB.test(p) || !(INFO.test(p) || (p.includes('?') && mentionedDays(p, at).length + mentionedTimes(p, 'agent', at).length === 0))
  }).join('')
  const t = withoutRanges(kept)
  const days = mentionedDays(kept, at)
  const times = mentionedTimes(t, 'agent', at).filter((x, i, all) => all.findIndex(y => sameTime(x, y)) === i)
  const named = facts.services.filter(s => mentionsService(t.replace(/(?<!\p{L})(?:с|со|with|без)\s+\p{L}+/gu, ' '), s))
  if (rows.length === 0 || (named.length === 0 && times.length === 0)) return null

  const missing = <T>(items: T[], covers: (x: T) => Mentions) => items.filter(x => matching(rows, covers(x)).length === 0)
  const isMaster = (name: string) => mastersIn(name, facts.masters ?? []).length > 0
  const names = namesIn(kept, name => isMaster(name) || mentionedDays(`1 ${name}`, at).length > 0 || facts.services.some(s => mentionsService(name, s)))
  const free = names.filter(n => !rows.some(r => sameName(r, n)))
  const person = booksPerson(kept)
  const people = (person && SELF.test(plain(kept))) || names.length > 1
  // Строки, которые могли появиться по этому сообщению.
  const own = rows.filter(r => !r.createdAt || new Date(r.createdAt).getTime() >= at)
  const second = people && (free.length > 0 ? names.length > 1 || SELF.test(plain(kept)) : names.length === 0 && own.length === 1)

  const services = CHOICE.test(t) ? [] : missing(named, s => ({ times: [], days: [], services: [s] })).filter((s, i, all) => all.findIndex(x => sameService({ service: x }, s)) === i)
  const lateTimes = CHOICE.test(t) ? [] : missing(times, x => ({ times: [x], days: [], services: [] }))
  const lateDays = CHOICE.test(t) ? [] : missing(days, d => ({ times: [], days: [d], services: [] }))
  // «Завтра в 12:00 и послезавтра в 12:00»: день сразу после «и».
  const segments = t.split(/[,;]|\s(?:и|and|жане)\s/u)
  const twoDays = lateDays.length > 0 && days.length > 1 && segments.slice(1).some(s => mentionedDays(s.trim().split(' ').slice(0, 3).join(' '), at).length > 0 && !/(?<!\p{L})(?:не|нет|no|not)(?!\p{L})/u.test(s))
  if (own.length === 0 || (!second && services.length === 0 && !twoDays && !(lateTimes.length > 0 && PAIR.test(t)))) return null

  // Вторая услуга тому же человеку в то же время невозможна: время спросим. У другого человека оно своё.
  const together = services.length === 0 || SAME.test(t)
  const beside = second ? mentionedTimes(segments.find(s => services.some(x => mentionsService(s, x))) ?? '', 'agent', at) : []
  return {
    services: services.length > 0 ? services : named.length === 1 ? named : [],
    times: lateTimes.length === 1 ? lateTimes : beside.length === 1 ? beside : lateTimes.length === 0 && times.length === 1 && together ? times : [],
    days: lateDays.length > 0 ? lateDays : days.length === 1 || days.every(d => d[0] === days[0][0]) ? days.slice(0, 1) : [],
    name: free[0] ?? null, person: second || person,
  }
}
