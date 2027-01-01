// Свободное время для агента салона. Считает код, а не модель: 01.01.2027 агент на «до этой записи можно?»
// придумал времена на завтра, хотя спросили про сегодня. Чистые функции, время по Алматы (UTC+5).
//
// Между клиентами одного мастера нужен перерыв (убрать стол, отдохнуть). Он действует только здесь, в пути
// агента: сотрудник в планировщике ставит записи вплотную, как хочет (planner/bookingConflict.ts).

export const SLOT_STEP_MIN = 15
export const DEFAULT_BREAK_MIN = 15
const MINUTE = 60_000
// Часов работы нет: раннее утро и поздний вечер не предлагаем, и только рядом с просьбой клиента.
const DAY_FROM = 9 * 60
const DAY_TO = 22 * 60
const NEAR_MIN = 240

/** salon.breakMinutes: целое 0–120, иначе 15. */
export function breakMinutesOf(value: unknown): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d{1,3}$/.test(value.trim()) ? Number(value) : NaN
  return Number.isInteger(n) && n >= 0 && n <= 120 ? n : DEFAULT_BREAK_MIN
}

export const midnight = (day: string) => new Date(`${day}T00:00:00+05:00`).getTime()
export const hmOf = (min: number) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`

// ── часы работы ──

export interface OpenHours { from: number; to: number }
/** По дням недели, воскресенье первым. null: в этот день закрыто. */
export type WeekHours = (OpenHours | null)[]

const DAYS: [RegExp, number][] = ([
  ['воскресенье|воскр|вс|жексенбі|жс|sunday|sun', 0], ['понедельник|пн|дүйсенбі|дс|monday|mon', 1], ['вторник|вт|сейсенбі|сс|tuesday|tues|tue', 2],
  ['среда|ср|сәрсенбі|wednesday|wed', 3], ['четверг|чт|бейсенбі|бс|thursday|thurs|thu', 4], ['пятница|пт|жұма|жм|friday|fri', 5], ['суббота|сб|сенбі|сн|saturday|sat', 6],
] as [string, number][]).map(([names, n]) => [new RegExp(`^(?:${names})$`, 'u'), n])
const dayOf = (word: string) => DAYS.find(([re]) => re.test(word))?.[1]

const CLOCK = '(\\d{1,2})(?:[:.](\\d{2}))?'
const SPAN = new RegExp(`(?:(?<!\\p{L})с\\s*)?${CLOCK}\\s*(?:-|до)\\s*${CLOCK}`, 'u')
const NOISE = /(?<!\p{L})(?:часы\s+работы|режим\s+работы|график|работаем|работает|открыто|ежедневно|каждый\s+день|без\s+выходных|күн\s+сайын|daily|every\s+day|и|с|по)(?!\p{L})/gu
const CLOSED = /(?<!\p{L})(?:выходн\p{L}*|закрыто|не\s+работаем|демалыс|closed)(?!\p{L})/u

/**
 * «10:00–20:00», «Пн–Сб 10–20», «Пн-Пт 9:00-19:00; Сб 10:00-17:00; Вс выходной». Не разобралось хоть что-то:
 * null, тогда часы неизвестны, и придумывать по ним времена нельзя.
 */
export function parseWorkingHours(text: string | null | undefined): WeekHours | null {
  const t = (text ?? '').toLowerCase().replace(/[–—−]/g, '-').replace(/\s+/g, ' ').trim()
  if (!t) return null
  if (/^(?:круглосуточно|24\s*\/\s*7|тәулік бойы)\.?$/u.test(t)) return Array.from({ length: 7 }, () => ({ from: 0, to: 24 * 60 }))
  const week: (OpenHours | null | undefined)[] = Array(7).fill(undefined)
  let waiting: number[] = []
  let any = false
  // «Пн, Ср, Пт 10-20»: дни через запятую ждут часов, которые стоят после последнего.
  for (const part of t.split(/[,;\n]/)) {
    const span = part.match(SPAN)
    const closed = CLOSED.test(part)
    const words = (span ? part.replace(span[0], ' ') : part).replace(CLOSED, ' ').replace(NOISE, ' ').replace(/[.:]/g, ' ').replace(/\s*-\s*/g, '-').trim()
    const days: number[] = []
    for (const word of words.split(/[\s]+/).filter(Boolean)) {
      const ends = word.split('-').filter(Boolean).map(dayOf)
      if (ends.length === 0 || ends.length > 2 || ends.some(d => d === undefined)) return null
      const [a, b = a] = ends as number[]
      for (let d = a; ; d = (d + 1) % 7) { days.push(d); if (d === b) break }
    }
    waiting.push(...days)
    if (!span && !closed) { if (part.trim() && days.length === 0) return null; continue }
    if (span && closed) return null
    let hours: OpenHours | null = null
    if (span) {
      const [h1, m1, h2, m2] = span.slice(1).map(x => Number(x ?? 0))
      if (h1 > 23 || h2 > 24 || m1 > 59 || m2 > 59 || h1 * 60 + m1 >= h2 * 60 + m2) return null
      hours = { from: h1 * 60 + m1, to: h2 * 60 + m2 }
      any = true
    }
    const list = waiting.length > 0 ? waiting : closed ? [] : [0, 1, 2, 3, 4, 5, 6]
    if (list.length === 0 || list.some(d => week[d] !== undefined)) return null
    for (const d of list) week[d] = hours
    waiting = []
  }
  return any && waiting.length === 0 ? week.map(h => h ?? null) : null
}

// ── окна ──

/** Занятое время мастера, мс. */
export interface BusyTime { master: string; from: number; to: number }

export interface DayQuery {
  /** «2027-01-01» по Алматы. */
  day: string
  minutes: number
  /** Кто может принять: хватает одного свободного. */
  masters: string[]
  busy: BusyTime[]
  breakMin: number
  hours: WeekHours | null
  now: number
}

const key = (name: string) => name.trim().replace(/\s+/g, ' ').toLowerCase()
/** Занятость, которая не даёт мастеру принять клиента в это время (с перерывом до и после). */
export const blocks = (q: Pick<DayQuery, 'busy' | 'breakMin'>, master: string, from: number, minutes: number): BusyTime | undefined =>
  q.busy.find(b => key(b.master) === key(master) && from < b.to + q.breakMin * MINUTE && b.from < from + (minutes + q.breakMin) * MINUTE)

const weekday = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay()
/** undefined: часы неизвестны, null: закрыто. */
export const openOn = (hours: WeekHours | null, day: string): OpenHours | null | undefined => (hours ? hours[weekday(day)] : undefined)

/** Услуга помещается в часы работы. from: минуты от полуночи. Часы неизвестны: мешать нечему. */
export function insideHours(hours: WeekHours | null, day: string, from: number, minutes: number): boolean {
  const open = openOn(hours, day)
  return open === undefined || (open !== null && from >= open.from && from + minutes <= open.to)
}

/** Все свободные начала дня, минуты от полуночи, с шагом 15 минут. */
export function freeStarts(q: DayQuery): number[] {
  const known = openOn(q.hours, q.day)
  if (known === null || q.masters.length === 0) return []
  const open = known ?? { from: DAY_FROM, to: DAY_TO }
  const zero = midnight(q.day)
  const out: number[] = []
  for (let t = Math.ceil(open.from / SLOT_STEP_MIN) * SLOT_STEP_MIN; t + q.minutes <= open.to; t += SLOT_STEP_MIN) {
    const at = zero + t * MINUTE
    if (at > q.now && q.masters.some(m => !blocks(q, m, at, q.minutes))) out.push(t)
  }
  return out
}

export interface Nearby { before: number[]; after: number[] }
// Ближайшее первым, второе заметно дальше и на ровном времени: «16:15, ещё раньше 15:00», а не «16:15 и 16:00».
function spread(list: number[]): number[] {
  if (list.length === 0) return []
  const next = list.find(t => Math.abs(t - list[0]) >= 60 && t % 30 === 0)
  return next === undefined ? [list[0]] : [list[0], next]
}

/** Ближайшее свободное время до и после просьбы клиента. */
export function nearby(q: DayQuery, asked: number): Nearby {
  const free = freeStarts(q).filter(t => q.hours || Math.abs(t - asked) <= NEAR_MIN)
  return { before: spread(free.filter(t => t < asked).reverse()), after: spread(free.filter(t => t > asked)) }
}

/** Два варианта для клиента: с обеих сторон, а если с одной стороны нет, оба с другой. */
export function pickTwo({ before, after }: Nearby): number[] {
  const two = before.length && after.length ? [before[0], after[0]] : [...before, ...after].slice(0, 2)
  return two.sort((a, b) => a - b)
}

/** Свободное время дня промежутками: в каждом годится любое начало с шагом 15 минут. */
export function freeRanges(q: DayQuery): [number, number][] {
  const out: [number, number][] = []
  for (const t of freeStarts(q)) {
    const last = out[out.length - 1]
    if (last && t - last[1] === SLOT_STEP_MIN) last[1] = t
    else out.push([t, t])
  }
  return out
}

/**
 * Свободное время дня для модели: «13:45–16:15, с 19:45. Ближе всего к занятому: 16:15 или 19:45, ещё раньше
 * 15:00». null: сказать нечего (часы работы неизвестны и записей нет), пусть время назовёт клиент.
 */
export function dayText(q: DayQuery): string | null {
  const open = openOn(q.hours, q.day)
  if (open === null) return 'салон не работает'
  const ranges = freeRanges(q)
  const zero = midnight(q.day)
  const taken = q.busy.some(b => q.masters.some(m => key(m) === key(b.master)) && b.to > Math.max(zero, q.now) && b.from < zero + 24 * 60 * MINUTE)
  if (open === undefined && !taken) return null
  if (ranges.length === 0) return 'свободного времени нет'
  const text = ranges.map(([a, b]) => {
    // Край наших «разумных границ», а не настоящих часов работы: как факт его не называем.
    const from = open === undefined && a === DAY_FROM
    const to = open === undefined && b + SLOT_STEP_MIN + q.minutes > DAY_TO
    return from && to ? 'весь день' : from ? `до ${hmOf(b)}` : to ? `с ${hmOf(a)}` : a === b ? hmOf(a) : `${hmOf(a)}–${hmOf(b)}`
  }).join(', ')
  const near = ranges.slice(0, -1).map(([a, b], i) => {
    const earlier = spread(Array.from({ length: (b - a) / SLOT_STEP_MIN + 1 }, (_, k) => b - k * SLOT_STEP_MIN))[1]
    return `${hmOf(b)} или ${hmOf(ranges[i + 1][0])}${earlier === undefined ? '' : `, ещё раньше ${hmOf(earlier)}`}`
  }).slice(0, 2)
  return `${text}${near.length ? `; ближе всего к занятому ${near.join('; ')}` : ''}`
}
