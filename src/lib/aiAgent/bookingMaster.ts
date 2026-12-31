import { almatyHm, type MasterConflict } from '@/lib/planner/bookingConflict'
import { linkedToServices, mastersForService, type SalonRoster } from '@/lib/planner/bookingForm'
import { resolveAgainstList } from './bookingDrafts'
import type { SaidMaster } from './bookingGrounding'

// К какому мастеру заявка ИИ-агента (находка основателя 31.12.2026: заявка встала «Без мастера», и запрет
// двойной записи для неё не работал). Решает сервер, а не модель, и только там, где всё известно точно.
// Сомневаемся (имя не узнали, клиент просил «другого», услуга не из прайса): заявку принимаем без
// мастера, слова клиента видны сотруднику, он и выбирает при подтверждении. Чистые функции.

/** Кто точно делает услугу: она названа как в прайсе, и мастера к ней привязаны. Пусто: неизвестно. */
export function doersOf(r: SalonRoster, serviceName: string): string[] {
  const linked = linkedToServices(r) ? mastersForService(r, serviceName) : []
  return r.masters.filter(m => linked.includes(m))
}

export type MasterChoice =
  // check: заняты все, значит, принимать некому. master undefined: клиент о мастере не говорил.
  | { ok: true; check: string[]; master: string | null | undefined }
  // Клиент назвал мастера, который эту услугу не делает.
  | { ok: false; masters: string[]; error: string }

/** repeat: такая заявка уже ждёт. Без новых слов о мастере в ней ничего не меняем. */
export function chooseMaster(r: SalonRoster, serviceName: string, said: SaidMaster & { name?: string }, repeat: boolean): MasterChoice {
  const doers = doersOf(r, serviceName)
  const fits = !!said.name && (doers.length === 0 || doers.includes(said.name))
  if (fits) return { ok: true, check: [said.name!], master: said.name }
  if (said.name && said.name === said.last) {
    const many = doers.length > 1
    return { ok: false, masters: doers, error: `Мастер ${said.name} услугу «${serviceName}» не делает. Эту услугу ${many ? 'делают' : 'делает только'} ${doers.join(', ')}. Скажи это клиенту и спроси, записать ли к ${many ? 'кому-то из них' : 'этому мастеру'}.` }
  }
  const doubt = said.doubt || !!said.name
  if (repeat && !doubt) return { ok: true, check: [], master: undefined }
  if (doers.length === 1 && (!doubt || said.last === doers[0])) return { ok: true, check: doers, master: doers[0] }
  return { ok: true, check: doers, master: doubt ? null : undefined }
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

const WISH = 'О мастере клиент написал: '
/** Заметка к заявке со словами клиента о мастере. Прежние слова о мастере заменяются. */
export const withMasterWish = (notes: string | null, words: string | null): string | null =>
  [(notes ?? '').split(WISH)[0].replace(/; $/, ''), words ? `${WISH}«${words}»` : ''].filter(Boolean).join('; ') || null
export const masterWishOf = (notes: string | null): string | null => notes?.split(WISH)[1]?.slice(1, -1) ?? null

export type ApprovalMaster =
  | { ok: true; master: string | null }
  | { ok: false; code: 'master_required' | 'unknown_master' | 'master_not_for_service'; masters: string[] }

/**
 * Мастер при подтверждении заявки. masters в отказе: из кого выбирать. Мастер из самой заявки годится,
 * пока он в салоне и делает услугу. Единственный исполнитель подставляется, только если клиент о мастере
 * ничего не просил; у услуги без привязки выбирает сотрудник, даже когда мастер в салоне один.
 */
export function approvalMaster(r: SalonRoster, draft: { serviceName: string; masterName: string | null; notes: string | null }, picked: string | null): ApprovalMaster {
  const doers = doersOf(r, draft.serviceName)
  const masters = doers.length > 0 ? doers : [...r.masters]
  const own = resolveAgainstList(picked ?? draft.masterName ?? '', r.masters)
  if (masters.includes(own)) return { ok: true, master: own }
  if (picked) return { ok: false, code: r.masters.includes(own) ? 'master_not_for_service' : 'unknown_master', masters }
  if (r.masters.length === 0) return { ok: true, master: draft.masterName }
  return !draft.masterName && doers.length === 1 && !masterWishOf(draft.notes) ? { ok: true, master: doers[0] } : { ok: false, code: 'master_required', masters }
}
