import { normalizeKzPhone } from '@/lib/kzPhone'

// Ручная запись в планировщике (/planner/[slug], «Добавить бронь») и таблица дня под календарём.
// Замечания основателя после прохода 28.12.2026 на iPhone: услуга и мастер выбираются из списка салона,
// мастер только из тех, кто делает выбранную услугу; телефон с 8 становится +7; в таблице дня только
// мастера с записями, и мастер не повторяется колонкой на каждую свою услугу.

export type SalonRoster = {
  services: string[]
  masters: string[]
  masterCategories: { name: string; masters: string[] }[]
}

const norm = (s: string) => s.trim().toLowerCase()

/**
 * Категории салона из мастера /salon/new это «услуга → мастера» (buildMasterCategories). У салонов,
 * собранных админом, категории свои («Ногти»), не названия услуг: по ним мастера к услуге не привязать.
 */
function categoriesAreServices(r: SalonRoster): boolean {
  if (r.masterCategories.length === 0) return false
  const services = new Set(r.services.map(norm))
  return r.masterCategories.every((c) => services.has(norm(c.name)))
}

/** Известно, кто какую услугу делает: мастера заведены и привязаны к услугам. */
export const linkedToServices = (r: SalonRoster): boolean => r.masters.length > 0 && categoriesAreServices(r)

function inRosterOrder(r: SalonRoster, names: Iterable<string>): string[] {
  const set = new Set(names)
  const ordered = r.masters.filter((m) => set.has(m))
  for (const m of set) if (!ordered.includes(m)) ordered.push(m)
  return ordered
}

/** Мастера, которые делают услугу. Категории не по услугам: все мастера салона. */
export function mastersForService(r: SalonRoster, serviceName: string): string[] {
  if (!serviceName.trim()) return []
  if (!categoriesAreServices(r)) return [...r.masters]
  const key = norm(serviceName)
  return inRosterOrder(r, r.masterCategories.filter((c) => norm(c.name) === key).flatMap((c) => c.masters))
}

/**
 * Услуги для формы записи (решение основателя 28.12): если категории салона это «услуга → мастера»
 * и мастера заведены, в списке только услуги, у которых есть хотя бы один мастер; остальные в hidden,
 * чтобы форма назвала их. Салон без мастеров и салон админа видят все услуги, как раньше.
 */
export function bookableServices(r: SalonRoster): { services: string[]; hidden: string[] } {
  if (r.masters.length === 0 || !categoriesAreServices(r)) return { services: [...r.services], hidden: [] }
  const services: string[] = []
  const hidden: string[] = []
  for (const s of r.services) (mastersForService(r, s).length > 0 ? services : hidden).push(s)
  return { services, hidden }
}

/** Мастер после выбора услуги: один мастер подставляется сразу, прежний выбор остаётся, если он делает услугу. */
export function masterAfterServiceChange(r: SalonRoster, serviceName: string, prev: string): string {
  const options = mastersForService(r, serviceName)
  if (options.length === 1) return options[0]
  return options.includes(prev) ? prev : ''
}

export type ManualBookingError =
  | 'unknown_service'
  | 'unknown_master'
  | 'master_not_for_service'
  | 'master_required'
  | 'service_without_masters'

/**
 * Сервер не принимает услугу и мастера мимо списка салона; салон без списков принимает как есть.
 * Мастер обязателен, если у салона есть мастера (решение основателя 28.12). Колонка «Без мастера»
 * в таблице дня остаётся для старых записей. Заявки ИИ-агента проверяет approvalMaster (aiAgent/bookingMaster.ts).
 */
export function validateManualBooking(r: SalonRoster, serviceName: string, masterName: string | null): ManualBookingError | null {
  if (r.services.length > 0 && !r.services.some((s) => norm(s) === norm(serviceName))) return 'unknown_service'
  if (!masterName) {
    if (r.masters.length === 0) return null
    if (categoriesAreServices(r) && mastersForService(r, serviceName).length === 0) return 'service_without_masters'
    return 'master_required'
  }
  if (r.masters.length > 0 && !r.masters.includes(masterName)) return 'unknown_master'
  if (categoriesAreServices(r) && !mastersForService(r, serviceName).includes(masterName)) return 'master_not_for_service'
  return null
}

const GROUPS: Array<[number, number]> = [[0, 3], [3, 6], [6, 8], [8, 10]]

/**
 * Поле телефона формы записи: «+7 777 123 45 67» по мере набора. Первая набранная 8 сразу
 * становится «+7». Лишняя цифра после десяти не дописывается (formatKzPhone на одиннадцатой
 * цифре после «+7 7…» принял бы первую семёрку за код страны и сдвинул номер).
 */
