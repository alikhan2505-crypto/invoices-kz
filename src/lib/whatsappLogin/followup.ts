// Одно сообщение в WhatsApp тем, кто зарегистрировался через WhatsApp (29.11.2026, решение
// основателя, текст утверждён им дословно). У таких аккаунтов нет почты (служебный адрес
// wa.invalid), поэтому письма welcome-цепочки им не уходят, и раньше они не получали ничего.
//
// Почему это можно и бесплатно: человек сам написал нам «Вход <код>» прямо перед регистрацией,
// а в течение 24 часов после сообщения клиента Meta разрешает обычный текст без шаблона.
// Шлём через FOLLOWUP_AFTER_HOURS и не позже FOLLOWUP_MAX_AGE_HOURS от регистрации, с запасом
// до конца 24-часового окна. Позже — только платные шаблоны, их не делаем.
//
// Предохранители: только аккаунты, созданные после FOLLOWUP_LAUNCH (старым задним числом не
// пишем); только те, кто вошёл именно через WhatsApp (номер в whatsapp_identities, почты нет);
// не админы, не удалённые; кто уже заполнил реквизиты и банк — не пишем (сообщение было бы
// не о том); ровно один раз: claim строки email_drips (шаг WA_FOLLOWUP_STEP) до отправки,
// сбой отправки — откат, следующий тик попробует снова, пока аккаунт в окне.

import type { SupabaseClient } from '@supabase/supabase-js'

/** Номер шага в email_drips (PK user_id+step). Не пересекается с номерами писем (1–6). */
export const WA_FOLLOWUP_STEP = 101
export const FOLLOWUP_LAUNCH = '2026-11-29T06:00:00Z'
export const FOLLOWUP_AFTER_HOURS = 2
export const FOLLOWUP_MAX_AGE_HOURS = 22

/** Первое предложение — оно же признак нашего сообщения для эха с телефона (см. вебхук). */
export const FOLLOWUP_MARKER = 'Это invoices.kz, спасибо, что вошли через WhatsApp.'

export const FOLLOWUP_TEXT = [
  `Здравствуйте! ${FOLLOWUP_MARKER}`,
  'Чтобы выставить первый счёт, заполните реквизиты и банк, это займёт минуту: https://invoices.kz/dashboard',
  'Если что-то не получается, напишите сюда.',
  'Чтобы не получать такие сообщения, ответьте СТОП.',
].join('\n')

export function followupWindow(now = Date.now()): { newerThan: string; olderThan: string } {
  return {
    newerThan: new Date(Math.max(now - FOLLOWUP_MAX_AGE_HOURS * 3_600_000, new Date(FOLLOWUP_LAUNCH).getTime())).toISOString(),
    olderThan: new Date(now - FOLLOWUP_AFTER_HOURS * 3_600_000).toISOString(),
  }
}

export interface FollowupDeps {
  db: SupabaseClient
  /** Отправка текста на wa_id с номера входа. Бросает при сбое. */
  send: (waId: string, text: string) => Promise<void>
  now?: number
}

export async function sendWhatsAppFollowups(deps: FollowupDeps): Promise<{ sent: number; skipped: number; error?: string }> {
  const { db } = deps
  const { newerThan, olderThan } = followupWindow(deps.now)
  if (newerThan >= olderThan) return { sent: 0, skipped: 0 }

  const { data: profiles, error } = await db
    .from('profiles')
    .select('id, company_name, bin_iin')
    .gte('created_at', newerThan)
    .lte('created_at', olderThan)
    .is('email', null)
    .is('deleted_at', null)
    .not('is_admin', 'is', true)
  if (error) return { sent: 0, skipped: 0, error: error.message }
  const ids = (profiles ?? []).map(p => p.id)
  if (!ids.length) return { sent: 0, skipped: 0 }

  const [{ data: idents, error: identError }, { data: done, error: doneError }, { data: banks, error: bankError }] = await Promise.all([
    db.from('whatsapp_identities').select('user_id, wa_id').in('user_id', ids),
    db.from('email_drips').select('user_id').eq('step', WA_FOLLOWUP_STEP).in('user_id', ids),
    db.from('bank_accounts').select('user_id').in('user_id', ids),
  ])
  // Не знаем, кому уже писали или чей это номер, — не пишем никому: дубль хуже пропуска.
  if (identError || doneError || bankError) return { sent: 0, skipped: 0, error: (identError ?? doneError ?? bankError)!.message }

  const waOf = new Map((idents ?? []).map(r => [r.user_id as string, r.wa_id as string]))
  const already = new Set((done ?? []).map(r => r.user_id as string))
  const withBank = new Set((banks ?? []).map(r => r.user_id as string))

  let sent = 0, skipped = 0
  for (const p of profiles ?? []) {
    const waId = waOf.get(p.id)
    if (!waId || already.has(p.id)) continue
    const ready = !!p.company_name?.trim() && !!p.bin_iin?.trim() && withBank.has(p.id)
    if (ready) { skipped++; continue }

    const { error: claimError } = await db.from('email_drips').insert({ user_id: p.id, step: WA_FOLLOWUP_STEP })
    if (claimError) continue // параллельный вызов успел раньше

    try {
      await deps.send(waId, FOLLOWUP_TEXT)
      sent++
    } catch (e) {
      await db.from('email_drips').delete().eq('user_id', p.id).eq('step', WA_FOLLOWUP_STEP)
      console.error('whatsapp followup: send failed for', p.id, ':', e instanceof Error ? e.message : e)
    }
  }
  return { sent, skipped }
}
