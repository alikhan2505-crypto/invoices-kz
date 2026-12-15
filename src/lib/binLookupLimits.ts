import type { SupabaseClient } from '@supabase/supabase-js'
import { claimWindowSlot, dayBucket, hourBucket, windowKey } from '@/lib/windowLimits'

// Потолки проверки по БИН на аккаунт: общие для /api/bin-lookup, /api/crm/bin-lookup и
// /api/tools/kontragent для вошедших (аудит 14.11.2026: вошедший бот не должен выжигать
// квоту реестров; регистрация бесплатна, поэтому потолок у каждого аккаунта свой).
//
// 15.12.2026: форма счёта делает на один БИН два запроса (название, затем ?extras=1 с
// рисками и налоговым режимом), и раньше оба списывали из одного часового потолка 60:
// массовая сверка контрагентов упиралась в 429 на 30-м БИНе. Теперь основной запрос
// (по нему считается БИН) идёт в часовой и суточный потолки, а ленивый ?extras=1 в
// отдельный часовой, чтобы один БИН стоил один слот.
export const BIN_LOOKUP_PER_HOUR = 120
export const BIN_LOOKUP_PER_DAY = 400
export const BIN_LOOKUP_EXTRAS_PER_HOUR = 120

/**
 * Занять слоты проверки по БИН. 'limit' — потолок исчерпан (отвечаем 429);
 * сбой счётчика даёт 'ok': платящему авто-подстановка не должна ломаться из-за базы.
 */
export async function claimBinLookupSlots(
  supabase: SupabaseClient,
  userId: string,
  extras: boolean,
): Promise<'ok' | 'limit'> {
  if (extras) {
    const x = await claimWindowSlot(supabase, windowKey('binlookup-xh', userId, hourBucket()), BIN_LOOKUP_EXTRAS_PER_HOUR)
    return !x.ok && x.reason === 'limit' ? 'limit' : 'ok'
  }
  const hour = await claimWindowSlot(supabase, windowKey('binlookup-h', userId, hourBucket()), BIN_LOOKUP_PER_HOUR)
  const day = hour.ok ? await claimWindowSlot(supabase, windowKey('binlookup-d', userId, dayBucket()), BIN_LOOKUP_PER_DAY) : hour
  return (!hour.ok && hour.reason === 'limit') || (!day.ok && day.reason === 'limit') ? 'limit' : 'ok'
}
