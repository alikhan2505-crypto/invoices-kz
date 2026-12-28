import type { SupabaseClient } from '@supabase/supabase-js'
import { isDraftAgent, type SetupConnection } from '@/lib/aiAgent/setupWizard'

// «Путь салона»: шаги считаются по данным (есть запись, агент привязан к салону, учёт задан,
// сайт опубликован), а не по кликам. Шаги следующих частей пути помечены «скоро».

export type JourneyStepKey = 'planner' | 'first_booking' | 'agent' | 'accounting' | 'kaspi_qr' | 'site' | 'reminders'
export type JourneyState = 'done' | 'next' | 'todo' | 'soon'
export type JourneyFacts = { hasSalon: boolean; bookingCount: number; hasAgent: boolean; crmLinked: boolean; published: boolean }
export type JourneyStep = { key: JourneyStepKey; state: JourneyState }

export const JOURNEY_ORDER: JourneyStepKey[] = ['planner', 'first_booking', 'agent', 'accounting', 'kaspi_qr', 'site', 'reminders']
// Учёт (часть 3), Kaspi QR (4), сайт (5), напоминания (6): открываются своими частями.
const SOON = new Set<JourneyStepKey>(['accounting', 'kaspi_qr', 'site', 'reminders'])

export const NO_SALON_FACTS: JourneyFacts = { hasSalon: false, bookingCount: 0, hasAgent: false, crmLinked: false, published: false }

export function computeJourney(f: JourneyFacts): JourneyStep[] {
  const done: Record<JourneyStepKey, boolean> = {
    planner: f.hasSalon,
    first_booking: f.bookingCount > 0,
    agent: f.hasAgent,
    accounting: f.crmLinked,
    kaspi_qr: false,
    site: f.published,
    reminders: false,
  }
  let nextGiven = false
  return JOURNEY_ORDER.map((key): JourneyStep => {
    if (done[key]) return { key, state: 'done' }
    if (SOON.has(key)) return { key, state: 'soon' }
    if (!nextGiven) {
      nextGiven = true
      return { key, state: 'next' }
    }
    return { key, state: 'todo' }
  })
}

export const AGENT_HINT_MIN_BOOKINGS = 3
export type PlannerHint = { key: 'agent'; count: number }

/** Строка-подсказка в планировщике: только когда есть повод (записи уже идут, а агента нет). */
export function plannerHint(f: JourneyFacts): PlannerHint | null {
  return !f.hasAgent && f.bookingCount >= AGENT_HINT_MIN_BOOKINGS ? { key: 'agent', count: f.bookingCount } : null
}

// Мастер агента связывает салон уже с черновиком: пока агент не запущен, клиентам
// он не отвечает, и шаг не «готово». Включённый агент с каналом считается
// запущенным и без launched_at (isDraftAgent), поэтому нужны каналы.
async function hasLiveAgent(db: SupabaseClient, agents: Record<string, unknown>[]): Promise<boolean> {
  if (agents.some((a) => !isDraftAgent(a))) return true
  const enabled = agents.filter((a) => a.is_enabled !== false).map((a) => a.id as string)
  if (enabled.length === 0) return false
  const { data, error } = await db.from('ai_agent_channel_connections').select('channel, status').in('agent_id', enabled)
  if (error) throw new Error(error.message)
  return ((data ?? []) as SetupConnection[]).some((c) => c.status === 'active')
}

export async function loadJourneyFacts(
  db: SupabaseClient,
  site: { id: string; crm_org_id: string | null; status: string },
  ownerId: string,
): Promise<JourneyFacts> {
  const [bookings, agents] = await Promise.all([
    db.from('salon_bookings').select('id', { count: 'exact', head: true }).eq('site_id', site.id),
    db.from('ai_agents').select('*').eq('user_id', ownerId).eq('salon_site_id', site.id),
  ])
  if (bookings.error) throw new Error(bookings.error.message)
  if (agents.error) throw new Error(agents.error.message)
  return {
    hasSalon: true,
    bookingCount: bookings.count ?? 0,
    hasAgent: await hasLiveAgent(db, (agents.data ?? []) as Record<string, unknown>[]),
    crmLinked: !!site.crm_org_id,
    published: site.status === 'published',
  }
}
