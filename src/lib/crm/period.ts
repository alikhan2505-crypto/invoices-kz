// src/lib/crm/period.ts
// Время CRM (спецификация 3.5, план 2.1 и 2.6). Только 'Asia/Almaty':
// period = (doc_date at time zone 'Asia/Almaty')::date считает Postgres, а этот
// модуль повторяет то же правило в браузере через Intl (те же данные tzdata),
// поэтому живая панель и сервер относят документ к одному дню.
// Казахстан на UTC+5 с 01.03.2024. После этой даты сдвиг постоянный и берётся отсюда, а не из
// Intl: устройство со старыми данными поясов до сих пор считает Алматы UTC+6 и отнесло бы полночь
// 1 декабря к ноябрю. Для более ранних дат Intl даёт исторический сдвиг (+06:00).

export const CRM_TZ = 'Asia/Almaty'

const HOUR = 3600_000
/** 01.03.2024 00:00 по прежнему времени (UTC+6): с этого момента Алматы живёт по UTC+5. */
const UTC5_SINCE = Date.UTC(2024, 1, 29, 18)

let fmt: Intl.DateTimeFormat | null = null
function almatyFormat(): Intl.DateTimeFormat {
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: CRM_TZ,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    })
  }
  return fmt
}

interface Wall {
  y: number
  mo: number
  d: number
  h: number
  mi: number
  s: number
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

// Дата-время без зоны JS читает в поясе машины: результат зависел бы от браузера.
const ZONELESS = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/

function toInstant(at: string | Date): number {
  if (typeof at === 'string' && ZONELESS.test(at.trim())) {
    throw new RangeError(`crm/period: date-time without a zone: ${at} (use localInputToIso)`)
  }
  const ms = (typeof at === 'string' ? new Date(at) : at).getTime()
  if (!Number.isFinite(ms)) throw new RangeError(`crm/period: invalid date: ${String(at)}`)
  return ms
}

function wallAt(ms: number): Wall {
  if (ms >= UTC5_SINCE) {
    const d = new Date(ms + 5 * HOUR)
    return {
      y: d.getUTCFullYear(),
      mo: d.getUTCMonth() + 1,
      d: d.getUTCDate(),
      h: d.getUTCHours(),
      mi: d.getUTCMinutes(),
      s: d.getUTCSeconds(),
    }
  }
  const parts: Record<string, string> = {}
  for (const p of almatyFormat().formatToParts(new Date(ms))) parts[p.type] = p.value
  return {
    y: Number(parts.year),
    mo: Number(parts.month),
    d: Number(parts.day),
    h: Number(parts.hour) % 24,
    mi: Number(parts.minute),
    s: Number(parts.second),
  }
}

function wallToUtcMs(w: Wall): number {
  return Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi, w.s)
}

/** Сдвиг Алматы относительно UTC в миллисекундах в момент `ms`. */
function offsetAt(ms: number): number {
  const whole = Math.floor(ms / 1000) * 1000
  return wallToUtcMs(wallAt(whole)) - whole
}

/** 'YYYY-MM-DD' по Алматы. */
export function almatyDate(at: string | Date): string {
  const w = wallAt(toInstant(at))
  return `${pad(w.y, 4)}-${pad(w.mo)}-${pad(w.d)}`
}

/** 'YYYY-MM' по Алматы. */
export function almatyMonth(at: string | Date): string {
  return almatyDate(at).slice(0, 7)
}

/** '2026-11' → { from: '2026-11-01', to: '2026-11-30' } */
export function monthBounds(ym: string): { from: string; to: string } {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(ym)
  if (!m) throw new RangeError(`crm/period: month must be YYYY-MM: ${ym}`)
  const y = Number(m[1])
  const mo = Number(m[2])
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate()
  return { from: `${m[1]}-${m[2]}-01`, to: `${m[1]}-${m[2]}-${pad(last)}` }
}

function formatOffset(offMs: number): string {
  const sign = offMs < 0 ? '-' : '+'
  const mins = Math.round(Math.abs(offMs) / 60000)
  return `${sign}${pad(Math.floor(mins / 60))}:${pad(mins % 60)}`
}

/** 'YYYY-MM-DDTHH:mm[:ss]' по Алматы (значение <input type="datetime-local">) → ISO со сдвигом, '+05:00'. */
export function localInputToIso(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(local.trim())
  if (!m) throw new RangeError(`crm/period: expected YYYY-MM-DDTHH:mm: ${local}`)
  const w: Wall = {
    y: Number(m[1]),
    mo: Number(m[2]),
    d: Number(m[3]),
    h: Number(m[4]),
    mi: Number(m[5]),
    s: m[6] ? Number(m[6]) : 0,
  }
  const wallMs = wallToUtcMs(w)
  const check = new Date(wallMs)
  if (
    w.h > 23 ||
    w.mi > 59 ||
    w.s > 59 ||
    check.getUTCFullYear() !== w.y ||
    check.getUTCMonth() !== w.mo - 1 ||
    check.getUTCDate() !== w.d
  ) {
    throw new RangeError(`crm/period: invalid local date-time: ${local}`)
  }
  // Сдвиг ищется двумя шагами: догадка по UTC+5, затем уточнение в найденный момент.
  let off = offsetAt(wallMs - 5 * HOUR)
  const off2 = offsetAt(wallMs - off)
  if (off2 !== off) off = off2
  return `${pad(w.y, 4)}-${pad(w.mo)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}:${pad(w.s)}${formatOffset(off)}`
}

/** ISO-момент → 'YYYY-MM-DDTHH:mm' по Алматы для <input type="datetime-local">. */
export function isoToLocalInput(iso: string): string {
  const w = wallAt(toInstant(iso))
  return `${pad(w.y, 4)}-${pad(w.mo)}-${pad(w.d)}T${pad(w.h)}:${pad(w.mi)}`
}

/** '2026-11-27' → '27.11.2026' (один вид даты на всех языках, как в документах РК). */
export function formatDay(ymd: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : ymd
}

/** ISO-момент → '27.11.2026 12:00' по Алматы. */
export function formatDateTime(iso: string): string {
  const local = isoToLocalInput(iso)
  return `${formatDay(local.slice(0, 10))} ${local.slice(11)}`
}

/** Сдвиг месяца: ('2026-01', -1) → '2025-12'. */
export function shiftMonth(ym: string, delta: number): string {
  monthBounds(ym) // проверка формата
  const n = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5)) - 1 + delta
  return `${pad(Math.floor(n / 12), 4)}-${pad((n % 12) + 1)}`
}
