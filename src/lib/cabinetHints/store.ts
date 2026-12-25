// Факты для подсказок в кабинете и запись событий показа (таблица cabinet_hints,
// миграция supabase/migrations/cabinet_hints.sql). Только service-role через
// /api/cabinet-hints; user_id всегда из токена, не из тела запроса.

import type { SupabaseClient } from '@supabase/supabase-js'
import { binWatchLimit, canUseBinWatch } from '@/lib/binWatch/config'
import { firstRealEmail } from '@/lib/whatsappLogin/placeholderEmail'
import type { HintFacts, HintInvoice, HintKey, HintPage, HintState } from './rules'

/** Колонки тарифа, которые читают getActivePlan и правило «акт» (trial_docs открывает акты в триале), и почта для слежения. */
export const HINT_PROFILE_COLUMNS = 'plan, plan_expires_at, bonus_expires_at, trial_expires_at, trial_docs, is_admin, email'

export const HINT_EVENTS = ['view', 'click', 'dismiss'] as const
export type HintEvent = (typeof HINT_EVENTS)[number]
export const isHintEvent = (v: unknown): v is HintEvent =>
  typeof v === 'string' && (HINT_EVENTS as readonly string[]).includes(v)

type DbError = { message: string; code?: string } | null

function fail(what: string, error: DbError): never {
  throw new Error(`cabinet hints: ${what}: ${error?.message ?? 'unknown'}`)
}

async function countOf(query: PromiseLike<{ count?: number | null; error: DbError }>, what: string): Promise<number> {
  const { count, error } = await query
  if (error) fail(what, error)
  return count ?? 0
}

export async function loadHintProfile(db: SupabaseClient, userId: string): Promise<Record<string, unknown> | null> {
  const { data, error } = await db.from('profiles').select(HINT_PROFILE_COLUMNS).eq('id', userId).maybeSingle()
  if (error) fail('profile', error)
  return (data as Record<string, unknown> | null) ?? null
}

/** Факты для страницы: только те запросы, что нужны её правилам. */
export async function loadHintFacts(
  db: SupabaseClient,
  userId: string,
  profile: Record<string, unknown> | null,
  page: HintPage,
  invoiceId: string | null,
  now: Date,
  /** Адрес из auth.users (у вошедших через WhatsApp служебный wa.invalid). */
  authEmail: string | null = null,
): Promise<HintFacts> {
  const isAdmin = profile?.is_admin === true
  const statesQuery = db.from('cabinet_hints').select('hint, first_shown_at, clicked_at, dismissed_at').eq('user_id', userId)

  let invoiceCount = 0
  let avrCount = 0
  let watchCount = 0
  let invoice: HintInvoice | null = null
  if (page === 'history') {
    const [inv, avr, toolAvr] = await Promise.all([
      countOf(db.from('invoices').select('id', { count: 'exact', head: true }).eq('user_id', userId).neq('status', 'cancelled'), 'invoices'),
      countOf(db.from('avr_documents').select('id', { count: 'exact', head: true }).eq('user_id', userId), 'avr_documents'),
      countOf(db.from('tool_events').select('id', { count: 'exact', head: true }).eq('user_id', userId).eq('event', 'doc').eq('tool', 'avr'), 'tool_events'),
    ])
    invoiceCount = inv
    avrCount = avr + toolAvr
  } else if (invoiceId) {
    const [row, watches] = await Promise.all([
      db.from('invoices').select('id, status, viewed_at, client_bin, client_name').eq('id', invoiceId).eq('user_id', userId).maybeSingle(),
      countOf(db.from('bin_watch').select('id', { count: 'exact', head: true }).eq('user_id', userId), 'bin_watch'),
    ])
    if (row.error) fail('invoice', row.error)
    invoice = (row.data as HintInvoice | null) ?? null
    watchCount = watches
  }

  const states = await statesQuery
  if (states.error) fail('states', states.error)

  return {
    profile,
    invoiceCount,
    avrCount,
    watchCount,
    watchAvailable: canUseBinWatch(isAdmin),
    watchLimit: binWatchLimit(profile, now),
    mailable: !!firstRealEmail(authEmail, profile?.email),
    invoice,
    states: (states.data as HintState[] | null) ?? [],
  }
}

/**
 * Событие подсказки. view: строка появляется при первом показе и больше не меняется.
 * click и dismiss: время ставится один раз; если показ не записался (сбой сети), строка
 * создаётся сразу с этим временем. Код 23505 (строку вставил параллельный запрос) не ошибка.
 */
export async function recordHintEvent(
  db: SupabaseClient,
  userId: string,
  hint: HintKey,
  event: HintEvent,
  invoiceId: string | null,
  now: Date,
): Promise<void> {
  const at = now.toISOString()
  const { data: row, error } = await db
    .from('cabinet_hints').select('clicked_at, dismissed_at')
    .eq('user_id', userId).eq('hint', hint).maybeSingle()
  if (error) fail('read state', error)

  const column = event === 'click' ? 'clicked_at' : event === 'dismiss' ? 'dismissed_at' : null
  if (!row) {
    const insert = {
      user_id: userId, hint, first_shown_at: at, invoice_id: invoiceId,
      clicked_at: event === 'click' ? at : null,
      dismissed_at: event === 'dismiss' ? at : null,
    }
    const { error: insertError } = await db.from('cabinet_hints').insert(insert)
    if (!insertError) return
    if (insertError.code !== '23505') fail('insert', insertError)
    if (!column) return
  } else if (!column || (row as Record<string, unknown>)[column]) {
    return
  }

  const { error: updateError } = await db
    .from('cabinet_hints').update({ [column]: at })
    .eq('user_id', userId).eq('hint', hint)
  if (updateError) fail('update', updateError)
}
