import type { SupabaseClient } from '@supabase/supabase-js'
import { findMasterConflict, type MasterConflict, type ServiceMinutes, type SlotBooking } from './bookingConflict'

// Серверная проверка «мастер уже занят» перед записью в salon_bookings: ручная запись, перенос,
// подтверждение и создание записи ИИ-агентом. Гонку двух одновременных запросов без ограничения в
// базе не закрывает: это проверка перед записью, не замок.

// Записи, начавшиеся раньше нового начала, тоже могут его накрыть: смотрим сутки назад.
const LOOKBACK_MS = 24 * 60 * 60 * 1000

/**
 * Пересечение с действующей записью того же мастера этого салона или null. Сбой чтения не мешает
 * записи (null и строка в лог): раньше проверки не было вовсе, и падение базы не должно запрещать работу.
 */
export async function loadMasterConflict(
  supabase: SupabaseClient,
  siteId: string,
  candidate: { masterName: string | null; startsAt: string; minutes: number; excludeId?: string },
  serviceMinutes: ServiceMinutes,
): Promise<MasterConflict | null> {
  if (!candidate.masterName || !candidate.masterName.trim()) return null
  const start = new Date(candidate.startsAt).getTime()
  if (Number.isNaN(start)) return null
  const end = start + candidate.minutes * 60 * 1000
  const { data, error } = await supabase
    .from('salon_bookings')
    .select('id, master_name, service_name, client_name, starts_at, duration_minutes, status')
    .eq('site_id', siteId)
    .neq('status', 'cancelled')
    .gte('starts_at', new Date(start - LOOKBACK_MS).toISOString())
    .lt('starts_at', new Date(end).toISOString())
  if (error) {
    console.error('planner master conflict check failed:', error.message)
    return null
  }
  return findMasterConflict((data || []) as SlotBooking[], candidate, serviceMinutes)
}

