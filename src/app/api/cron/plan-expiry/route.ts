import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { isCronAuthorized } from '@/lib/cronAuth'
import { isSuppressed } from '@/lib/binWatch/email'
import { usersRenewedByCard } from '@/lib/planExpiry/autoRenew'
import { sendPlanExpiryMail } from '@/lib/planExpiry/email'
import { authIdentityOrThrow } from '@/lib/planExpiry/identity'
import { runPlanExpiry } from '@/lib/planExpiry/run'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export const maxDuration = 300

// Раз в сутки в 05:00 UTC (10:00 Алматы): владельцам платного тарифа письмо и
// колокольчик за 3 дня до окончания и в день окончания, а если тариф кончается до
// утреннего прогона, то накануне (решение основателя 29.12.2026). Отдельно от /api/cron/notifications, чтобы сбой или долгая работа
// его разделов не оставили человека без предупреждения. Правила: src/lib/planExpiry.
// В ответе и логе только числа.
export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  const resend = new Resend(process.env.RESEND_API_KEY!)
  const summary = await runPlanExpiry({
    supabase,
    resolveIdentity: id => authIdentityOrThrow(supabase, id),
    isSuppressed,
    sendMail: mail => sendPlanExpiryMail(resend, mail),
    renewedByCard: profiles => usersRenewedByCard(supabase, profiles),
  })
  console.log('plan-expiry:', JSON.stringify(summary))
  return NextResponse.json(summary, { status: summary.ok ? 200 : 502 })
}
