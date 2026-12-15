import type { SupabaseClient } from '@supabase/supabase-js'

// Тестировщики оплаты картой: сотрудники платёжной организации и подобные гости, которым
// нужно проверить оплату и автосписание самим, но не нужна админка (она видит данные всех
// клиентов). Список адресов в переменной окружения CARD_PAYMENTS_ALLOW_EMAILS через запятую.
// Права только на карточную оплату и включение тарифа тестовым платежом, ничего больше.
// Доступ даёт совпадение подтверждённой почты аккаунта: вход у нас только по коду из письма,
// поэтому чужой адрес без доступа к ящику не зарегистрировать.

export function cardTesterEmails(env: string | undefined = process.env.CARD_PAYMENTS_ALLOW_EMAILS): string[] {
  return (env || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
}

export async function isCardTester(
  supabase: SupabaseClient,
  userId: string,
  env: string | undefined = process.env.CARD_PAYMENTS_ALLOW_EMAILS,
): Promise<boolean> {
  const list = cardTesterEmails(env)
  if (list.length === 0) return false
  try {
    const { data, error } = await supabase.auth.admin.getUserById(userId)
    if (error) return false
    const user = data?.user
    const email = user?.email?.trim().toLowerCase()
    return Boolean(email && user?.email_confirmed_at && list.includes(email))
  } catch {
    return false
  }
}
