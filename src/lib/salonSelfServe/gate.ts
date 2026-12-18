import type { SupabaseClient } from '@supabase/supabase-js'

// Кому открыт самостоятельный путь салона. Правило проекта «новое только админу до проверки
// основателем»: админ, тестировщики по почте (SALON_SELF_SERVE_ALLOW_EMAILS, через запятую,
// как CARD_PAYMENTS_ALLOW_EMAILS) и все, когда основатель поставит SALON_SELF_SERVE_PUBLIC=1.
// Почта сверяется только подтверждённая: вход у нас по коду из письма, чужой ящик не подделать.

export function salonTesterEmails(raw: string | undefined): string[] {
  return (raw || '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)
}

export async function salonSelfServeAvailableFor(
  db: SupabaseClient,
  userId: string,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  if (env.SALON_SELF_SERVE_PUBLIC === '1') return true
  const { data, error } = await db.from('profiles').select('is_admin').eq('id', userId).maybeSingle()
  if (!error && (data as { is_admin?: unknown } | null)?.is_admin === true) return true
  const list = salonTesterEmails(env.SALON_SELF_SERVE_ALLOW_EMAILS)
  if (list.length === 0) return false
  try {
    const { data: u, error: e } = await db.auth.admin.getUserById(userId)
    if (e) return false
    const email = u?.user?.email?.trim().toLowerCase()
    return Boolean(email && u?.user?.email_confirmed_at && list.includes(email))
  } catch {
    return false
  }
}
