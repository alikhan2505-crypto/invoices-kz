import { createClient } from '@supabase/supabase-js'
import { verifySignature } from '@/lib/freedomPay/sign'
import type { FreedomPayConfig } from '@/lib/freedomPay/client'
import { activatePaidPlan } from '@/lib/kaspiPay/settlePlanPayment'
import { CARD_CONSENT_VERSION } from './consent'
import { alertFounder, emailCardUser, planLabel } from './notify'
import { registerRenewalFailure, type SubscriptionRow } from './subscriptions'
import { isCardTester } from './testers'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Колбэк Freedom Pay (pg_result_url): единственное место, где карточный платёж
// становится оплаченным. Редирект браузера на success_url оплату не подтверждает.
// Порядок защит: подпись, известный заказ, сумма и валюта, соответствие тестового
// режима, атомарный claim (повторный колбэк второй раз тариф не продлит).

export type ResultOutcome =
  | { kind: 'ok' }
  | { kind: 'rejected'; reason: string }
  | { kind: 'bad_signature' }
  | { kind: 'retry' } // временный сбой у нас: вернуть не-2xx, Freedom Pay повторит

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

interface CardPaymentRow {
  id: string
  user_id: string
  plan: 'basic' | 'pro'
  billing_period: 'monthly' | 'annual'
  amount: number
  kind: 'first' | 'renewal'
  status: string
  auto_renew: boolean
  consent_at: string | null
  subscription_id: string | null
  testing: boolean
}

/** Маска карты для показа: только последние четыре цифры. */
export function maskCardPan(pan: string | undefined): string | null {
  if (!pan) return null
  const digits = pan.replace(/\D/g, '')
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : null
}

export async function handleFreedomPayResult(params: Record<string, string>, cfg: FreedomPayConfig): Promise<ResultOutcome> {
  if (!verifySignature('result', params, cfg.secret)) return { kind: 'bad_signature' }

  const orderId = params.pg_order_id || ''
  if (!UUID_RE.test(orderId)) return { kind: 'rejected', reason: 'unknown_order' }

  const { data: found, error: readError } = await supabase.from('card_payments').select('*').eq('id', orderId).maybeSingle()
  if (readError) {
    console.error('cardPayments/result: read failed for', orderId, ':', readError.message)
    return { kind: 'retry' }
  }
  const row = found as CardPaymentRow | null
  if (!row) {
    console.error('cardPayments/result: signed callback for an unknown order', orderId)
    return { kind: 'rejected', reason: 'unknown_order' }
  }

  // Тестовый платёж не должен включать тариф на боевом режиме и наоборот.
  const callbackTesting = params.pg_testing_mode === '1'
  if (callbackTesting !== row.testing) {
    console.error('cardPayments/result: testing-mode mismatch for', orderId, '(callback', callbackTesting, ', row', row.testing, ')')
    return { kind: 'rejected', reason: 'mode_mismatch' }
  }

  const result = params.pg_result
  if (result === '0') {
    await markFailed(row, params)
    return { kind: 'ok' }
  }
  if (result !== '1') return { kind: 'ok' } // 2 — не завершён: ждём финального колбэка

  // Сумма и валюта: подмена невозможна (подпись), но сверяем с тем, что МЫ выставили.
  const paidAmount = Number(params.pg_amount)
  if (!Number.isFinite(paidAmount) || Math.round(paidAmount) !== row.amount || (params.pg_currency && params.pg_currency !== 'KZT')) {
    console.error('CRITICAL: cardPayments/result: amount mismatch for', orderId, 'expected', row.amount, 'got', params.pg_amount, params.pg_currency)
    await alertFounder(`сумма не сошлась по заказу ${orderId}: ждали ${row.amount} ₸, пришло ${params.pg_amount} ${params.pg_currency ?? ''}. Тариф НЕ включён, проверьте вручную.`)
    return { kind: 'rejected', reason: 'amount_mismatch' }
  }

  // Атомарный claim: только один вызов переведёт строку в paid. Подписанный успех
  // засчитываем и после «expired», и после «failed» (повторная попытка на той же
  // платёжной странице): раз банк подтвердил списание, деньги получены.
  const { data: claimed, error: claimError } = await supabase
    .from('card_payments')
    .update({
      status: 'paid',
      paid_at: new Date().toISOString(),
      provider_payment_id: params.pg_payment_id || null,
      card_pan: maskCardPan(params.pg_card_pan),
      card_brand: params.pg_card_brand || null,
    })
    .eq('id', row.id)
    .in('status', ['pending', 'expired', 'failed'])
    .select('id')
  if (claimError) {
    if (claimError.code === '23505') return { kind: 'ok' } // этот provider_payment_id уже учтён
    console.error('cardPayments/result: claim failed for', orderId, ':', claimError.message)
    return { kind: 'retry' }
  }
  if (!claimed || claimed.length === 0) return { kind: 'ok' } // уже оплачена (повторный колбэк)

  // Подписка: только если галочка была поставлена на этом платеже и Freedom Pay отдал профиль.
  if (row.kind === 'first' && row.auto_renew) {
    if (params.pg_recurring_profile_id) {
      await createSubscription(row, params)
    } else {
      console.error('cardPayments/result: auto-renew was requested but no recurring profile came back for', orderId)
      await alertFounder(`человек поставил галочку автопродления, но Freedom Pay не вернул рекуррентный профиль (заказ ${orderId}). Скорее всего, рекуррентные платежи не включены для мерчанта: попросите менеджера.`)
    }
  } else if (row.kind === 'renewal' && row.subscription_id) {
    await supabase
      .from('card_subscriptions')
      .update({ fail_count: 0, last_error: null, last_charge_at: new Date().toISOString() })
      .eq('id', row.subscription_id)
  }

  // Тестовый платёж включает тариф только администратору и тестировщику из списка
  // CARD_PAYMENTS_ALLOW_EMAILS (проверка кабинета до боя).
  if (row.testing && !(await isAdmin(row.user_id)) && !(await isCardTester(supabase, row.user_id))) {
    console.error('cardPayments/result: test payment by a non-admin, plan NOT activated for', row.user_id)
    return { kind: 'ok' }
  }

  try {
    await activatePaidPlan(
      { id: row.id, user_id: row.user_id, plan: row.plan, amount: row.amount, qr_operation_id: '', billing_period: row.billing_period },
      0,
      row.kind === 'renewal' ? 'card_renewal' : 'card',
    )
  } catch (e) {
    // Строка уже 'paid', повторный колбэк её не тронет: громко в лог и основателю.
    console.error('CRITICAL: cardPayments/result: paid but activation threw for', row.id, ':', e instanceof Error ? e.message : e)
    await alertFounder(`оплата ${row.amount} ₸ получена, но тариф не включился (заказ ${row.id}, пользователь ${row.user_id}). Включите вручную.`)
    return { kind: 'ok' }
  }

  if (row.kind === 'renewal') {
    await emailCardUser(
      row.user_id,
      'Подписка продлена',
      `<p>Тариф «${planLabel(row.plan)}» продлён. С карты списано ${row.amount.toLocaleString('ru-KZ')} ₸.</p><p>Автопродление можно отключить на странице тарифов в любой момент.</p>`,
    )
  }
  return { kind: 'ok' }
}

