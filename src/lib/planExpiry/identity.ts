// Адрес человека для письма об окончании тарифа. Общая getAuthIdentity
// (src/lib/welcomeDrip.ts) на любой сбой отвечает «адреса нет»: там письмо догонит
// следующий прогон. Здесь у последнего напоминания следующего прогона не будет,
// поэтому сбой повторяем, а если не помогло, бросаем: человек попадёт в failed и в лог.

import type { SupabaseClient } from '@supabase/supabase-js'

const ATTEMPTS = 3

export async function authIdentityOrThrow(
  supabase: SupabaseClient,
  userId: string,
  sleep: (ms: number) => Promise<void> = ms => new Promise<void>(r => setTimeout(r, ms)),
): Promise<{ confirmed: boolean; email: string | null }> {
  let message = ''
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    try {
      const { data, error } = await supabase.auth.admin.getUserById(userId)
      if (data?.user) return { confirmed: !!data.user.email_confirmed_at, email: data.user.email || null }
      // Такого пользователя в auth нет: это ответ, а не сбой.
      if (error?.status === 404) return { confirmed: false, email: null }
      message = error?.message ?? 'empty response'
    } catch (e) {
      message = e instanceof Error ? e.message : String(e)
    }
    if (attempt < ATTEMPTS) await sleep(attempt * 1000)
  }
  throw new Error(`auth lookup failed: ${message}`)
}
