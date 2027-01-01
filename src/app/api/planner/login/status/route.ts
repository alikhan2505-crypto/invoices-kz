import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { signPlannerCookie } from '@/lib/plannerSession'
import { PLANNER_COOKIE_NAME } from '@/lib/plannerAuth'
import { isLoginScreen } from '@/lib/planner/loginScreen'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Без авторизации (устройство ещё не залогинено), поэтому ответ никогда не
// содержит owner_profile_id или что-либо из профиля -- аноним, знающий
// только code, не должен узнать ничего сверх трёх статусов.
//
// Кука ставится ЗДЕСЬ, на сервере, повторно читающем статус строки из базы
// в этом же запросе -- никакого отдельного маршрута "выдай мне куку",
// который бы поверил утверждению браузера "я видел confirmed".
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get('code') || ''
  if (!code) return NextResponse.json({ error: 'bad_code' }, { status: 400 })

  // Код виден в QR всем, вход забирает только экран, который его запросил. Остальным всегда один ответ, без
  // обращения к базе: по нему не понять, подтвердил ли владелец вход, и код остаётся настоящему экрану.
  // Именно expired, а не pending: экран, потерявший куку, сам запросит новый QR, а не зависнет на старом.
  if (!isLoginScreen(req, code)) return NextResponse.json({ status: 'expired' })

  const { data: session } = await supabase
    .from('planner_sessions')
    .select('status, site_id, owner_profile_id, expires_at')
    .eq('code', code)
    .maybeSingle()

  if (!session) return NextResponse.json({ status: 'expired' })

  if (session.status === 'pending') {
    const expired = new Date(session.expires_at).getTime() < Date.now()
    return NextResponse.json({ status: expired ? 'expired' : 'pending' })
  }

  // confirmed
  if (!session.owner_profile_id) return NextResponse.json({ status: 'expired' })

  const { data: site } = await supabase.from('salon_sites').select('slug').eq('id', session.site_id).maybeSingle()
  if (!site) return NextResponse.json({ status: 'expired' })

  // Код одноразовый (аудит 25.10.2026): раньше подтверждённая строка жила
  // вечно, и любой, кто узнал code (адресная строка, логи, история браузера),
  // мог бесконечно выпускать себе свежие куки владельца. Теперь строка
  // удаляется атомарным delete..returning: ровно один запрос получает куку,
  // остальные видят expired. Протухший confirmed тоже не выдаёт куку.
  const { data: claimed } = await supabase
    .from('planner_sessions')
    .delete()
    .eq('code', code)
    .eq('status', 'confirmed')
    .gt('expires_at', new Date().toISOString())
    .select('id')
    .maybeSingle()
  if (!claimed) return NextResponse.json({ status: 'expired' })

  const cookie = signPlannerCookie({ ownerProfileId: session.owner_profile_id, siteId: session.site_id })
  const res = NextResponse.json({ status: 'confirmed', siteSlug: site.slug })
  res.cookies.set(PLANNER_COOKIE_NAME, cookie, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 24 * 60 * 60,
  })
  return res
}
