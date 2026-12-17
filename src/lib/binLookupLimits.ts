import type { SupabaseClient } from '@supabase/supabase-js'
import { almatyDay } from '@/lib/toolQuota'
import { claimWindowSlot, dayBucket, hourBucket, windowKey } from '@/lib/windowLimits'

// Потолки проверки по БИН на аккаунт: общие для /api/bin-lookup, /api/crm/bin-lookup и
// /api/tools/kontragent для вошедших (аудит 14.11.2026: вошедший бот не должен выжигать
// квоту реестров; регистрация бесплатна, поэтому потолок у каждого аккаунта свой).
//
// 15.12.2026: форма счёта делает на один БИН два запроса (название, затем ?extras=1 с
// рисками и налоговым режимом), и раньше оба списывали из одного часового потолка 60:
// массовая сверка контрагентов упиралась в 429 на 30-м БИНе. Теперь основной запрос
// (по нему считается БИН) идёт в часовой и суточный потолки, а ленивый ?extras=1 в
// отдельные часовой и суточный, чтобы один БИН стоил один слот основного.
export const BIN_LOOKUP_PER_HOUR = 120
export const BIN_LOOKUP_PER_DAY = 400
export const BIN_LOOKUP_EXTRAS_PER_HOUR = 120
// Без суточного окна ?extras=1 (самый дорогой запрос: Минюст, риски) давал аккаунту
// 120 × 24 походов в реестры в сутки.
export const BIN_LOOKUP_EXTRAS_PER_DAY = 400

// Общий суточный потолок живых походов в реестры от ВСЕХ вошедших (по Алматы). Регистрация
// бесплатна: пачка аккаунтов, каждый в своих потолках, иначе выжигала бы квоту КГД и ключ
// egov без предела. Анонимный предохранитель (REGISTRY_DAILY_GLOBAL) свой: строки окон
// пишутся с днём-заглушкой и в него не входят, так что вошедшие не выбивают гостей.
// На 15.12.2026 вошедшие делали до ~60 проверок в сутки на аккаунт: запас большой.
export const BIN_LOOKUP_SIGNED_DAILY_GLOBAL = 3000
const SIGNED_DAY_PREFIX = 'binlookup-signed-day'

/** 'error' — счётчик не читается/не пишется: маршрут сам решает, пропустить или отказать. */
export type BinLookupSlots = 'ok' | 'limit' | 'error'

/**
 * Занять слоты проверки по БИН на аккаунт. 'limit' — потолок исчерпан (отвечаем 429);
 * 'error' — сбой счётчика: /api/bin-lookup платящего пропускает, /tools/kontragent отказывает.
 */
export async function claimBinLookupSlots(
  supabase: SupabaseClient,
  userId: string,
  extras: boolean,
  now = Date.now(),
): Promise<BinLookupSlots> {
  const [hourPrefix, hourLimit, dayPrefix, dayLimit] = extras
    ? ['binlookup-xh', BIN_LOOKUP_EXTRAS_PER_HOUR, 'binlookup-xd', BIN_LOOKUP_EXTRAS_PER_DAY] as const
    : ['binlookup-h', BIN_LOOKUP_PER_HOUR, 'binlookup-d', BIN_LOOKUP_PER_DAY] as const
  const hour = await claimWindowSlot(supabase, windowKey(hourPrefix, userId, hourBucket(now)), hourLimit)
  // Часовой не занят — суточный не трогаем: отказанный запрос не должен его тратить.
  if (!hour.ok) return hour.reason
  const day = await claimWindowSlot(supabase, windowKey(dayPrefix, userId, dayBucket(now)), dayLimit)
  return day.ok ? 'ok' : day.reason
}

/** Ключ общего суточного счётчика вошедших: 'binlookup-signed-day:2026-12-15' (день по Алматы, без личных данных). */
export function signedRegistryDayKey(now = Date.now()): string {
  return `${SIGNED_DAY_PREFIX}:${almatyDay(now)}`
}

/**
 * Занять слот общего суточного потолка вошедших. Звать ПОСЛЕ потолков аккаунта: иначе
 * упёршийся в свой потолок продолжал бы тратить общий и выбивал бы всех остальных.
 * 'busy' — потолок дня исчерпан (429 busy); 'error' — счётчик не читается.
 */
export async function claimSignedRegistrySlot(supabase: SupabaseClient, now = Date.now()): Promise<'ok' | 'busy' | 'error'> {
  const r = await claimWindowSlot(supabase, signedRegistryDayKey(now), BIN_LOOKUP_SIGNED_DAILY_GLOBAL)
  if (r.ok) return 'ok'
  return r.reason === 'limit' ? 'busy' : 'error'
}
