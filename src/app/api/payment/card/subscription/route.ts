import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { cardPaymentsAvailableFor } from '@/lib/cardPayments/gate'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)
const supabaseAuth = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
)

async function authedUser(req: NextRequest) {
  const accessToken = req.headers.get('authorization')?.replace('Bearer ', '')
  const { data: { user } } = accessToken ? await supabaseAuth.auth.getUser(accessToken) : { data: { user: null } }
  return user
}

// GET: можно ли платить картой этому человеку и какая у него подписка.
// enabled=false: страница прячет карточный блок целиком.
export async function GET(req: NextRequest) {
  const user = await authedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const enabled = await cardPaymentsAvailableFor(user.id)
  // Подписка нужна и тому, у кого оплату картой потом закрыли: чтобы мог отключить.
  const { data: sub } = await supabase
    .from('card_subscriptions')
    .select('id, plan, billing_period, consented_amount, card_pan, card_brand, status, last_error')
    .eq('user_id', user.id)
    .eq('status', 'active')
    .maybeSingle()
  return NextResponse.json({ enabled, subscription: sub ?? null })
}

// DELETE: отключить автопродление. У карточного профиля в Freedom Pay отмены нет в API,
// поэтому мы просто перестаём списывать (повторное списание делаем только мы).
export async function DELETE(req: NextRequest) {
  const user = await authedUser(req)
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const { data, error } = await supabase
    .from('card_subscriptions')
    .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
    .eq('user_id', user.id)
    .eq('status', 'active')
    .select('id')
  if (error) {
    console.error('Card subscription cancel failed for', user.id, ':', error.message)
    return NextResponse.json({ error: 'Server error' }, { status: 500 })
  }
  return NextResponse.json({ cancelled: (data?.length ?? 0) > 0 })
}
