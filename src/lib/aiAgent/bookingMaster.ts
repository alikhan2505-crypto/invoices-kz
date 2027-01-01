import { almatyHm } from '@/lib/planner/bookingConflict'
import { linkedToServices, mastersForService, type SalonRoster } from '@/lib/planner/bookingForm'
import { resolveAgainstList } from './bookingDrafts'
import { mastersIn, saidName } from './bookingGrounding'
import { foldRe, plain, phonesIn, writtenPhones } from './bookingTime'
import type { BusyTime } from './freeSlots'

// К какому мастеру заявка ИИ-агента. Правило основателя 31.12.2026: сотрудник сам выбирает мастера и только
// потом подтверждает. Сервер никого не угадывает, даже единственного исполнителя: мастер в заявке есть, только
// если клиент ясно назвал его сам. Чистые функции.

/** Кто точно делает услугу: она названа как в прайсе, и мастера к ней привязаны. Пусто: неизвестно. */
export function doersOf(r: SalonRoster, serviceName: string): string[] {
  const linked = linkedToServices(r) ? mastersForService(r, serviceName) : []
  return r.masters.filter(m => linked.includes(m))
}

// Нарочно широко: лишнее срабатывание («не позже 5») значит только, что мастера выберет сотрудник.
const NEGATION = foldRe(/(?<!\p{L})(?:(?:не|ни|нет|неа|никогда|кроме|вместо|без|нехочу|ненадо|нельзя|нету|против|жоқ|емес|жазба|ұнамады|no|not|never|without)(?!\p{L})|друг(?:ой|ая|ую|ого|ому|им|ие|их)(?!\p{L})|басқа|\p{L}+[мбп][ае](?:й|ң[ыі]з|с[ыі]н))|нибудь|n't/u)
export const negates = (text: string) => NEGATION.test(plain(text))

/**
 * name: мастер, прошедший сверку с перепиской, last: выбор, найденный в самой переписке. words: реплики клиента,
 * имя должно быть в них: «Да» на предложение агента мастера не ставит. waiting: такая заявка уже ждёт, named: после
 * неё клиент назвал другого мастера. check: заняты все, значит, принимать некому.
 */
export function chooseMaster(r: SalonRoster, serviceName: string, said: { name?: string; last: string | null; words: string[] }, waiting?: { master: string | null; named: boolean }): { master: string | null; check: string[] } {
  const { name = '', last, words } = said
  if (r.masters.length === 0) return { master: name || waiting?.master || null, check: name ? [name] : [] }
  const denied = words.some(negates)
  const doers = doersOf(r, serviceName)
  const alike = mastersIn(name, r.masters)
  const own = resolveAgainstList(alike.length === 1 ? alike[0] : name, r.masters)
  let master = !denied && (!last || last === own) && (doers.length > 0 ? doers : r.masters).includes(own) && saidName(own, words) ? own : null
  if (waiting?.master && !waiting.named && !denied) master = last && last !== waiting.master ? null : waiting.master
  return { master, check: waiting && (!master || master === waiting.master) ? [] : master ? [master] : doers }
}

/**
 * Почему не записать, если заняты все, кого проверяли. Имён чужих клиентов здесь нет, мастера названы, только
 * если их несколько или клиент просил именно этого (asked).
 */
export function busyReason(r: SalonRoster, serviceName: string, check: string[], busy: Map<string, BusyTime>, asked: boolean): string | null {
  if (check.length === 0 || check.some(m => !busy.has(m))) return null
  const doers = doersOf(r, serviceName)
  const free = doers.filter(m => !busy.has(m))
  const other = free.length > 0 ? ` В это же время свободны другие мастера: ${free.join(', ')}, предложи и это.` : doers.length === 0 && r.masters.length > 1 ? ' Можно предложить другого мастера.' : ''
  const iso = (at: number) => almatyHm(new Date(at).toISOString())
  const line = (m: string) => `${asked || check.length > 1 ? `у мастера ${m} ` : ''}уже есть запись ${iso(busy.get(m)!.from)}–${iso(busy.get(m)!.to)}`
  return `Записать на это время нельзя: ${check.map(line).join(', ')}.${other}`
}

/**
 * Слова клиента, которых нет в других полях заявки: строки, где только имя или телефон этой заявки, сотрудник и так
 * видит в карточке. Тёзку мастера оставляем: «Татьяна» может быть и просьбой.
 */
export function withoutContacts(lines: string[], name: string, phone: string, masters: string[]): string[] {
  const tail = phone.replace(/\D/g, '').slice(-10)
  const own = new Set([...(plain(name).match(/\p{L}+/gu) ?? []), ...['меня', 'зовут', 'мое', 'имя', 'мой', 'телефон', 'номер', 'это', 'я', 'и']])
  return lines.filter(line => {
    if (mastersIn(line, masters).length > 0) return true
    if (phonesIn(line).some(p => !p.endsWith(tail))) return true
    const rest = writtenPhones(line).reduce((t, p) => t.replace(p, ' '), line)
    const words = plain(rest).match(/[\p{L}\p{N}]+/gu) ?? []
    return words.some(w => !own.has(w))
  })
}

const OFFER = 'Агент предлагал: '
const WORDS = /(?:; )?(?:Агент предлагал: [^;]*; )?Клиент писал: «[^]*$/
const LIMIT = 300
const HEAD = 120
// Половина эмодзи на краю обрезки в базу не пишется.
const cut = (text: string, from: number, to?: number) => text.slice(from, to).replace(/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/g, '')

/**
 * Последние слова клиента для сотрудника: по ним он видит отказ, просьбу без имени и всё, чего сервер не понял.
 * Длинное обрезается с начала, но последнее место, где назван мастер, и последний отказ встают перед хвостом.
 * offered: кого предлагал агент, если в заявку он не поставлен.
 */
export function clientWords(lines: string[], masters: string[], offered: string | null = null): string | null {
  const text = lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).map(l => ` / ${l}`).join('')
  if (!text) return null
  // Важные слова, которые не попали в хвост с этого места.
  const lost = (from: number) => [...text.slice(0, from).matchAll(/\S+/g)]
    .map(m => ({ at: m.index, named: masters.some(name => saidName(name, [m[0]])), other: /мастер|шебер/.test(plain(m[0])) || negates(m[0]) })).filter(w => w.named || w.other)
  let quote = text.slice(3)
  if (quote.length > LIMIT) {
    const whole = text.length - LIMIT + 1
    const short = whole + HEAD + 8
    const places = lost(whole).length > 0 ? lost(short) : []
    const last = places[places.length - 1]
    const named = places.filter(w => w.named).pop() ?? last
    const lineEnd = (at: number) => `${text} / `.indexOf(' / ', at)
    const heads = !last ? [] : last.at < Math.min(named.at + HEAD / 2 - 10, lineEnd(named.at)) ? [named] : [named, last]
    const half = HEAD / 2 / heads.length
    quote = heads.map(({ at }) => {
      const line = text.lastIndexOf(' / ', at) + 3
      const from = Math.max(line, at - half)
      return `${from > line ? '…' : ''}${cut(text, from, Math.min(at + half, short, lineEnd(at))).trim()} `
    }).join('') + `…${cut(text, last ? short : whole)}`
  }
  return `${offered ? `${OFFER}${offered}; ` : ''}Клиент писал: «${quote}»`
}
/** Повтор без нового предложения: кого агент предлагал раньше, сотрудник видит и дальше. */
export const keepOffer = (words: string, notes: string | null) =>
  words.startsWith(OFFER) ? words : `${wordsOf(notes)?.match(/^Агент предлагал: [^;]*; /)?.[0] ?? ''}${words}`
