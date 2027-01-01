import type { SupabaseClient } from '@supabase/supabase-js'
import { almatyHm, bookingMinutes, DEFAULT_BOOKING_MINUTES, minutesForService, serviceMinutesMap, type ServiceMinutes } from '@/lib/planner/bookingConflict'
import { linkedToServices } from '@/lib/planner/bookingForm'
import { doersOf } from './bookingMaster'
import { durationText, moneyText } from './bookingTexts'
import { breakMinutesOf, dayText, parseWorkingHours, type BusyTime, type WeekHours } from './freeSlots'
import { busyTimes } from './freeSlotsDb'
import { almatyDay } from './bookingTime'
import { serviceKey } from '@/lib/salonCrm/price'

export type SalonInfo = {
  siteId: string
  name: string
  services: string[]
  // «Маникюр: 6 000 ₸, 1 час», только услуги с заполненной ценой или минутами.
  servicePrices?: string[]
  masters: string[]
  // Из мастера салона это «услуга → мастера», у салона админа свои категории («Ногти»):
  // различает linkedToServices (planner/bookingForm.ts).
  masterCategories: { name: string; masters: string[] }[]
  workingHours?: string
  // Часы, по которым считается свободное время: салона, а если их там нет, из описания агента (replyContext.ts).
  hoursText?: string
  // Перерыв между клиентами одного мастера, минут. Действует только для агента.
  breakMinutes?: number
  // Занятое время мастеров для расчёта окон, без ограничения в 50 строк. Нет: база не ответила.
  busy?: BusyTime[]
  // Цена и длительность услуги словами (ключ serviceKey): образец ответа в инструменте записи.
  costs?: Record<string, { price?: string; time?: string }>
  // Конец слота (длительность записи, иначе услуги, иначе 60 минут): находка основателя 28.12,
  // агент видел только начала и мог предложить время внутри чужой записи.
  upcomingBookings: { startsAt: string; endsAt?: string; masterName: string | null }[]
  // «Минут» услуг из мастера салона (ключ serviceKey): проверка пересечения записей мастера.
  serviceMinutes?: ServiceMinutes
}

const DIGITS_RE = /^\d+$/

// Одни цифры становятся «9 000 ₸» и «1,5 часа», готовый текст владельца («от 5 000 ₸», «90 мин») идёт как есть.
function withUnit(value: unknown, unit: (digits: string) => string): string | null {
  const text = typeof value === 'number' || typeof value === 'string' ? String(value).trim() : ''
  const digits = text.replace(/\s+/g, '')
  if (!DIGITS_RE.test(digits)) return text || null
  return Number(digits) > 0 ? unit(digits) : null
}

function serviceCosts(services: unknown): { name: string; price?: string; time?: string }[] {
  if (!Array.isArray(services)) return []
  return services.flatMap((s) => {
    if (!s || typeof s !== 'object') return []
    const rec = s as Record<string, unknown>
    const price = withUnit(rec.price, moneyText) ?? undefined
    const time = withUnit(rec.duration, d => durationText(Number(d))) ?? undefined
    return rec.name && (price || time) ? [{ name: String(rec.name), price, time }] : []
  })
}

// Записи, которые уже идут, тоже занимают мастера: начало у них в прошлом, поэтому смотрим сутки назад.
const LOOKBACK_MS = 24 * 60 * 60 * 1000
// Больше строк список занятого в промпте не показывает. Окна считаются по всем.
const SHOWN_BOOKINGS = 50

