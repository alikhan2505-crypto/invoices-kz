// Пакет документов (src/lib/plans/pricing.ts, DOC_PACK): серверная часть.
// Остаток живёт в profiles.doc_credits / doc_credits_expires_at; начислить и потратить —
// только функциями базы grant_doc_pack / consume_doc_credit (service_role), одной командой,
// чтобы параллельные клики и повторные начисления не расходились.

import type { SupabaseClient } from '@supabase/supabase-js'
import { parseDbTimestamp } from '@/lib/plan'

/** Инструменты, в которых тратится пакет (счёт сюда не входит: счета бесплатны в кабинете). */
export const DOC_CREDIT_TOOLS = ['kp', 'avr', 'nakladnaya'] as const

export function isDocCreditTool(tool: unknown): boolean {
  return typeof tool === 'string' && (DOC_CREDIT_TOOLS as readonly string[]).includes(tool)
}

export interface DocCredits {
  credits: number
  /** ISO-дата конца пакета; null, если пакета нет. */
  until: string | null
}

/** Действующий остаток: истёкший пакет считается нулём. */
export function effectiveCredits(row: { doc_credits?: unknown; doc_credits_expires_at?: unknown } | null | undefined, now = Date.now()): DocCredits {
  const credits = typeof row?.doc_credits === 'number' ? row.doc_credits : 0
  const end = parseDbTimestamp(typeof row?.doc_credits_expires_at === 'string' ? row.doc_credits_expires_at : null)
  if (!end || end.getTime() <= now || credits <= 0) return { credits: 0, until: null }
  return { credits, until: end.toISOString() }
}

/** Вошедший пользователь из заголовка Authorization: Bearer; null — аноним или токен негоден. */
export async function userIdFromRequest(auth: SupabaseClient, headers: Headers): Promise<string | null> {
  const token = headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  try {
    const { data, error } = await auth.auth.getUser(token)
    if (error || !data?.user) return null
    return data.user.id
  } catch {
    return null
  }
}

export async function readDocCredits(db: SupabaseClient, userId: string): Promise<DocCredits | null> {
  const { data, error } = await db.from('profiles').select('doc_credits, doc_credits_expires_at').eq('id', userId).maybeSingle()
  if (error) return null
  return effectiveCredits(data)
}

/** Потратить один документ. Остаток после списания, или null — пакета нет / сбой. */
export async function consumeDocCredit(db: SupabaseClient, userId: string): Promise<DocCredits | null> {
  const { data, error } = await db.rpc('consume_doc_credit', { p_user: userId })
  if (error) {
    console.error('doc credits: consume failed for', userId, ':', error.message)
    return null
  }
  const left = Number(data)
  if (!Number.isFinite(left) || left < 0) return null
  const after = await readDocCredits(db, userId)
  return { credits: left, until: after?.until ?? null }
}

/**
 * Начислить пакет за конкретную оплату (строка payment_requests, plan 'docs10', уже 'paid').
 * Идемпотентно: функция базы помечает строку credits_granted_at и прибавляет документы в
 * одной транзакции, повтор (таймаут, крон, вторая вкладка) второй раз не начислит.
 * granted=false — уже было начислено раньше. Бросает при сбое: вызывающий логирует CRITICAL.
 */
export async function grantDocPack(db: SupabaseClient, paymentId: string, count: number, days: number): Promise<DocCredits & { granted: boolean }> {
  const { data, error } = await db.rpc('grant_doc_pack', { p_payment_id: paymentId, p_count: count, p_days: days })
  if (error) throw new Error(`grant_doc_pack failed: ${error.message}`)
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('grant_doc_pack: payment or profile not found')
  return { granted: row.granted === true, credits: Number(row.credits) || 0, until: row.expires_at ? new Date(row.expires_at).toISOString() : null }
}