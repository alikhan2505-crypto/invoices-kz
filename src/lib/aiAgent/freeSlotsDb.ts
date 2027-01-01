import type { SupabaseClient } from '@supabase/supabase-js'
import { bookingMinutes, type ServiceMinutes, type SlotBooking } from '@/lib/planner/bookingConflict'
import { midnight, type BusyTime } from './freeSlots'

const DAY_MS = 24 * 60 * 60 * 1000

export const busyTimes = (rows: Pick<SlotBooking, 'master_name' | 'service_name' | 'starts_at' | 'duration_minutes'>[], serviceMinutes: ServiceMinutes): BusyTime[] =>
  rows.flatMap(b => {
    const from = new Date(b.starts_at).getTime()
    return b.master_name ? [{ master: b.master_name.trim(), from, to: from + bookingMinutes(b, serviceMinutes) * 60_000 }] : []
  })

/**
 * Занятое время мастеров салона вокруг этого дня (запись могла начаться накануне и закончиться завтра).
 * null: прочитать не вышло. Тогда говорить клиенту «свободно» нельзя, а заявку принять можно.
 */
export async function loadDayBusy(supabase: SupabaseClient, siteId: string, day: string, serviceMinutes: ServiceMinutes): Promise<BusyTime[] | null> {
  const from = midnight(day)
  const { data, error } = await supabase
    .from('salon_bookings')
    .select('id, master_name, service_name, starts_at, duration_minutes, status')
    .eq('site_id', siteId)
    .neq('status', 'cancelled')
    .gte('starts_at', new Date(from - DAY_MS).toISOString())
    .lt('starts_at', new Date(from + 2 * DAY_MS).toISOString())
  if (error) {
    console.error('ai-agent free slots: load failed for site', siteId, ':', error.message)
    return null
  }
  return busyTimes((data || []) as SlotBooking[], serviceMinutes)
}
