import type { AboutForm, AboutState } from '@/app/ai-agent/setup/aboutForm'

// Набранное на шаге 2 мастера «О вас», но не сохранённое кнопкой «Дальше»
// (29.12.2026). Лежит в sessionStorage: переживает уход по меню и перезагрузку,
// исчезает с вкладкой. Храним не всю форму, а только изменённые поля и то, что
// стояло в них до правки: иначе старая копия затёрла бы данные, которые с тех
// пор поменяли в базе (другая вкладка, настройки) или в планировщике.

type Field = keyof AboutForm
const FIELDS: readonly Field[] = ['name', 'phone', 'address', 'hours', 'text']

/** was: значение в базе, hint: подставленное мастером, now: что набрал владелец. */
type Change = { was: string; hint: string; now: string }
export type Unsaved = {
  fields: Partial<Record<Field, Change>>
  // Подставлял мастер из планировщика, а не из профиля.
  planner: boolean
  // Салон связали, его данные стоят в полях, но «Дальше» ещё не нажали: при
  // открытии их подставляют заново из планировщика, даже если «О вас» сохраняли.
  salonFill?: true
  shop?: { was: string; now: string }
}

const PREFIX = 'aiAgentSetup.unsaved.'

/** server: поля из базы сейчас, saved: форма последнего удачного сохранения (разбор описания может вернуть её чуть иначе). */
export function unsavedChanges(
  { form, filled }: AboutState,
  o: { server: AboutForm; saved: AboutForm; planner: boolean; salonLinked: boolean; plannerHours: boolean; shopId: string; serverShopId: string },
): Unsaved | null {
  const fields: Unsaved['fields'] = {}
  for (const f of FIELDS) {
    if (form[f] === (filled[f] ?? o.saved[f])) continue
    // Пустое название сервер не примет, часы связанного салона ведёт планировщик.
    if ((f === 'name' && !form.name.trim()) || (f === 'hours' && o.plannerHours)) continue
    fields[f] = { was: o.server[f], hint: filled[f] ?? '', now: form[f] }
  }
  const shop = o.shopId !== o.serverShopId ? { was: o.serverShopId, now: o.shopId } : undefined
  const salonFill = o.salonLinked && FIELDS.some(f => filled[f] && filled[f] !== o.saved[f])
  if (!shop && !salonFill && Object.keys(fields).length === 0) return null
  return { fields, planner: o.planner, ...(salonFill ? { salonFill } : {}), ...(shop ? { shop } : {}) }
}

/** Вернуть набранное в только что открытую форму. Поле, которое с тех пор изменили в базе или в планировщике, не трогаем. */
export function restoreUnsaved(opened: AboutState, unsaved: Unsaved | null, server: AboutForm): AboutState {
  if (!unsaved) return opened
  const form = { ...opened.form }
  for (const f of FIELDS) {
    const c = unsaved.fields[f]
    if (!c || c.was !== server[f]) continue
    if (c.hint !== (opened.filled[f] ?? '')) {
      // Подстановка стала другой. Стёртое поле ей уступает. Набранное остаётся,
      // кроме правки данных планировщика, которые там поменяли позже. Своё
      // название остаётся всегда.
      if (!c.now.trim()) continue
      if (f !== 'name' && unsaved.planner && c.hint) continue
    }
    form[f] = c.now
  }
  return { form, filled: opened.filled }
}

function parse(raw: string | null): { userId: string; unsaved: Unsaved } | null {
  try {
    const d = JSON.parse(raw ?? 'null')
    if (!d || typeof d.userId !== 'string') return null
    const isText = (...v: unknown[]) => v.every(x => typeof x === 'string')
    const fields: Unsaved['fields'] = {}
    for (const f of FIELDS) {
      const c = d.fields?.[f]
      if (c && isText(c.was, c.hint, c.now)) fields[f] = { was: c.was, hint: c.hint, now: c.now }
    }
    const shop = d.shop && isText(d.shop.was, d.shop.now) ? { was: d.shop.was, now: d.shop.now } : undefined
    const salonFill = d.salonFill === true
    if (!shop && !salonFill && Object.keys(fields).length === 0) return null
    return { userId: d.userId, unsaved: { fields, planner: d.planner === true, ...(salonFill ? { salonFill } : {}), ...(shop ? { shop } : {}) } }
  } catch {
    return null
  }
}

// Хранилище может быть недоступно (приватный режим) или полно: тогда просто не запоминаем.
export function readUnsavedAbout(agentId: string, userId: string): Unsaved | null {
  try {
    const found = parse(sessionStorage.getItem(PREFIX + agentId))
    return found?.userId === userId ? found.unsaved : null
  } catch {
    return null
  }
}

export function writeUnsavedAbout(agentId: string, userId: string, unsaved: Unsaved | null): void {
  try {
    if (unsaved) sessionStorage.setItem(PREFIX + agentId, JSON.stringify({ userId, ...unsaved }))
    else sessionStorage.removeItem(PREFIX + agentId)
  } catch { /* не запомнили */ }
}

export function clearUnsavedAboutOf(agentId: string): void {
  try { sessionStorage.removeItem(PREFIX + agentId) } catch { /* нечего стирать */ }
}

function removeWhere(stale: (raw: string | null) => boolean) {
  try {
    const keys = Array.from({ length: sessionStorage.length }, (_, i) => sessionStorage.key(i))
    for (const k of keys) if (k?.startsWith(PREFIX) && stale(sessionStorage.getItem(k))) sessionStorage.removeItem(k)
  } catch { /* нечего стирать */ }
}

/** «Выйти»: набранное не остаётся следующему, кто войдёт в этой вкладке. */
export function clearUnsavedAbout(): void {
  removeWhere(() => true)
}

/** В этой вкладке вошёл другой человек (выход был на другом поддомене или сессия кончилась). */
export function dropForeignUnsaved(userId: string): void {
  removeWhere(raw => parse(raw)?.userId !== userId)
}
