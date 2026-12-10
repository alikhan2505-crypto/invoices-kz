import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)
const supabaseAuth = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Страница оплаты живёт час; дольше «ожидает» не показываем (колбэк не пришёл — человек не платил).
const SHOWN_PENDING_MS = 2 * 60 * 60 * 1000

// Статус карточного платежа для страницы /upgrade после возврата с Freedom Pay.
// Только читает: оплачивает строку колбэк (api/payment/card/result), не эта ручка.
export async function GET(req: NextRequest) {
  const accessToken = req.headers.get('authorization')?.replace('Bearer ', '')
  const { data: { user } } = accessToken ? await supabaseAuth.auth.getUser(accessToken) : { data: { user: null } }
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const order = req.nextUrl.searchParams.get('order') || ''
  if (!UUID_RE.test(order)) return NextResponse.json({ status: null })

  const { data: row } = await supabase
    .from('card_payments')
    .select('status, plan, billing_period, amount, auto_renew, subscription_id, card_pan, created_at')
    .eq('id', order)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!row) return NextResponse.json({ status: null })

  let status: string = row.status
  if (status === 'pending' && Date.now() - new Date(row.created_at).getTime() > SHOWN_PENDING_MS) status = 'expired'
  return NextResponse.json({
    status,
    plan: row.plan,
    period: row.billing_period,
    amount: row.amount,
    auto_renew: row.auto_renew,
    // Подписка реально заведена (профиль получен), а не только запрошена галочкой.
    subscription_active: !!row.subscription_id,
    card: row.card_pan,
  })
}
