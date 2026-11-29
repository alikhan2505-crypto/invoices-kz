// Добор пакетов документов, которые оплачены, но ещё не начислены (29.11.2026, ревью):
//  - человек оплатил и закрыл окно до того, как оно увидело оплату: строка 'pending'
//    висит до крона kaspi-poll (на деле раз в несколько часов);
//  - начисление после оплаты не прошло (сбой базы): строка 'paid' без credits_granted_at.
// settleUserDocPacks зовут квоты инструментов для вошедшего (дешёвый запрос, если висящих
// строк нет), retryUngrantedDocPacks — крон kaspi-poll для всех.

import type { SupabaseClient } from '@supabase/supabase-js'
import { DOC_PACK } from '@/lib/plans/pricing'
import { grantDocPack } from '@/lib/docCredits'
import { checkAndSettlePlanPayment, type PlanPaymentRow } from '@/lib/kaspiPay/settlePlanPayment'

const COLUMNS = 'id, user_id, plan, amount, qr_operation_id, created_at, billing_period, wallet_amount, status, credits_granted_at'

type Row = PlanPaymentRow & { status: string; credits_granted_at: string | null }

async function grantRow(db: SupabaseClient, row: Row): Promise<boolean> {
  try {
    await grantDocPack(db, row.id, DOC_PACK.count, DOC_PACK.days)
    return true
  } catch (e) {
    console.error('doc pack: grant retry failed for payment', row.id, ':', e instanceof Error ? e.message : e)
    return false
  }
}

/** Свои висящие/неначисленные пакеты пользователя. Не бросает. */
export async function settleUserDocPacks(db: SupabaseClient, userId: string): Promise<void> {
  try {
    const { data, error } = await db.from('payment_requests').select(COLUMNS)
      .eq('user_id', userId).eq('plan', DOC_PACK.key)
      .or('status.eq.pending,and(status.eq.paid,credits_granted_at.is.null)')
    if (error || !data?.length) return
    for (const row of data as Row[]) {
      if (row.status === 'pending') {
        try { await checkAndSettlePlanPayment(row) } catch (e) {
          console.error('doc pack: settle check failed for payment', row.id, ':', e instanceof Error ? e.message : e)
        }
      } else {
        await grantRow(db, row)
      }
    }
  } catch (e) {
    console.error('doc pack: settleUserDocPacks failed for', userId, ':', e instanceof Error ? e.message : e)
  }
}

/** Все оплаченные, но не начисленные пакеты (для крона). Возвращает, сколько начислено. */
export async function retryUngrantedDocPacks(db: SupabaseClient): Promise<number> {
  const { data, error } = await db.from('payment_requests').select(COLUMNS)
    .eq('plan', DOC_PACK.key).eq('status', 'paid').is('credits_granted_at', null)
  if (error) {
    // До миграции doc_credits_idempotent.sql колонки нет — это не сбой начисления.
    if (!/credits_granted_at/.test(error.message)) console.error('doc pack: ungranted sweep failed:', error.message)
    return 0
  }
  let n = 0
  for (const row of (data ?? []) as Row[]) if (await grantRow(db, row)) n++
  return n
}