export const wordsOf = (notes: string | null): string | null => notes?.match(WORDS)?.[0].replace(/^; /, '') ?? null
/** Прежние слова клиента заменяются новыми, его пожелания остаются. */
export const withWords = (notes: string | null, words: string | null): string | null =>
  [(notes ?? '').replace(WORDS, ''), words].filter(Boolean).join('; ') || null

export type ApprovalMaster =
  | { ok: true; master: string | null }
  | { ok: false; code: 'master_required' | 'unknown_master' | 'master_not_for_service'; masters: string[] }

/**
 * Мастер при подтверждении заявки: кого выбрал сотрудник, иначе названный в заявке, пока он в салоне и делает
 * услугу. masters в отказе: из кого выбирать. Сам сервер не подставляет никого, даже единственного.
 */
export function approvalMaster(r: SalonRoster, draft: { serviceName: string; masterName: string | null }, picked: string | null): ApprovalMaster {
  const doers = doersOf(r, draft.serviceName)
  const masters = doers.length > 0 ? doers : [...r.masters]
  const own = resolveAgainstList(picked ?? draft.masterName ?? '', r.masters)
  if (masters.includes(own)) return { ok: true, master: own }
  if (picked) return { ok: false, code: r.masters.includes(own) ? 'master_not_for_service' : 'unknown_master', masters }
  return r.masters.length === 0 ? { ok: true, master: draft.masterName } : { ok: false, code: 'master_required', masters }
}