async function markFailed(row: CardPaymentRow, params: Record<string, string>): Promise<void> {
  const { data, error } = await supabase
    .from('card_payments')
    .update({
      status: 'failed',
      failure_code: params.pg_failure_code || null,
      failure_description: (params.pg_failure_description || '').slice(0, 300) || null,
    })
    .eq('id', row.id)
    .eq('status', 'pending')
    .select('id')
  if (error) {
    console.error('cardPayments/result: could not mark failed', row.id, ':', error.message)
    return
  }
  if (!data || data.length === 0) return
  if (row.kind === 'renewal' && row.subscription_id) {
    const { data: sub } = await supabase.from('card_subscriptions').select('*').eq('id', row.subscription_id).maybeSingle()
    if (sub && (sub as SubscriptionRow).status === 'active') {
      await registerRenewalFailure(sub as SubscriptionRow, params.pg_failure_code || 'declined', params.pg_failure_description || 'Платёж отклонён')
    }
  }
}

async function createSubscription(row: CardPaymentRow, params: Record<string, string>): Promise<string | null> {
  // Новая подписка заменяет прежнюю действующую (одна на человека: уникальный индекс).
  await supabase
    .from('card_subscriptions')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .eq('user_id', row.user_id)
    .eq('status', 'active')

  const expiry = params.pg_recurring_profile_expiry_date // YYYYMMDD
  const profileExpiresAt = /^\d{8}$/.test(expiry || '')
    ? `${expiry.slice(0, 4)}-${expiry.slice(4, 6)}-${expiry.slice(6, 8)}T00:00:00Z`
    : null
  const { data, error } = await supabase
    .from('card_subscriptions')
    .insert({
      user_id: row.user_id,
      plan: row.plan,
      billing_period: row.billing_period,
      consented_amount: row.amount,
      recurring_profile_id: params.pg_recurring_profile_id,
      profile_expires_at: profileExpiresAt,
      card_pan: maskCardPan(params.pg_card_pan),
      card_brand: params.pg_card_brand || null,
      consent_at: row.consent_at ?? new Date().toISOString(),
      consent_text_version: CARD_CONSENT_VERSION,
      last_charge_at: new Date().toISOString(),
    })
    .select('id')
    .single()
  if (error || !data) {
    console.error('CRITICAL: cardPayments/result: could not store the recurring profile for', row.id, ':', error?.message)
    await alertFounder(`не удалось сохранить рекуррентный профиль (заказ ${row.id}, пользователь ${row.user_id}). Профиль: ${params.pg_recurring_profile_id}`)
    return null
  }
  await supabase.from('card_payments').update({ subscription_id: data.id }).eq('id', row.id)
  return data.id as string
}

async function isAdmin(userId: string): Promise<boolean> {
  const { data } = await supabase.from('profiles').select('is_admin').eq('id', userId).maybeSingle()
  return data?.is_admin === true
}

