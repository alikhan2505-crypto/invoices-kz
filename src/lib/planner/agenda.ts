// Данные экрана планировщика: заявки ИИ-агента и расписание. Загрузка и слияние с тем, что уже на экране.
import type { ServiceMinutes } from './bookingConflict'
import { UnauthorizedError } from './autoRefresh'

export type Draft = {
  id: string
  service_name: string
  master_name: string | null
  starts_at: string
  duration_minutes: number | null
  customer_name: string | null
  customer_phone: string | null
  notes: string | null
  status: string
  error_message: string | null
  conversation_id: string
  channel: string | null
  created_at?: string
}

export type Booking = {
  id: string
  master_name: string | null
  service_name: string
  client_name: string | null
  client_phone: string | null
  starts_at: string
  duration_minutes: number | null
  status: string
  conversation_id: string | null
  source: string
  amount?: string | number | null
  created_at?: string
}

export type ScheduleData = {
  bookings: Booking[]
  services: string[]
  masters: string[]
  masterCategories: { name: string; masters: string[] }[]
  // «Минут» услуг салона: формы записи заранее показывают, когда мастер занят (находка основателя 28.12).
  serviceMinutes: ServiceMinutes
  crmLinked: boolean
  servicePrices: Record<string, number | null>
  nextStep: { key: 'agent'; count: number } | null
  // Звук новой заявки: пока основатель не посмотрел, только тем, кому открыт путь салона.
  soundAvailable: boolean
}

export type Agenda = ScheduleData & {
  drafts: Draft[]
  // «Сейчас» для вечерней сверки: фиксируется при загрузке расписания, а не в рендере.
  nowMs: number
  // Расписание пришло хотя бы раз; до этого на экране «Загрузка».
  loaded: boolean
  // Салон последнего полного ответа.
  salonId: string | null
}

// null: эта половина не пришла или не изменилась, на экране остаётся прежняя.
// В лёгком ответе опроса из расписания есть только записи. tag: его отпечаток, у полного ответа отпечатка нет.
export type AgendaResponse = {
  drafts: Draft[] | null
  schedule: ScheduleData | Pick<ScheduleData, 'bookings'> | null
  tag?: string | null
  // Время сервера и салон из куки: по ним звук отличает новое от того, чего экран просто не видел (newArrivals.ts).
  at?: string
  salonId?: string
}

export const EMPTY_AGENDA: Agenda = {
  drafts: [], bookings: [], services: [], masters: [], masterCategories: [], serviceMinutes: {},
  crmLinked: false, servicePrices: {}, nextStep: null, soundAvailable: false, nowMs: 0, loaded: false,
  salonId: null,
}

async function getJson(url: string, signal: AbortSignal): Promise<Record<string, unknown> | null> {
  const res = await fetch(url, { signal, cache: 'no-store' }).catch(() => null)
  if (res?.status === 401) throw new UnauthorizedError()
  if (!res?.ok) return null
  return res.json().catch(() => null)
}

const responseMeta = (body: Record<string, unknown> | null) => ({
  at: typeof body?.at === 'string' ? body.at : undefined,
  salonId: typeof body?.salonId === 'string' ? body.salonId : undefined,
})

export async function fetchAgenda(signal: AbortSignal): Promise<AgendaResponse & { schedule: ScheduleData | null }> {
  const [draftsBody, body] = await Promise.all([
    getJson('/api/planner/booking-drafts', signal),
    getJson('/api/planner/bookings', signal),
  ])
  const drafts = Array.isArray(draftsBody?.drafts) ? (draftsBody.drafts as Draft[]) : null
  const s = body as Partial<ScheduleData> | null
  const schedule: ScheduleData | null = Array.isArray(s?.bookings) ? {
    bookings: s.bookings,
    services: s.services || [],
    masters: s.masters || [],
    masterCategories: s.masterCategories || [],
    serviceMinutes: s.serviceMinutes || {},
    crmLinked: Boolean(s.crmLinked),
    servicePrices: s.servicePrices || {},
    nextStep: s.nextStep?.key === 'agent' ? s.nextStep : null,
    soundAvailable: s.soundAvailable === true,
  } : null
  if (!drafts && !schedule) throw new Error('planner refresh failed')
  return { drafts, schedule, ...responseMeta(body) }
}

