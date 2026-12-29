// У кого тариф продлит карта сама: им «продлите тариф» не пишем.

import type { SupabaseClient } from '@supabase/supabase-js'
import { decideRenewal } from '@/lib/cardPayments/renew'
import type { SubscriptionRow } from '@/lib/cardPayments/subscriptions'
import { getFreedomPayConfig } from '@/lib/freedomPay/client'
import { parseDbTimestamp } from '@/lib/plan'

/**
 * Решает то же правило, что и сам крон списаний (decideRenewal), на момент
 * окончания тарифа. Подписка на другой тариф или на старую, более низкую цену не
 * спишется, и такого человека предупредить надо. Без ключей Freedom Pay списаний
 * нет ни у кого. Ошибка чтения бросается: не зная про автооплату, не пишем никому.
 */
export async function usersRenewedByCard(
  supabase: SupabaseClient,
  profiles: ReadonlyArray<{ id: string; plan?: string | null; plan_expires_at?: string | null }>,
): Promise<Set<string>> {
  if (profiles.length === 0 || !getFreedomPayConfig()) return new Set()
  const { data, error } = await supabase
    .from('card_subscriptions')
    .select('user_id, plan, billing_period, consented_amount')
    .eq('status', 'active')
    .in('user_id', profiles.map(p => p.id))
  if (error) throw new Error(`card subscriptions read failed: ${error.message}`)
  const byId = new Map(profiles.map(p => [p.id, p]))
  const out = new Set<string>()
  for (const sub of (data ?? []) as Array<Pick<SubscriptionRow, 'user_id' | 'plan' | 'billing_period' | 'consented_amount'>>) {
    const profile = byId.get(sub.user_id)
    const expiresAt = parseDbTimestamp(profile?.plan_expires_at)
    if (profile && expiresAt && decideRenewal(sub, profile, expiresAt).action === 'charge') out.add(sub.user_id)
  }
  return out
}
