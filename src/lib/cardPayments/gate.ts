import { createClient } from '@supabase/supabase-js'
import { getFreedomPayConfig } from '@/lib/freedomPay/client'
import { isCardTester } from './testers'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

/**
 * Кому доступна оплата картой. Пока основатель не проверил её сам, она открыта
 * только администраторам (правило «новое только админу до проверки»). Открыть всем:
 * переменная окружения CARD_PAYMENTS_PUBLIC=1. Нет ключей мерчанта: закрыто всем.
 * Кроме админов оплата открыта тестировщикам из CARD_PAYMENTS_ALLOW_EMAILS (testers.ts).
 */
export async function cardPaymentsAvailableFor(userId: string): Promise<boolean> {
  if (!getFreedomPayConfig()) return false
  if (process.env.CARD_PAYMENTS_PUBLIC === '1') return true
  const { data } = await supabase.from('profiles').select('is_admin').eq('id', userId).maybeSingle()
  if (data?.is_admin === true) return true
  return isCardTester(supabase, userId)
}