// Loads a salon's own services/masters/hours (+ this week's confirmed
// bookings, so the model can avoid proposing an already-taken slot) for
// injection into the prompt -- same best-effort, never-throw contract as
// loadAgentCatalog (catalogContext.ts): any failure here must never break
// the reply pipeline, it just omits the block.
export async function loadAgentSalonInfo(
  supabase: SupabaseClient,
  siteId: string,
): Promise<SalonInfo | null> {
  try {
    const { data: site } = await supabase.from('salon_sites').select('salon').eq('id', siteId).maybeSingle()
    if (!site?.salon || typeof site.salon !== 'object' || Array.isArray(site.salon)) return null
    const salon = site.salon as Record<string, unknown>

    const name = typeof salon.name === 'string' ? salon.name : ''
    const services = Array.isArray(salon.services)
      ? salon.services
          .map((s) => (s && typeof s === 'object' ? String((s as Record<string, unknown>).name || '') : ''))
          .filter(Boolean)
      : []
    const masters = Array.isArray(salon.masters) ? salon.masters.filter((m): m is string => typeof m === 'string') : []
    const masterCategories = Array.isArray(salon.masterCategories)
      ? salon.masterCategories
          .map((c) => {
            if (!c || typeof c !== 'object') return null
            const cat = c as Record<string, unknown>
            const catName = typeof cat.name === 'string' ? cat.name : ''
            const catMasters = Array.isArray(cat.masters) ? cat.masters.filter((m): m is string => typeof m === 'string') : []
            return catName && catMasters.length ? { name: catName, masters: catMasters } : null
          })
          .filter((c): c is { name: string; masters: string[] } => c !== null)
      : []
    const workingHours = typeof salon.workingHours === 'string' ? salon.workingHours : undefined
    const serviceMinutes = serviceMinutesMap(salon.services)

    const weekAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString()
    const { data: bookings, error: bookingsError } = await supabase
      .from('salon_bookings')
      .select('starts_at, master_name, service_name, duration_minutes')
      .eq('site_id', siteId)
      .neq('status', 'cancelled')
      .gte('starts_at', new Date(Date.now() - LOOKBACK_MS).toISOString())
      .lte('starts_at', weekAhead)
      .order('starts_at', { ascending: true })
      .limit(1000)
    const costs = serviceCosts(salon.services)
    const rows = (bookings || []).filter((b) => new Date(b.starts_at).getTime() + bookingMinutes(b, serviceMinutes) * 60_000 > Date.now())

    return {
      siteId,
      name,
      services,
      servicePrices: costs.map((c) => `${c.name}: ${[c.price, c.time].filter(Boolean).join(', ')}`),
      costs: Object.fromEntries(costs.map(({ name: n, price, time }) => [serviceKey(n), { price, time }])),
      masters,
      masterCategories,
      workingHours,
      hoursText: workingHours?.trim() || undefined,
      breakMinutes: breakMinutesOf(salon.breakMinutes),
      ...(bookingsError ? {} : { busy: busyTimes(rows, serviceMinutes) }),
      upcomingBookings: rows.map((b) => ({
        startsAt: b.starts_at,
        endsAt: new Date(new Date(b.starts_at).getTime() + bookingMinutes(b, serviceMinutes) * 60 * 1000).toISOString(),
        masterName: b.master_name,
      })),
      serviceMinutes,
    }
  } catch {
    return null
  }
}

// Almaty "now" as a Date whose UTC getters read as Almaty local time -- the
// same fixed +05:00 shift bookingDrafts.ts uses, just kept as a Date here
// instead of a string so both the date AND the weekday can be read off it.
function almatyNow(offsetDays = 0): Date {
  return new Date(Date.now() + 5 * 60 * 60 * 1000 + offsetDays * 24 * 60 * 60 * 1000)
}

const WEEKDAY_RU = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота']

// Exported for its own colocated test (cross-checked against Intl's
// independent weekday calculation, not just re-asserting this same table)
// -- same exception this codebase already makes for other pure pieces of
// an otherwise time-dependent module.
export function formatWithWeekday(d: Date): string {
  return `${d.toISOString().slice(0, 10)} (${WEEKDAY_RU[d.getUTCDay()]})`
}

// Live incident 18.09.2026, round two: after the date/weekday fix below,
// the model correctly resolved "пятница" to today's date -- but a
// customer asked at 21:58 for "пятница в 15:00" (today, 7 hours ago) and
// the model confirmed it as if it were a normal future slot, having never
// been told what time it currently is, only what date. Fixed by handing
// over the current time alongside the date; validateBookingInput
// (bookingDrafts.ts) is the real backstop that refuses it server-side
// regardless of what the model does with this.
function formatWithTime(d: Date): string {
  const hh = String(d.getUTCHours()).padStart(2, '0')
  const mm = String(d.getUTCMinutes()).padStart(2, '0')
  return `${formatWithWeekday(d)}, ${hh}:${mm}`
}

// Live incident 18.09.2026: given only a bare "Сегодняшняя дата: 2026-09-18"
// with no weekday, the model was asked to book "пятница" and answered with
// a date that wasn't even a Friday -- a Haiku-tier model reliably computing
// day-of-week arithmetic from an ISO date alone is not a safe assumption
// for something that decides which day a real customer shows up on. Fix:
// never make the model calculate a date at all -- hand it a ready lookup
// table for the next two weeks (each date with its weekday spelled out) so
// "пятница"/"завтра"/"через неделю" is a read, not a computation.
function nextTwoWeeksTable(): string {
  return Array.from({ length: 14 }, (_, i) => formatWithWeekday(almatyNow(i))).join(', ')
}