// Фоновый опрос: один вызов сервера и 2-3 запроса к базе вместо двух вызовов и 6-10 запросов.
async function fetchLive(signal: AbortSignal, seen: string | null): Promise<AgendaResponse> {
  const body = await getJson(`/api/planner/bookings?view=live${seen ? `&seen=${encodeURIComponent(seen)}` : ''}`, signal)
  if (seen && body?.unchanged === true) return { drafts: null, schedule: null, tag: seen, ...responseMeta(body) }
  const drafts = Array.isArray(body?.drafts) ? (body.drafts as Draft[]) : null
  const bookings = Array.isArray(body?.bookings) ? (body.bookings as Booking[]) : null
  if (!drafts && !bookings) throw new Error('planner refresh failed')
  return { drafts, schedule: bookings && { bookings }, tag: drafts && bookings && typeof body?.tag === 'string' ? body.tag : null, ...responseMeta(body) }
}

// Справочники, цены и подсказка меняются редко: полный ответ при открытии, после действия человека и раз в
// столько. Не удался плановый: повтор через минуту, а заявки тем временем идут лёгкими ответами.
const FULL_EVERY_MS = 5 * 60_000
const FULL_RETRY_MS = 60_000

export function agendaSource() {
  let hasFull = false
  let fullDueAt = 0
  let seen: string | null = null
  return {
    load(signal: AbortSignal, { background, hidden }: { background: boolean; hidden: boolean }): Promise<AgendaResponse> {
      const now = Date.now()
      if (background && hasFull && (hidden || now < fullDueAt)) return fetchLive(signal, seen)
      fullDueAt = now + FULL_RETRY_MS
      return fetchAgenda(signal)
    },
    // Вызывать, когда ответ попал на экран: отпечаток описывает то, что человек видит. Полный ответ его
    // сбрасывает, иначе список, вернувшийся к прежнему виду, пришёл бы как «без изменений».
    applied(data: AgendaResponse) {
      seen = data.tag ?? null
      if (data.schedule && 'services' in data.schedule) {
        hasFull = true
        fullDueAt = Date.now() + FULL_EVERY_MS
      }
    },
  }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

// Маршрут расписания отвечает 200 с пустыми списками и crmLinked: false, когда не смог прочитать сам салон.
// Фоном такой ответ не принимаем: в открытой форме пропал бы список услуг, а с экрана блок сверки с
// вписанной суммой. Настоящая очистка видна после любого действия или при новом открытии.
function keepSalon(prev: Agenda, next: ScheduleData): ScheduleData {
  const out = { ...next }
  if (!next.services.length && !next.masters.length && (prev.services.length || prev.masters.length)) {
    out.services = prev.services
    out.masters = prev.masters
    out.masterCategories = prev.masterCategories
    out.serviceMinutes = prev.serviceMinutes
  }
  if (prev.crmLinked && !next.crmLinked) {
    out.crmLinked = true
    out.servicePrices = prev.servicePrices
  }
  return out
}

// Неизменённые части остаются теми же объектами, а если не изменилось ничего, возвращается сам prev:
// страница тогда не перерисовывается.
export function mergeAgenda(prev: Agenda, data: AgendaResponse, { background, nowMs }: { background: boolean; nowMs: number }): Agenda {
  const next: Agenda = { ...prev }
  if (data.drafts && !same(prev.drafts, data.drafts)) next.drafts = data.drafts
  if (data.schedule) {
    const schedule: Partial<ScheduleData> = background && 'services' in data.schedule ? keepSalon(prev, data.schedule) : { ...data.schedule }
    if ('services' in data.schedule) {
      const salonId = data.salonId ?? prev.salonId
      // Сбой проверки доступа приходит как false: открытый звук того же салона не прячем до перезагрузки.
      if (prev.soundAvailable && salonId === prev.salonId) schedule.soundAvailable = true
      next.salonId = salonId
    }
    for (const key of Object.keys(schedule) as (keyof ScheduleData)[]) {
      if (!same(prev[key], schedule[key])) Object.assign(next, { [key]: schedule[key] })
    }
    next.loaded = true
  }
  if (next.loaded) {
    // Время двигаем, только когда с прошлого раза началась ещё одна запись: иначе сверке нечего добавить.
    const started = next.bookings.some(b => {
      const t = new Date(b.starts_at).getTime()
      return b.status === 'confirmed' && t >= prev.nowMs && t < nowMs
    })
    if (started) next.nowMs = nowMs
  }
  return (Object.keys(next) as (keyof Agenda)[]).every(k => next[k] === prev[k]) ? prev : next
}
