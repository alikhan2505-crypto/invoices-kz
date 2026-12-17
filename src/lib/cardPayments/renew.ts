import { createClient } from '@supabase/supabase-js'
import { getFreedomPayConfig, makeRecurringPayment, siteBaseUrl } from '@/lib/freedomPay/client'
import { getPlanAmount } from '@/lib/plans/pricing'
import { parseDbTimestamp } from '@/lib/plan'
import { alertFounder, emailCardUser, planLabel } from './notify'
import { registerRenewalFailure, type SubscriptionRow } from './subscriptions'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const DAY_MS = 24 * 60 * 60 * 1000
/** Списываем, когда до конца оплаченного срока остались сутки или меньше. */
const CHARGE_WINDOW_MS = DAY_MS
/** Не успели списать за неделю после окончания — подписку закрываем, человек оплатит сам. */
const LAPSE_LIMIT_MS = 7 * DAY_MS
/** Колбэк результата обычно приходит за секунды; позже трёх часов считаем «зависшим». */
const STALE_PENDING_MS = 3 * 60 * 60 * 1000
/** Повторное списание той же подписки не раньше чем через это время после прошлой попытки. */
const MIN_GAP_MS = 20 * 60 * 60 * 1000

/** last_charge_at в таблице есть, но в общем типе подписки не описан. */
type RenewableSubscription = SubscriptionRow & { last_charge_at?: string | null }

export interface RenewalDecision { action: 'charge' | 'skip' | 'lapse' | 'price_changed'; reason?: string }

/** Чистое правило «пора ли списывать». Вынесено для теста. */
export function decideRenewal(
  sub: Pick<SubscriptionRow, 'plan' | 'consented_amount' | 'billing_period'>,
  profile: { plan?: string | null; plan_expires_at?: string | null } | null,
  now: Date,
): RenewalDecision {
  if (!profile || profile.plan !== sub.plan) return { action: 'skip', reason: 'plan_changed' }
  const expires = parseDbTimestamp(profile.plan_expires_at)
  if (!expires) return { action: 'skip', reason: 'no_expiry' }
  const msLeft = expires.getTime() - now.getTime()
  if (msLeft > CHARGE_WINDOW_MS) return { action: 'skip', reason: 'not_due' }
  if (msLeft < -LAPSE_LIMIT_MS) return { action: 'lapse' }
  if (getPlanAmount(sub.plan, sub.billing_period) > sub.consented_amount) return { action: 'price_changed' }
  return { action: 'charge' }
}

export interface RenewalSummary { checked: number; charged: number; failed: number; skipped: number; stale: number }