export function plannerPhoneInput(raw: string): string {
  const value = raw.trim()
  let d: string
  if (value.startsWith('+7')) {
    d = value.slice(2).replace(/\D/g, '')
  } else {
    const digits = value.replace(/\D/g, '')
    if (digits === '8') return '+7 '
    d = digits[0] === '8' || (digits.length >= 11 && digits[0] === '7') ? digits.slice(1) : digits
  }
  d = d.slice(0, 10)
  if (!d) return ''
  return `+7 ${GROUPS.map(([from, to]) => d.slice(from, to)).filter(Boolean).join(' ')}`
}

/** Телефон, который ляжет в запись: «+7XXXXXXXXXX», пусто → null, неполный номер → ошибка. */
export function manualBookingPhone(raw: string): { phone: string | null } | { error: 'bad_phone' } {
  if (!raw.trim()) return { phone: null }
  const phone = normalizeKzPhone(raw)
  return phone ? { phone } : { error: 'bad_phone' }
}

/**
 * Полный казахстанский номер «+7XXXXXXXXXX» или null. Строже normalizeKzPhone: лишние цифры не
 * обрезаются, поэтому чужой номер («+996 555 123 456») не превращается в казахстанский.
 */
export function fullKzPhone(raw: string): string | null {
  const value = raw.trim()
  let d: string
  if (value.startsWith('+')) {
    if (!value.startsWith('+7')) return null
    d = value.slice(2).replace(/\D/g, '')
  } else {
    d = value.replace(/\D/g, '')
    if (d.length === 11 && (d[0] === '7' || d[0] === '8')) d = d.slice(1)
  }
  // Национальные номера Казахстана начинаются с 7: «8 7252 12 34 5» это недонабранный номер, а не «+7 872…».
  return d.length === 10 && d[0] === '7' ? `+7${d}` : null
}

/**
 * Телефон салона при сохранении (POST и PATCH /api/salon): полный номер в любом виде хранится как
 * «+7XXXXXXXXXX», пустое поле и один префикс «+7» дают пусто. Остальное сохраняется как набрано:
 * раньше телефон салона не проверялся, и отказ в сохранении из-за него был бы новой строгостью.
 */
export function storedSalonPhone(raw: string): string {
  const full = fullKzPhone(raw)
  if (full) return full
  const value = raw.trim()
  const rest = value.startsWith('+7') ? value.slice(2) : value
  return rest.replace(/\D/g, '') ? value : ''
}

/** Поле телефона салона: полный номер показывается как «+7 776 355 51 77», остальное как есть. */
export function salonPhoneDisplay(raw: string): string {
  const full = fullKzPhone(raw)
  return full ? plannerPhoneInput(full) : raw
}

export type DayColumn = { key: string; label: string; category: string | null }

/**
 * Колонки таблицы дня: только мастера, у которых в этот день есть записи (замечание 6), каждый один
 * раз (замечание 7: мастер в трёх услугах давал три колонки, и запись стояла под каждой).
 * Подпись категории над мастером только у категорий салона админа, где у мастера она одна:
 * категория-услуга над мастером читалась бы как «он делает только это».
 */
export function buildDayColumns(
  r: SalonRoster,
  dayBookings: { master_name: string | null }[],
  unassignedLabel: string,
): DayColumn[] {
  const booked = new Set(dayBookings.map((b) => b.master_name).filter((m): m is string => !!m))
  const serviceCats = categoriesAreServices(r)
  const categoryOf = (m: string): string | null => {
    if (serviceCats) return null
    const cats = r.masterCategories.filter((c) => c.masters.includes(m))
    return cats.length === 1 ? cats[0].name : null
  }

  // Порядок: по категориям салона (соседние колонки одной категории сливаются в общий заголовок),
  // потом остальные мастера салона, потом имена из записей, которых в салоне нет.
  const order: string[] = []
  const push = (m: string) => { if (booked.has(m) && !order.includes(m)) order.push(m) }
  if (!serviceCats) for (const c of r.masterCategories) for (const m of c.masters) if (categoryOf(m) === c.name) push(m)
  for (const m of r.masters) push(m)
  for (const b of dayBookings) if (b.master_name) push(b.master_name)

  const columns: DayColumn[] = order.map((m) => ({ key: m, label: m, category: categoryOf(m) }))
  if (dayBookings.some((b) => !b.master_name)) columns.push({ key: unassignedLabel, label: unassignedLabel, category: null })
  return columns
}

/** Время по умолчанию в форме: другой день 10:00, сегодня ближайшие полчаса по Алматы (не позже 23:30). */
export function defaultBookingTime(dateKey: string, nowMs: number): string {
  const almaty = new Date(nowMs + 5 * 60 * 60 * 1000)
  if (almaty.toISOString().slice(0, 10) !== dateKey) return '10:00'
  const minutes = Math.min(23 * 60 + 30, Math.ceil((almaty.getUTCHours() * 60 + almaty.getUTCMinutes()) / 30) * 30)
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}
