// Суточный прогон «ваш тариф заканчивается» (крон /api/cron/plan-expiry):
// письмо и колокольчик за 3 дня и в день окончания (или накануне, см. stage.ts).
//
// Отметка «отправлено» хранится в общей таблице счётчиков tool_kontragent_checks
// (src/lib/windowLimits.ts, без миграции): своя строка на человека, канал, этап и
// ДАТУ окончания. Отметка ставится ДО отправки и атомарно, поэтому два
// одновременных прогона двух писем не дадут. Продлил тариф: дата другая, ключ
// другой, напоминание придёт снова.
//
// Всё внешнее (почта, auth, карты, часы) приходит через deps: проверяется без сети.

import type { SupabaseClient } from '@supabase/supabase-js'
import { looksLikeEmail, normalizeEmail } from '@/lib/emailDeliverability'
import { preferenceFor, NOTIFY_PROFILE_COLUMNS, type NotifyProfile } from '@/lib/notificationPrefs'
import { selectWithNotificationPrefs } from '@/lib/notificationPrefsServer'
import { parseDbTimestamp } from '@/lib/plan'
import { claimWindowSlot, releaseWindowSlot, windowKey } from '@/lib/windowLimits'
import { planExpiryHtml, type PlanExpiryMail, type SendOutcome } from './email'
import { almatyDateKey, followOnAfterPlan, reminderStage, reminderWindowEnd, type PlanExpiryProfile } from './stage'
import { PRO_EMAIL_ON_HOLD, planExpiryLang, planExpiryTexts, type PaidPlan } from './texts'

export const PLAN_EXPIRY_EVENT = 'plan_expiring' as const
export const PLAN_EXPIRY_PREFIX = 'planexp'
/** Запас до maxDuration маршрута (300 с): новых людей после этого не начинаем. */
const DEADLINE_MS = 230_000

const PLAN_COLUMNS = 'plan, plan_expires_at, bonus_expires_at, trial_expires_at'

type Row = NotifyProfile & PlanExpiryProfile & { id: string }

export interface PlanExpiryDeps {
  supabase: SupabaseClient
  /** Адрес из auth.users; confirmed=false: не пишем. */
  resolveIdentity: (userId: string) => Promise<{ confirmed: boolean; email: string | null }>
  isSuppressed: (email: string) => Promise<boolean>
  sendMail: (mail: PlanExpiryMail) => Promise<SendOutcome>
  /** Кому тариф продлит карта сама. Бросает, если узнать не удалось. */
  renewedByCard: (profiles: Row[]) => Promise<Set<string>>
  /** Не слать письма владельцам Про (по умолчанию PRO_EMAIL_ON_HOLD из texts.ts). */
  holdProEmail?: boolean
  now?: () => number
}

export interface PlanExpirySummary {
  ok: boolean
  reason?: string
  /** Кому сейчас положено напоминание. */
  due: number
  emails: number
  bells: number
  /** Автооплата картой или тариф продлён, пока шёл прогон. */
  skippedRenewed: number
  /** Письмо не положено: выключено в настройках, нет адреса, адрес подавлен. */
  emailSkipped: number
  /** Письмо Про придержано до решения основателя, колокольчик ушёл. */
  emailHeld: number
  failed: number
  /** Не хватило времени прогона. */
  deferred: number
}

export async function runPlanExpiry(deps: PlanExpiryDeps): Promise<PlanExpirySummary> {
  const { supabase } = deps
  const clock = deps.now ?? Date.now
  const startedAt = clock()
  const now = new Date(startedAt)
  const summary: PlanExpirySummary = { ok: true, due: 0, emails: 0, bells: 0, skippedRenewed: 0, emailSkipped: 0, emailHeld: 0, failed: 0, deferred: 0 }

  // plan_expires_at: timestamp без зоны в UTC, зону в литерале Postgres
  // отбрасывает, поэтому ISO-строка сравнивается верно. Бессрочный тариф (null)
  // сюда не попадает. Раньше кончается, раньше обрабатываем.
  const { data, error } = await selectWithNotificationPrefs<Row[]>(
    `id, ${NOTIFY_PROFILE_COLUMNS}, ${PLAN_COLUMNS}`,
    cols => supabase
      .from('profiles')
      .select(cols)
      .in('plan', ['basic', 'pro'])
      .gte('plan_expires_at', now.toISOString())
      .lt('plan_expires_at', reminderWindowEnd(now).toISOString())
      .is('deleted_at', null)
      .not('is_admin', 'is', true)
      .order('plan_expires_at', { ascending: true }) as unknown as PromiseLike<{ data: Row[] | null; error: { code?: string; message?: string } | null }>,
  )
  if (error) {
    console.error('plan-expiry: read profiles failed:', error.message)
    return { ...summary, ok: false, reason: 'read_failed' }
  }
  const due = (data ?? []).filter(p => {
    const expiresAt = parseDbTimestamp(p.plan_expires_at)
    return !!expiresAt && !!reminderStage(expiresAt, now)
  })
  summary.due = due.length

  let byCard: Set<string>
  try {
    byCard = await deps.renewedByCard(due)
  } catch (e) {
    console.error('plan-expiry:', e instanceof Error ? e.message : e)
    return { ...summary, ok: false, reason: 'card_subscriptions_failed' }
  }

  for (const p of due) {
    if (clock() - startedAt >= DEADLINE_MS) { summary.deferred++; continue }
    if (byCard.has(p.id)) { summary.skippedRenewed++; continue }
    try {
      await remind(deps, p, clock, summary)
    } catch (e) {
      // Сбой у одного человека остальных не останавливает.
      summary.failed++
      console.error('plan-expiry: failed for', p.id, ':', e instanceof Error ? e.message : e)
    }
  }
  return summary
}