// Свободное время на сегодня и завтра по услугам. Услуги с одними мастерами и длительностью идут вместе.
// Мастера услуги неизвестны: окон нет, обещать нечего.
function freeTimeLines(info: SalonInfo): string[] {
  const { busy } = info
  if (!linkedToServices(info) || !busy) return []
  const hours: WeekHours | null = parseWorkingHours(info.hoursText)
  const groups = new Map<string, { names: string[]; masters: string[]; minutes: number }>()
  for (const s of info.services) {
    const masters = doersOf(info, s)
    if (masters.length === 0) continue
    const minutes = minutesForService(s, info.serviceMinutes ?? {}) ?? DEFAULT_BOOKING_MINUTES
    const key = `${masters.join('|')}/${minutes}`
    const group = groups.get(key) ?? { names: [], masters, minutes }
    group.names.push(s)
    groups.set(key, group)
  }
  const now = Date.now()
  const day = (title: string, at: number, g: { masters: string[]; minutes: number }) =>
    `${title}: ${dayText({ day: almatyDay(at), minutes: g.minutes, masters: g.masters, busy, breakMin: info.breakMinutes ?? breakMinutesOf(undefined), hours, now }) ?? 'записей нет, часы работы не указаны, сам время не называй, спроси, когда удобно'}`
  return [...groups.values()].slice(0, MAX_FREE_LINES).map(g => `- ${g.names.join(', ')}. ${day('сегодня', now, g)}. ${day('завтра', now + 24 * 60 * 60 * 1000, g)}.`)
}
const MAX_FREE_LINES = 15

// Pure formatter -- mirrors buildCatalogBlock's shape (promptContext.ts).
// Kept OUT of the universal businessContextLine so every non-salon agent's
// prompt stays byte-for-byte unchanged; callers append this only when the
// agent has salon_site_id set.
//
// Про сегодняшнее время сказано с обеих сторон границы: 31.12.2026 в 11:40 на просьбу «сегодня на 3 часа
// дня» агент ответил «это совсем скоро, могу предложить завтра». Прежняя строка говорила только, когда
// отказывать («сначала уточни другое время»), и модель распространила это на любое время сегодня.
export function buildSalonBlock(info: SalonInfo): string {
  const now = almatyNow(0)
  const hm = now.toISOString().slice(11, 16)
  const lines = [
    `Сейчас: ${formatWithTime(now)} (часовой пояс салона: Алматы, UTC+5). Время сегодня позже ${hm} ещё не прошло: если оно в часы работы и не занято, это обычное время для записи, даже если до него меньше часа. Принимай его сразу, не отговаривай и не предлагай вместо него другой день. Время сегодня раньше ${hm} уже прошло: его не подтверждай, спроси другое.`,
    `Даты на ближайшие две недели по дням недели: ${nextTwoWeeksTable()}. Когда клиент называет день недели, "завтра", "послезавтра" или "через неделю" -- бери ТОЧНУЮ дату из этого списка, никогда не вычисляй её самостоятельно.`,
  ]
  if (info.services.length) lines.push(`Услуги: ${info.services.join(', ')}.`)
  // Отдельной строкой, а не в скобках у названия: название из этого списка модель передаёт в запись,
  // и оно должно совпасть с услугой салона буква в букву.
  if (info.servicePrices?.length) lines.push(`Цены и длительность услуг: ${info.servicePrices.join('; ')}. Если в описании указаны другие цены или длительность услуг, верны эти. Правило про цены только из каталога относится к товарам, а не к услугам. Если цены услуги здесь и в описании нет, не выдумывай её, скажи, что уточнишь.`)
  if (info.masters.length) lines.push(`Мастера: ${info.masters.join(', ')}.`)
  if (linkedToServices(info)) {
    const doers = info.services.map((s) => ({ s, who: doersOf(info, s) }))
    const known = doers.filter((d) => d.who.length > 0).map((d) => `${d.s}: ${d.who.join(', ')}`)
    const unknown = doers.filter((d) => d.who.length === 0).map((d) => d.s)
    if (known.length) lines.push(`Кто какую услугу делает: ${known.join('; ')}. Другого мастера на эти услуги не предлагай.`)
    if (unknown.length) lines.push(`Услуги, у которых мастер не указан: ${unknown.join(', ')}. Записывай на них как обычно, но мастера сам не называй: его выберет салон.`)
  }
  if (info.workingHours) lines.push(`Часы работы: ${info.workingHours}. Если в описании указаны другие часы, верны эти.`)
  if (info.upcomingBookings.length) {
    const busy = info.upcomingBookings.slice(0, SHOWN_BOOKINGS)
      .map((b) => {
        const start = new Date(b.startsAt).toLocaleString('ru-KZ', { timeZone: 'Asia/Almaty', dateStyle: 'short', timeStyle: 'short' })
        const when = b.endsAt ? `${start}–${almatyHm(b.endsAt)}` : start
        return b.masterName ? `${when} (${b.masterName})` : when
      })
      .join('; ')
    lines.push(`Уже занятые слоты на ближайшую неделю: ${busy}. У мастера не предлагай время, которое пересекается с его занятым слотом.`)
  }
  const free = freeTimeLines(info)
  if (free.length) lines.push(`Свободное время для начала записи (посчитано с учётом длительности и перерыва между клиентами):\n${free.join('\n')}\nТам, где время указано, другое время не свободно. Где сказано спросить, время называет сам клиент.`)
  return `Данные салона «${info.name}»:\n${lines.join('\n')}`
}
