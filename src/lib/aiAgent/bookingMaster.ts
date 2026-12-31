import { almatyHm, type MasterConflict } from '@/lib/planner/bookingConflict'
import { linkedToServices, mastersForService, type SalonRoster } from '@/lib/planner/bookingForm'
import { resolveAgainstList } from './bookingDrafts'
import type { MasterTalk } from './bookingGrounding'

// К какому мастеру заявка ИИ-агента (находка основателя 31.12.2026: заявка встала «Без мастера», и запрет
// двойной записи для неё не работал). Из-за слов о мастере заявка не отклоняется никогда: кто что делает,
// клиенту объясняет модель. Есть сомнение: заявка без мастера, слова клиента в заметке, выбирает сотрудник.
// Чистые функции.

/** Кто точно делает услугу: она названа как в прайсе, и мастера к ней привязаны. Пусто: неизвестно. */
export function doersOf(r: SalonRoster, serviceName: string): string[] {
  const linked = linkedToServices(r) ? mastersForService(r, serviceName) : []
  return r.masters.filter(m => linked.includes(m))
}

// check: заняты все, значит, принимать некому. master undefined: о мастере ничего нового. note: для сотрудника.
export interface MasterChoice { check: string[]; master: string | null | undefined; note: string | null }

const quote = (who: string, words: string) => `О мастере ${who}: «${words.length > 200 ? `${words.slice(0, 200)}…` : words}»`

/**
 * name: мастер от модели или выбор, найденный в переписке, оба уже сверены с ней (groundBookingInput).
 * waiting: такая заявка уже ждёт. Если мастера в ней выбирает сотрудник, без новых слов клиента это так и остаётся.
 */
export function chooseMaster(r: SalonRoster, serviceName: string, name: string | undefined, talk: MasterTalk, waiting?: { master: string | null }): MasterChoice {
  if (r.masters.length === 0) return { check: name ? [name] : [], master: name, note: null }
  const { said, clean, last, offer } = talk
  const doers = doersOf(r, serviceName)
  const only = doers.length === 1 ? doers[0] : undefined
  const pick = clean ? name ?? (said && last === only ? only : null) : null
  if (pick && (doers.length > 0 ? doers : r.masters).includes(pick) && (said || !waiting || waiting.master)) return { check: [pick], master: pick, note: null }
  const note = [said && quote('клиент написал', said), offer && quote('агент предложил', offer)].filter(Boolean).join('; ') || null
  if (!said && waiting) return { check: [], master: undefined, note: waiting.master ? null : note }
  if (!said && only) return { check: doers, master: only, note: null }
  return { check: doers, master: note ? null : undefined, note }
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

const NOTE = /(?:; )?О мастере (?:клиент написал|агент предложил): «[^]*$/
/** Заметка к заявке со словами о мастере. Прежние слова заменяются, а при keep остаются. */
export const withMasterNote = (notes: string | null, words: string | null, keep: string | null = null): string | null =>
  [(notes ?? '').replace(NOTE, ''), keep?.match(NOTE)?.[0].replace(/^; /, '') ?? words].filter(Boolean).join('; ') || null

export type ApprovalMaster =
  | { ok: true; master: string | null }
  | { ok: false; code: 'master_required' | 'unknown_master' | 'master_not_for_service'; masters: string[] }

/**
 * Мастер при подтверждении заявки. masters в отказе: из кого выбирать. Мастер из самой заявки годится,
 * пока он в салоне и делает услугу. Единственный исполнитель подставляется, только если в заметке к заявке
 * пусто: там могут быть слова клиента о мастере. У услуги без привязки выбирает сотрудник, даже когда мастер в салоне один.
 */
export function approvalMaster(r: SalonRoster, draft: { serviceName: string; masterName: string | null; notes: string | null }, picked: string | null): ApprovalMaster {
  const doers = doersOf(r, draft.serviceName)
  const masters = doers.length > 0 ? doers : [...r.masters]
  const own = resolveAgainstList(picked ?? draft.masterName ?? '', r.masters)
  if (masters.includes(own)) return { ok: true, master: own }
  if (picked) return { ok: false, code: r.masters.includes(own) ? 'master_not_for_service' : 'unknown_master', masters }
  if (r.masters.length === 0) return { ok: true, master: draft.masterName }
  return !draft.masterName && doers.length === 1 && !draft.notes?.trim() ? { ok: true, master: doers[0] } : { ok: false, code: 'master_required', masters }
}
