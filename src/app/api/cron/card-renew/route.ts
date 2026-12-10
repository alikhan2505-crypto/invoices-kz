import { NextResponse } from 'next/server'
import { isCronAuthorized } from '@/lib/cronAuth'
import { runCardRenewals } from '@/lib/cardPayments/renew'

// Ежедневное автопродление карточных подписок (только у тех, кто сам поставил галочку).
// Списывает за сутки до конца оплаченного срока; результат приходит колбэком
// (api/payment/card/result). Правила: src/lib/cardPayments/renew.ts.
export const maxDuration = 60

async function run(request: Request) {
  if (!isCronAuthorized(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const summary = await runCardRenewals()
  return NextResponse.json(summary)
}

export const GET = run
export const POST = run
