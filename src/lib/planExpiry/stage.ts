// Когда напоминать, что платный тариф заканчивается (решение основателя 29.12.2026):
// за 3 дня и в день окончания. Дни считаются по календарю Алматы (UTC+5, без
// перехода на летнее время). Чистые функции: без базы и сети.

import { getActivePlan, parseDbTimestamp } from '@/lib/plan'

const DAY_MS = 86_400_000
const ALMATY_OFFSET_MS = 5 * 3_600_000

export const REMIND_DAYS_BEFORE = 3

/**
 * К этому часу по Алматы утренний прогон точно начался: крон стоит на 05:00 UTC
 * (10:00 Алматы), а Vercel Hobby запускает его в любую минуту этого часа. Тариф,
 * который кончается раньше, в свой последний день прогона может не дождаться.
 */
export const LAST_RUN_ENDS_HOUR = 11

/**
 * 'before': за 3 дня (если крон пропустил сутки, то за 2 или 1).
 * Последнее напоминание: 'today', в день окончания, или 'eve', накануне, если
 * завтрашний прогон до окончания не успеет.
 */
export type ReminderStage = 'before' | 'eve' | 'today'

export interface PlanExpiryProfile {
  plan?: string | null
  plan_expires_at?: string | null
  bonus_expires_at?: string | null
  trial_expires_at?: string | null
}

const almatyDayNumber = (d: Date) => Math.floor((d.getTime() + ALMATY_OFFSET_MS) / DAY_MS)

/** Дата окончания по Алматы, YYYY-MM-DD: ключ «одно напоминание на одно окончание». */
export function almatyDateKey(d: Date): string {
  return new Date(d.getTime() + ALMATY_OFFSET_MS).toISOString().slice(0, 10)
}

/** Какое напоминание нужно сейчас; null: рано или тариф уже закончился. */
export function reminderStage(expiresAt: Date, now: Date): ReminderStage | null {
  if (expiresAt.getTime() <= now.getTime()) return null
  const days = almatyDayNumber(expiresAt) - almatyDayNumber(now)
  if (days === 0) return 'today'
  const hourOfDay = ((expiresAt.getTime() + ALMATY_OFFSET_MS) % DAY_MS) / 3_600_000
  if (days === 1 && hourOfDay < LAST_RUN_ENDS_HOUR) return 'eve'
  return days <= REMIND_DAYS_BEFORE ? 'before' : null
}

/** Первый момент, для которого напоминать ещё рано (полночь Алматы через 4 дня): граница выборки. */
export function reminderWindowEnd(now: Date): Date {
  return new Date((almatyDayNumber(now) + REMIND_DAYS_BEFORE + 1) * DAY_MS - ALMATY_OFFSET_MS)
}

/** Что останется у человека после платного тарифа: бонусные дни или пробный (оба дают Базовый). */
export interface FollowOn {
  kind: 'bonus' | 'trial'
  until: Date
}

/**
 * Доступ, который продолжится после окончания платного тарифа. Считает та же
 * getActivePlan, что и кабинет, на момент окончания. Заканчивается в тот же
 * день по Алматы: обещать нечего, null.
 */
export function followOnAfterPlan(profile: PlanExpiryProfile, expiresAt: Date): FollowOn | null {
  const next = getActivePlan({ ...profile, is_admin: false }, expiresAt)
  if (!next.isActive) return null
  const until = parseDbTimestamp(next.isTrial ? profile.trial_expires_at : profile.bonus_expires_at)
  if (!until || almatyDayNumber(until) <= almatyDayNumber(expiresAt)) return null
  return { kind: next.isTrial ? 'trial' : 'bonus', until }
}
