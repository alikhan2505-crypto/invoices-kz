import { almatyHm, type MasterConflict } from '@/lib/planner/bookingConflict'
import { linkedToServices, mastersForService, type SalonRoster } from '@/lib/planner/bookingForm'
import { resolveAgainstList } from './bookingDrafts'
import { mastersIn } from './bookingGrounding'
import { foldRe, plain } from './bookingTime'

// К какому мастеру заявка ИИ-агента. Правило основателя 31.12.2026: сотрудник сам выбирает мастера и только
// потом подтверждает. Сервер никого не угадывает, даже единственного исполнителя: мастер в заявке есть, только
// если клиент ясно назвал его сам. Чистые функции.

/** Кто точно делает услугу: она названа как в прайсе, и мастера к ней привязаны. Пусто: неизвестно. */
export function doersOf(r: SalonRoster, serviceName: string): string[] {
  const linked = linkedToServices(r) ? mastersForService(r, serviceName) : []
  return r.masters.filter(m => linked.includes(m))
}

// Нарочно широко: лишнее срабатывание («не позже 5») значит только, что мастера выберет сотрудник.
const NEGATION = foldRe(/(?<!\p{L})(?:(?:не|ни|нет|неа|никогда|кроме|вместо|жоқ|емес|no|not|never)(?!\p{L})|друг(?:ой|ая|ую|ого|ому|им|ие|их)(?!\p{L})|басқа|\p{L}+[мбп][ае](?:й|ң[ыі]з))|нибудь|n't/u)
export const negates = (text: string) => NEGATION.test(plain(text))

/**
 * name: мастер, прошедший сверку с перепиской, last: выбор, найденный в самой переписке. denied: клиент что-то
 * отрицал. waiting: такая заявка уже ждёт, named: после неё клиент назвал другого мастера. check: заняты все,
 * значит, принимать некому.
 */
export function chooseMaster(r: SalonRoster, serviceName: string, said: { name?: string; last: string | null; denied: boolean }, waiting?: { master: string | null; named: boolean }): { master: string | null; check: string[] } {
  const { name = '', last, denied } = said
  if (r.masters.length === 0) return { master: name || waiting?.master || null, check: name ? [name] : [] }
  const doers = doersOf(r, serviceName)
  const alike = mastersIn(name, r.masters)
  const own = resolveAgainstList(alike.length === 1 ? alike[0] : name, r.masters)
  let master = !denied && (!last || last === own) && (doers.length > 0 ? doers : r.masters).includes(own) ? own : null
  if (waiting?.master && !waiting.named && !denied) master = last && last !== waiting.master ? null : waiting.master
  return { master, check: waiting && (!master || master === waiting.master) ? [] : master ? [master] : doers }
}

/** Отказ для модели, если заняты все, кого проверяли. Имён чужих клиентов в нём нет. */
export function busyError(r: SalonRoster, serviceName: string, check: string[], busy: Map<string, MasterConflict>): string | null {
  if (check.length === 0 || check.some(m => !busy.has(m))) return null
  const doers = doersOf(r, serviceName)
  const free = doers.filter(m => !busy.has(m))
  const other = free.length > 0 ? ` или другого мастера, в это время не заняты: ${free.join(', ')}` : doers.length === 0 && r.masters.length > 1 ? ' или другого мастера' : ''
  const line = (c: MasterConflict) => `у мастера ${c.masterName} уже есть запись ${almatyHm(c.startsAt)}–${almatyHm(c.endsAt)}`
  return `Это время занято: ${check.map(m => line(busy.get(m)!)).join(', ')}. Предложи клиенту другое время${other}.`
}

const WORDS = /(?:; )?Клиент писал: «[^]*$/
/** Последние слова клиента для сотрудника: по ним он видит отказ, просьбу без имени и всё, чего сервер не понял. */
export function clientWords(lines: string[]): string {
  const text = [...lines.map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ')]
  return `Клиент писал: «${text.length > 300 ? `…${text.slice(-299).join('')}` : text.join('')}»`
}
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
