import type { SupabaseClient } from '@supabase/supabase-js'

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

export async function loadJourneyFacts(
  db: SupabaseClient,
  site: { id: string; crm_org_id: string | null; status: string },
  ownerId: string,
): Promise<JourneyFacts> {
  const [bookings, agents] = await Promise.all([
    db.from('salon_bookings').select('id', { count: 'exact', head: true }).eq('site_id', site.id),
    db.from('ai_agents').select('id').eq('user_id', ownerId).eq('salon_site_id', site.id).limit(1),
  ])
  if (bookings.error) throw new Error(bookings.error.message)
  if (agents.error) throw new Error(agents.error.message)
  return {
    hasSalon: true,
    bookingCount: bookings.count ?? 0,
    hasAgent: ((agents.data ?? []) as unknown[]).length > 0,
    crmLinked: !!site.crm_org_id,
    published: site.status === 'published',
  }
}
