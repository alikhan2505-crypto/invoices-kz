import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { getFreedomPayConfig, initPayment, siteBaseUrl } from '@/lib/freedomPay/client'
import { cardPaymentsAvailableFor } from '@/lib/cardPayments/gate'
import { getPlanAmount, type BillingPeriod } from '@/lib/plans/pricing'
import { isPlanDowngradeBlockedFor } from '@/lib/plans/downgradeGuard'
import { CARD_CONSENT_VERSION } from '@/lib/cardPayments/consent'

const supabaseAuth = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)
const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

const RATE_LIMIT = 5
const RATE_WINDOW_MS = 60_000
/** Срок рекуррентного профиля, мес. Хватает на годы продлений; потом человек подтвердит карту заново. */
const RECURRING_MONTHS = 60

// Старт оплаты картой: создаёт строку card_payments и платёж у Freedom Pay, возвращает
// адрес их страницы. Цену считает только сервер (PLAN_PRICES), кошелёк в карточной
// оплате не участвует. Автопродление включается только явным согласием (consent: true).
export async function POST(req: NextRequest) {
  try {
    const cfg = getFreedomPayConfig()
    if (!cfg) return NextResponse.json({ error: 'card_unavailable' }, { status: 503 })

    const accessToken = req.headers.get('authorization')?.replace('Bearer ', '')
    const { data: { user } } = accessToken ? await supabaseAuth.auth.getUser(accessToken) : { data: { user: null } }
    if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    if (!(await cardPaymentsAvailableFor(user.id))) return NextResponse.json({ error: 'card_unavailable' }, { status: 403 })

    const body = await req.json().catch(() => ({}))
    const { plan, period, autoRenew, consent } = body as { plan?: unknown; period?: unknown; autoRenew?: unknown; consent?: unknown }
    if (plan !== 'basic' && plan !== 'pro') return NextResponse.json({ error: 'Missing params' }, { status: 400 })
    if (period !== undefined && period !== null && period !== 'monthly' && period !== 'annual') {
      return NextResponse.json({ error: 'Invalid period' }, { status: 400 })
    }
    const billingPeriod: BillingPeriod = period === 'annual' ? 'annual' : 'monthly'
    const wantsAutoRenew = autoRenew === true
    // Согласие на повторные списания: только явная галочка, не «по умолчанию».
    if (wantsAutoRenew && consent !== true) return NextResponse.json({ error: 'consent_required' }, { status: 400 })

    // Базовый поверх действующего Про заменил бы Про и сжёг оплаченные дни.
    if (await isPlanDowngradeBlockedFor(user.id, plan)) return NextResponse.json({ error: 'downgrade_blocked' }, { status: 409 })

    const { count: recent, error: rateError } = await supabase
      .from('card_payments')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .gte('created_at', new Date(Date.now() - RATE_WINDOW_MS).toISOString())
    if (rateError) console.error('Card create: rate-limit count failed, allowing request:', rateError.message)
    else if ((recent ?? 0) >= RATE_LIMIT) return NextResponse.json({ error: 'rate_limited' }, { status: 429 })

    // Прежние незавершённые попытки закрываем: открыта должна быть одна страница оплаты.
    // Опоздавший успех по такой строке всё равно засчитается (claim берёт и 'expired').
    await supabase.from('card_payments').update({ status: 'expired' }).eq('user_id', user.id).eq('status', 'pending').eq('kind', 'first')

    const amount = getPlanAmount(plan, billingPeriod)
    const { data: row, error: insertError } = await supabase
      .from('card_payments')
      .insert({
        user_id: user.id,
        plan,
        billing_period: billingPeriod,
        amount,
        kind: 'first',
        auto_renew: wantsAutoRenew,
        consent_at: wantsAutoRenew ? new Date().toISOString() : null,
        testing: cfg.testing,
      })
      .select('id')
      .single()
    if (insertError || !row) {
      console.error('Card create: could not persist the payment row:', insertError?.message)
      return NextResponse.json({ error: 'tracking_failed' }, { status: 502 })
    }

    const base = siteBaseUrl()
    const planName = plan === 'pro' ? 'Про' : 'Базовый'
    const result = await initPayment(cfg, {
      orderId: row.id,
      amount,
      description: `Подписка «${planName}» invoices.kz, ${billingPeriod === 'annual' ? 'год' : 'месяц'}`,
      userId: user.id,
      email: user.email && !/\.invalid$/i.test(user.email) ? user.email : null,
      recurringMonths: wantsAutoRenew ? RECURRING_MONTHS : undefined,
      resultUrl: `${base}/api/payment/card/result`,
      successUrl: `${base}/upgrade?card_order=${row.id}`,
      failureUrl: `${base}/upgrade?card_order=${row.id}&card_failed=1`,
    })
    if (!result.ok) {
      console.error('Card create: Freedom Pay refused init_payment:', result.code, result.description)
      await supabase.from('card_payments').update({ status: 'failed', failure_code: result.code, failure_description: result.description.slice(0, 300) }).eq('id', row.id)
      return NextResponse.json({ error: 'provider_error' }, { status: 502 })
    }
    if (result.paymentId) await supabase.from('card_payments').update({ provider_payment_id: result.paymentId }).eq('id', row.id)

    return NextResponse.json({ order_id: row.id, redirect_url: result.redirectUrl, consent_version: wantsAutoRenew ? CARD_CONSENT_VERSION : null })
  } catch (e) {
    console.error('Card create error:', e)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
}
