import type { SupabaseClient } from '@supabase/supabase-js'
import { VISITOR_ID_RE } from './schema'
import { almatyDay } from '@/lib/toolQuota'

// Повторный гость для карточки после документа (Г1, 23.12.2026): этот браузер уже
// делал документ (счёт, КП, акт, накладная) в другой день по Алматы, не раньше 90
// дней назад. Источник — tool_events по случайному id браузера (invoices.visitor),
// ничего личного. Любая ошибка — «нет»: тогда показывается прежняя карточка.

export const REPEAT_DOC_TOOLS = ['avr', 'kp', 'schet', 'nakladnaya'] as const
export const REPEAT_LOOKBACK_DAYS = 90
const DAY_MS = 86400_000

export function repeatWindow(now = Date.now()): { since: string; before: string } {
  const todayStart = Date.parse(`${almatyDay(now)}T00:00:00+05:00`)
  return {
    since: new Date(todayStart - REPEAT_LOOKBACK_DAYS * DAY_MS).toISOString(),
    before: new Date(todayStart).toISOString(),
  }
}

export async function isRepeatDocVisitor(db: SupabaseClient, visitor: string, now = Date.now()): Promise<boolean> {
  if (!VISITOR_ID_RE.test(visitor)) return false
  try {
    const { since, before } = repeatWindow(now)
    const { data, error } = await db.from('tool_events').select('tool')
      .eq('visitor', visitor).eq('event', 'doc')
      .gte('created_at', since).lt('created_at', before)
      .limit(50)
    if (error || !Array.isArray(data)) return false
    return data.some(r => (REPEAT_DOC_TOOLS as readonly unknown[]).includes((r as { tool?: unknown }).tool))
  } catch {
    return false
  }
}
