import { serviceKey } from '@/lib/salonCrm/price'

// Пересечение записей одного мастера (находка основателя 28.12.2026: две записи к Ларисе на одно и то
// же время планировщик принял). Чистые функции: ими пользуются и сервер (ручная запись, перенос,
// подтверждение записи ИИ-агента), и форма планировщика (занятость видна до нажатия «Добавить»).
//
// Правила: время занимает запись в любом статусе, кроме «отменена» (проведённый визит тоже занимал
// мастера). Длительность: своя у записи, иначе «Минут» услуги из мастера салона, иначе 60 минут.
// Стык «конец = начало» не пересечение. Запись без мастера ни с чем не конфликтует.

/** Длительность записи, если ни у записи, ни у услуги её нет. */
export const DEFAULT_BOOKING_MINUTES = 60

/** Ключ названия услуги → минуты (из salon.services[].duration, шаг 2 мастера салона). */
export type ServiceMinutes = Record<string, number>

export type SlotBooking = {
  id: string
  master_name: string | null
  service_name: string
  client_name?: string | null
  starts_at: string
  duration_minutes: number | null
  status: string
}

export type MasterConflict = {
  bookingId: string
  masterName: string
  clientName: string | null
  startsAt: string
  endsAt: string
}

export type BusyInterval = { bookingId: string; startsAt: string; endsAt: string; clientName: string | null }

const KZ_OFFSET_MS = 5 * 60 * 60 * 1000
const MINUTE_MS = 60 * 1000

const masterKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase()

/** Минуты услуг салона; пустые и нечисловые «Минут» пропускаются. */
export function serviceMinutesMap(services: unknown): ServiceMinutes {
  const out: ServiceMinutes = {}
  if (!Array.isArray(services)) return out
  for (const s of services) {
    if (!s || typeof s !== 'object') continue
    const rec = s as Record<string, unknown>
    if (typeof rec.name !== 'string' || !rec.name.trim()) continue
    const raw = typeof rec.duration === 'number' ? String(rec.duration) : typeof rec.duration === 'string' ? rec.duration.replace(/\s+/g, '') : ''
    if (!/^\d{1,4}$/.test(raw)) continue
    const n = Number(raw)
    if (n > 0) out[serviceKey(rec.name)] = n
  }
  return out
}

/** Минуты услуги по названию или null, если владелец их не указал. */
export function minutesForService(serviceName: string, serviceMinutes: ServiceMinutes): number | null {
  if (typeof serviceName !== 'string') return null
  return serviceMinutes[serviceKey(serviceName)] ?? null
}

/** Длительность записи: своя, иначе услуги, иначе DEFAULT_BOOKING_MINUTES. */
export function bookingMinutes(b: Pick<SlotBooking, 'duration_minutes' | 'service_name'>, serviceMinutes: ServiceMinutes): number {
  if (typeof b.duration_minutes === 'number' && b.duration_minutes > 0) return b.duration_minutes
  return minutesForService(b.service_name, serviceMinutes) ?? DEFAULT_BOOKING_MINUTES
}

const endOf = (b: SlotBooking, sm: ServiceMinutes) => new Date(b.starts_at).getTime() + bookingMinutes(b, sm) * MINUTE_MS

function sameMasterActive(b: SlotBooking, master: string, excludeId?: string): boolean {
  return b.status !== 'cancelled' && b.id !== excludeId && !!b.master_name && masterKey(b.master_name) === master
}

/**
 * Первая по времени действующая запись того же мастера, которая пересекается с
 * [startsAt, startsAt + minutes). excludeId: переносимая запись сама себе не мешает.
 */
export function findMasterConflict(
  bookings: SlotBooking[],
  candidate: { masterName: string | null; startsAt: string; minutes: number; excludeId?: string },
  serviceMinutes: ServiceMinutes,
): MasterConflict | null {
  if (!candidate.masterName || !candidate.masterName.trim()) return null
  const master = masterKey(candidate.masterName)
  const start = new Date(candidate.startsAt).getTime()
  const end = start + candidate.minutes * MINUTE_MS
  if (Number.isNaN(start)) return null
  const hits = bookings
    .filter((b) => sameMasterActive(b, master, candidate.excludeId))
    .filter((b) => new Date(b.starts_at).getTime() < end && start < endOf(b, serviceMinutes))
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())
  const b = hits[0]
  if (!b) return null
  return {
    bookingId: b.id,
    masterName: b.master_name as string,
    clientName: b.client_name?.trim() || null,
    startsAt: new Date(b.starts_at).toISOString(),
    endsAt: new Date(endOf(b, serviceMinutes)).toISOString(),
  }
}

/** Действующие записи мастера, которые начинаются в этот день по Алматы (YYYY-MM-DD), по порядку. */
export function masterBusyIntervals(
  bookings: SlotBooking[],
  masterName: string,
  dayKey: string,
  serviceMinutes: ServiceMinutes,
  excludeId?: string,
): BusyInterval[] {
  if (!masterName.trim()) return []
  const master = masterKey(masterName)
  return bookings
    .filter((b) => sameMasterActive(b, master, excludeId) && almatyDayKey(b.starts_at) === dayKey)
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())
    .map((b) => ({
      bookingId: b.id,
      startsAt: new Date(b.starts_at).toISOString(),
      endsAt: new Date(endOf(b, serviceMinutes)).toISOString(),
      clientName: b.client_name?.trim() || null,
    }))
}

function almatyDayKey(iso: string): string {
  return new Date(new Date(iso).getTime() + KZ_OFFSET_MS).toISOString().slice(0, 10)
}

/** «15:00» по Алматы. */
export function almatyHm(iso: string): string {
  return new Date(new Date(iso).getTime() + KZ_OFFSET_MS).toISOString().slice(11, 16)
}

const range = (i: { startsAt: string; endsAt: string }) => `${almatyHm(i.startsAt)}–${almatyHm(i.endsAt)}`

// Имя мастера стоит в начале и не склоняется: «Занято у Ларисы» для любого имени не построить.
// kk-строка вычитана основателем 28.12.2026.
export function masterBusyLine(masterName: string, intervals: { startsAt: string; endsAt: string }[], lang: 'ru' | 'kk'): string {
  const list = intervals.map(range).join(', ')
  return lang === 'kk' ? `${masterName}: ${list} аралығы бос емес` : `${masterName}: занято ${list}`
}

// kk-строка подтверждена основателем 28.12.2026. Имя клиента не склоняется, поэтому «клиент: …».
export function masterBusyMessage(c: MasterConflict, lang: 'ru' | 'kk'): string {
  const who = c.clientName ? `, ${c.clientName}` : ''
  const whoKk = c.clientName ? `, клиент: ${c.clientName}` : ''
  return lang === 'kk'
    ? `${c.masterName}: бұл уақытта жазылу бар, ${range(c)} аралығы${whoKk}. Басқа уақытты немесе шеберді таңдаңыз.`
    : `${c.masterName}: в это время уже есть запись ${range(c)}${who}. Выберите другое время или мастера.`
}

/** Тело ответа 409: форма собирает из conflict строку на своём языке. */
export function masterBusyPayload(c: MasterConflict, error: string) {
  return {
    error,
    code: 'master_busy' as const,
    conflict: { masterName: c.masterName, clientName: c.clientName, startsAt: c.startsAt, endsAt: c.endsAt, start: almatyHm(c.startsAt), end: almatyHm(c.endsAt) },
  }
}
