import { createClient } from '@supabase/supabase-js'
import { FATAL_RECURRING_CODES } from '@/lib/freedomPay/client'
import { alertFounder, emailCardUser, planLabel } from './notify'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

/** Сколько неудач подряд терпим, прежде чем остановить автопродление. */
export const MAX_RENEWAL_FAILURES = 3

export interface SubscriptionRow {
  id: string
  user_id: string
  plan: 'basic' | 'pro'
  billing_period: 'monthly' | 'annual'
  consented_amount: number
  recurring_profile_id: string
  status: 'active' | 'cancelled' | 'failed'
  fail_count: number
  card_pan?: string | null
}

/** Решение по неудачному списанию: чистая функция, чтобы правило проверялось тестом. */
export function nextFailureState(failCount: number, code: string): { failCount: number; stop: boolean } {
  const next = failCount + 1
  return { failCount: next, stop: FATAL_RECURRING_CODES.has(code) || next >= MAX_RENEWAL_FAILURES }
}

/**
 * Неудачное списание автопродления (синхронный отказ или колбэк с pg_result=0).
 * Считаем неудачу, при фатальном коде или третьей подряд останавливаем подписку и
 * просим человека оплатить вручную. Тариф при этом доживает свой срок.
 */
export async function registerRenewalFailure(sub: SubscriptionRow, code: string, description: string): Promise<void> {
  const { failCount, stop } = nextFailureState(sub.fail_count, code)
  const { error } = await supabase
    .from('card_subscriptions')
    .update({
      fail_count: failCount,
      last_error: `${code}: ${description}`.slice(0, 300),
      ...(stop ? { status: 'failed' } : {}),
    })
    .eq('id', sub.id)
    .eq('status', 'active')
  if (error) console.error('cardPayments: could not record renewal failure for', sub.id, ':', error.message)

  const label = planLabel(sub.plan)
  await emailCardUser(
    sub.user_id,
    stop ? 'Автопродление остановлено' : 'Не удалось продлить подписку',
    stop
      ? `<p>Не получилось списать оплату за тариф «${label}» с карты${sub.card_pan ? ` ${sub.card_pan}` : ''}. Автопродление остановлено, тариф действует до конца оплаченного срока.</p><p>Чтобы не потерять доступ, оплатите тариф вручную.</p>`
      : `<p>Не получилось списать оплату за тариф «${label}» с карты${sub.card_pan ? ` ${sub.card_pan}` : ''}. Мы попробуем ещё раз завтра. Проверьте, что на карте достаточно средств.</p>`,
  )
  await alertFounder(`автопродление ${label} не прошло (${code}), ${stop ? 'остановлено' : `попытка ${failCount} из ${MAX_RENEWAL_FAILURES}`}, пользователь ${sub.user_id}`)
}