async function remind(deps: PlanExpiryDeps, p: Row, clock: () => number, summary: PlanExpirySummary): Promise<void> {
  const { supabase } = deps
  // Свежая строка перед отправкой: человек мог продлить, пока шёл прогон.
  const { data: fresh, error } = await supabase.from('profiles').select(PLAN_COLUMNS).eq('id', p.id).maybeSingle()
  if (error) throw new Error(`profile re-read failed: ${error.message}`)
  const current = fresh as PlanExpiryProfile | null
  const expiresAt = parseDbTimestamp(current?.plan_expires_at)
  if (!current || !expiresAt || current.plan !== p.plan || current.plan_expires_at !== p.plan_expires_at) { summary.skippedRenewed++; return }
  const stage = reminderStage(expiresAt, new Date(clock()))
  if (!stage) return

  const lang = planExpiryLang(null) // язык пользователя на сервере не хранится, см. texts.ts
  const texts = planExpiryTexts(lang, { stage, plan: current.plan as PaidPlan, expiresAt, followOn: followOnAfterPlan(current, expiresAt) })
  const day = almatyDateKey(expiresAt)
  // Накануне и в день окончания: одно и то же последнее напоминание, ключ общий.
  const slot = stage === 'before' ? 'before' : 'last'
  const keyFor = (channel: 'bell' | 'email') => windowKey(PLAN_EXPIRY_PREFIX, `${p.id}|${channel}|${slot}`, day)
  /** true: отметка наша, можно слать. */
  const claim = async (key: string): Promise<boolean> => {
    const claimed = await claimWindowSlot(supabase, key, 1)
    if (!claimed.ok && claimed.reason === 'error') summary.failed++
    return claimed.ok
  }

  // Колокольчик: всегда, выключателя у него в проекте нет.
  const bellKey = keyFor('bell')
  if (await claim(bellKey)) {
    const { error: bellError } = await supabase
      .from('app_notifications')
      .insert({ user_id: p.id, title: texts.bellTitle, body: texts.bellBody, link: '/upgrade' })
    if (bellError) {
      summary.failed++
      console.error('plan-expiry: bell failed for', p.id, ':', bellError.message)
      // Код есть, значит ответила сама база и записи точно нет.
      if (bellError.code) await releaseWindowSlot(supabase, bellKey)
    } else summary.bells++
  }

  // Письмо: включено, пока владелец сам не выключил его в «Уведомлениях». Отписка
  // от писем с советами (email_optout) сюда не относится.
  if (!preferenceFor(p, PLAN_EXPIRY_EVENT, 'email')) { summary.emailSkipped++; return }
  // Отметку не ставим: решат, пока тариф идёт, и письмо уйдёт следующим прогоном.
  if (current.plan === 'pro' && (deps.holdProEmail ?? PRO_EMAIL_ON_HOLD)) { summary.emailHeld++; return }
  const identity = await deps.resolveIdentity(p.id)
  // Только адрес, на который человек входит: profiles.email он пишет сам.
  const email = identity.confirmed ? normalizeEmail(identity.email) : ''
  if (!looksLikeEmail(email) || email.endsWith('.invalid') || await deps.isSuppressed(email)) { summary.emailSkipped++; return }

  const mailKey = keyFor('email')
  if (!(await claim(mailKey))) return
  const outcome = await deps.sendMail({
    to: email,
    subject: texts.subject,
    html: planExpiryHtml(texts, lang),
    idempotencyKey: `plan-expiry/${p.id}/${stage}/${day}`,
  })
  if (outcome === 'sent') { summary.emails++; return }
  summary.failed++
  // Точно не ушло: снимаем отметку, следующий прогон попробует снова. Неясно:
  // отметка остаётся, второе такое же письмо хуже пропущенного.
  if (outcome === 'rejected') await releaseWindowSlot(supabase, mailKey)
}
