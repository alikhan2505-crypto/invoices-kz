import { almatyHm, type MasterConflict } from '@/lib/planner/bookingConflict'
import { linkedToServices, mastersForService, type SalonRoster } from '@/lib/planner/bookingForm'
import { resolveAgainstList } from './bookingDrafts'
import { mastersIn, mentionsService } from './bookingGrounding'

// К какому мастеру заявка ИИ-агента (находка основателя 31.12.2026: заявка встала «Без мастера», и запрет
// двойной записи для неё не работал). Решает сервер, а не модель. Мастер подставляется сам, только если
// он известен по привязке «услуга → мастера» из мастера салона. У услуги без мастеров заявка принимается
// без мастера, и его выбирает сотрудник при подтверждении (решение основателя 31.12.2026), даже когда
// мастер в салоне один. Чистые функции.

/** Кто делает услугу. linked: известно по привязке; иначе это все мастера салона, и подставлять из них нельзя. */
function doersOf(r: SalonRoster, serviceName: string): { doers: string[]; linked: boolean } {
  if (!linkedToServices(r)) return { doers: [...r.masters], linked: false }
  // Модель могла назвать услугу не буква в букву: «Маникюр гель-лак». Тогда мастера похожих услуг прайса.
  const exact = r.services.includes(serviceName)
  const services = exact ? [serviceName] : r.services.filter(s => mentionsService(serviceName, s))
  const doers = new Set(services.flatMap(s => mastersForService(r, s)))
  return { doers: r.masters.filter(m => doers.has(m)), linked: true }
}

/** Мастера салона, которых могли назвать этим словом: «Динаре» это Динара. Пусто: такого в салоне нет. */
function namedMasters(name: string, masters: string[]): string[] {
  const exact = resolveAgainstList(name, masters)
  return masters.includes(exact) ? [exact] : mastersIn(name, masters)
}

export type MasterChoice =
  // Кого проверить на занятость. assign: единственного свободного из них можно вписать в заявку.
  // others: кого ещё можно предложить, если названный занят.
  | { ok: true; candidates: string[]; assign: boolean; others: string[]; anyOther: boolean }
  // Услугу делают другие (masters), выбирает клиент.
  | { ok: false; masters: string[]; error: string }

/** wish.name: кого выбрал клиент, wish.refused: от кого отказался, wish.before: мастер этой же заявки, если она уже есть. */
export function chooseMaster(r: SalonRoster, serviceName: string, wish: { name?: string; refused?: string[]; before?: string | null }): MasterChoice {
  const { doers, linked } = doersOf(r, serviceName)
  const as = (name: string): MasterChoice => ({ ok: true, candidates: [name], assign: true, others: [], anyOther: false })
  if (r.masters.length === 0) return wish.name ? as(wish.name) : { ok: true, candidates: [], assign: false, others: [], anyOther: false }

  const named = wish.name ? namedMasters(wish.name, r.masters) : []
  // Имени нет среди мастеров, а привязки, по которой это видно точно, в салоне нет: пожелание прочтёт сотрудник.
  if (wish.name && named.length === 0 && !linked) return as(wish.name)
  const refused = wish.refused ?? []
  // Клиент в этот раз мастера не называл: у той же заявки остаётся прежний.
  const wanted = !wish.name && wish.before && !refused.includes(wish.before) ? [wish.before] : named
  // Услугу не привязали ни к кому: годится любой мастер салона, но только если его назвал клиент.
  const known = wanted.filter(m => (doers.length > 0 ? doers : r.masters).includes(m))
  if (doers.length === 0) return { ok: true, candidates: known, assign: known.length > 0, others: [], anyOther: false }
  if (wish.name && known.length === 0) {
    const who = named.length > 0 ? `Мастер ${named.join(', ')} услугу «${serviceName}» не делает.` : `Мастера «${wish.name}» в салоне нет.`
    return { ok: false, masters: doers, error: `${who} ${whoDoes(doers)}` }
  }
  const candidates = known.length > 0 ? known : doers.filter(m => !refused.includes(m))
  if (candidates.length === 0) return { ok: false, masters: doers, error: `Другого мастера на услугу «${serviceName}» нет. ${whoDoes(doers)}` }
  return {
    ok: true, candidates, assign: linked || known.length > 0,
    others: linked ? doers.filter(m => !candidates.includes(m) && !refused.includes(m)) : [],
    anyOther: !linked && doers.length > candidates.length,
  }
}

const whoDoes = (doers: string[]) => `Эту услугу ${doers.length > 1 ? 'делают' : 'делает только'} ${doers.join(', ')}. Скажи это клиенту и спроси, записать ли к ${doers.length > 1 ? 'кому-то из них' : 'этому мастеру'}.`

// Для модели без имени чужого клиента: занятый интервал мастера.
const busyLine = (c: MasterConflict) => `у мастера ${c.masterName} уже есть запись ${almatyHm(c.startsAt)}–${almatyHm(c.endsAt)}`

/** Мастер для заявки по занятости: имя, null (выберет сотрудник) или отказ, если свободных нет. */
export function settleMaster(choice: Extract<MasterChoice, { ok: true }>, busy: Map<string, MasterConflict>): { master: string | null } | { error: string } {
  const free = choice.candidates.filter(m => !busy.has(m))
  if (choice.candidates.length > 0 && free.length === 0) {
    const others = choice.others.filter(m => !busy.has(m))
    const next = others.length > 0 ? `Предложи клиенту другое время или другого мастера, в это время не заняты: ${others.join(', ')}.`
      : choice.anyOther ? 'Предложи клиенту другое время или другого мастера.' : 'Предложи клиенту другое время.'
    return { error: `Это время занято: ${choice.candidates.map(m => busyLine(busy.get(m)!)).join(', ')}. ${next}` }
  }
  return { master: choice.assign && free.length === 1 ? free[0] : null }
}

export type ApprovalMaster =
  | { ok: true; master: string | null }
  | { ok: false; code: 'master_required' | 'unknown_master' | 'master_not_for_service'; masters: string[] }

/**
 * Мастер при подтверждении заявки. masters в отказе: из кого выбирать. Мастер из самой заявки годится,
 * пока он в салоне и делает услугу; иначе выбирает сотрудник.
 */
export function approvalMaster(r: SalonRoster, draft: { serviceName: string; masterName: string | null }, picked: string | null): ApprovalMaster {
  const { doers, linked } = doersOf(r, draft.serviceName)
  const masters = doers.length > 0 ? doers : [...r.masters]
  const own = (name: string) => resolveAgainstList(name, r.masters)
  if (picked) {
    if (!r.masters.includes(own(picked))) return { ok: false, code: 'unknown_master', masters }
    return masters.includes(own(picked)) ? { ok: true, master: own(picked) } : { ok: false, code: 'master_not_for_service', masters }
  }
  if (r.masters.length === 0) return { ok: true, master: draft.masterName }
  if (draft.masterName) return masters.includes(own(draft.masterName)) ? { ok: true, master: own(draft.masterName) } : { ok: false, code: 'master_required', masters }
  return linked && doers.length === 1 ? { ok: true, master: doers[0] } : { ok: false, code: 'master_required', masters }
}