export async function runCardRenewals(now: Date = new Date()): Promise<RenewalSummary> {
  const summary: RenewalSummary = { checked: 0, charged: 0, failed: 0, skipped: 0, stale: 0 }
  const cfg = getFreedomPayConfig()
  if (!cfg) return summary

  // 1. Зависшие списания: не повторяем автоматически (вдруг деньги уже ушли), а останавливаем
  // подписку и зовём человека проверить в кабинете Freedom Pay.
  const staleBefore = new Date(now.getTime() - STALE_PENDING_MS).toISOString()
  const { data: stale } = await supabase
    .from('card_payments')
    .select('id, user_id, subscription_id, amount')
    .eq('kind', 'renewal')
    .eq('status', 'pending')
    .lt('created_at', staleBefore)
  for (const p of stale || []) {
    await supabase.from('card_payments').update({ status: 'expired' }).eq('id', p.id).eq('status', 'pending')
    if (p.subscription_id) {
      await supabase.from('card_subscriptions').update({ status: 'failed', last_error: 'stale_pending' }).eq('id', p.subscription_id).eq('status', 'active')
    }
    summary.stale++
    await alertFounder(`списание ${p.amount} ₸ по подписке зависло без ответа (заказ ${p.id}, пользователь ${p.user_id}). Проверьте в кабинете Freedom Pay, прошёл ли платёж. Автопродление этого человека остановлено.`)
  }

  // 2. Подписки к списанию.
  const { data: subs, error } = await supabase.from('card_subscriptions').select('*').eq('status', 'active')
  if (error) {
    console.error('cardPayments/renew: could not read subscriptions:', error.message)
    return summary
  }
  for (const sub of (subs || []) as RenewableSubscription[]) {
    summary.checked++
    const { data: profile } = await supabase.from('profiles').select('plan, plan_expires_at').eq('id', sub.user_id).maybeSingle()
    const decision = decideRenewal(sub, profile, now)

    if (decision.action === 'skip') { summary.skipped++; continue }
    if (decision.action === 'lapse') {
      await supabase.from('card_subscriptions').update({ status: 'failed', last_error: 'lapsed' }).eq('id', sub.id).eq('status', 'active')
      summary.skipped++
      continue
    }
    if (decision.action === 'price_changed') {
      await supabase.from('card_subscriptions').update({ status: 'failed', last_error: 'price_changed' }).eq('id', sub.id).eq('status', 'active')
      await emailCardUser(sub.user_id, 'Автопродление остановлено', `<p>Цена тарифа «${planLabel(sub.plan)}» изменилась, поэтому мы не стали списывать больше, чем вы согласились. Оплатите продление вручную и включите автопродление заново.</p>`)
      summary.skipped++
      continue
    }

    // Не списывать дважды: свежая попытка (ожидает или оплачена) уже есть.
    const gapFrom = new Date(now.getTime() - MIN_GAP_MS).toISOString()
    const { data: recent } = await supabase
      .from('card_payments')
      .select('id')
      .eq('subscription_id', sub.id)
      .eq('kind', 'renewal')
      .in('status', ['pending', 'paid'])
      .gte('created_at', gapFrom)
      .limit(1)
    if (recent && recent.length > 0) { summary.skipped++; continue }

    // Атомарный захват подписки до списания: проверка выше не защищает от двух
    // одновременных запусков (Vercel может доставить крон повторно), оба прочли бы
    // «попыток нет» и списали дважды. Условный UPDATE выигрывает только один запуск;
    // заодно перепроверяется, что подписку не отменили после чтения. Отметкой служит
    // last_charge_at (ставится при создании подписки и при успешном продлении), отдельная
    // колонка не нужна. Пустую отметку захватываем через is null, иначе по сроку.
    const claimQuery = supabase
      .from('card_subscriptions')
      .update({ last_charge_at: now.toISOString() })
      .eq('id', sub.id)
      .eq('status', 'active')
    const { data: claimed, error: claimError } = await (sub.last_charge_at
      ? claimQuery.lt('last_charge_at', gapFrom)
      : claimQuery.is('last_charge_at', null)
    ).select('id')
    if (claimError) {
      // Без успешного захвата не списываем никогда: лучше пропустить день, чем списать дважды.
      console.error('cardPayments/renew: could not claim subscription', sub.id, ', not charging:', claimError.message)
      summary.failed++
      continue
    }
    if (!claimed || claimed.length === 0) { summary.skipped++; continue }

    const amount = getPlanAmount(sub.plan, sub.billing_period)
    const { data: inserted, error: insertError } = await supabase
      .from('card_payments')
      .insert({
        user_id: sub.user_id,
        plan: sub.plan,
        billing_period: sub.billing_period,
        amount,
        kind: 'renewal',
        subscription_id: sub.id,
        testing: cfg.testing,
      })
      .select('id')
      .single()
    if (insertError || !inserted) {
      // Захват не снимаем: денег не списано, следующая попытка в следующий запуск после срока.
      console.error('cardPayments/renew: could not create a renewal row for', sub.id, ':', insertError?.message)
      summary.failed++
      continue
    }

    const result = await makeRecurringPayment(cfg, {
      profileId: sub.recurring_profile_id,
      orderId: inserted.id,
      amount,
      description: `Продление подписки ${planLabel(sub.plan)} (${sub.billing_period === 'annual' ? 'год' : 'месяц'}), invoices.kz`,
      resultUrl: `${siteBaseUrl()}/api/payment/card/result`,
    })
    if (!result.ok) {
      await supabase.from('card_payments').update({ status: 'failed', failure_code: result.code, failure_description: result.description.slice(0, 300) }).eq('id', inserted.id)
      await registerRenewalFailure(sub, result.code, result.description)
      summary.failed++
      continue
    }
    if (result.paymentId) await supabase.from('card_payments').update({ provider_payment_id: result.paymentId }).eq('id', inserted.id)
    summary.charged++
  }
  return summary
}
