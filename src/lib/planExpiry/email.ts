// Письмо «тариф заканчивается»: вёрстка (как у остальных системных писем) и отправка.

import type { Resend } from 'resend'
import { escapeHtml } from '@/lib/htmlEscape'
import type { PlanExpiryLang, PlanExpiryTexts } from './texts'

const SITE = 'https://invoices.kz'
const ACCENT = '#5B4CE0'

function mailUrl(path: string): string {
  const u = new URL(path, SITE)
  u.searchParams.set('utm_source', 'plan_expiry')
  u.searchParams.set('utm_medium', 'email')
  return escapeHtml(u.toString())
}

export function planExpiryHtml(t: PlanExpiryTexts, lang: PlanExpiryLang): string {
  const body = t.paragraphs.map(p => `<p style="margin:0 0 14px;">${escapeHtml(p)}</p>`).join('\n    ')
  return `<!DOCTYPE html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;">
<div style="max-width:560px;margin:24px auto;background:#fff;border:1px solid #e0e0e0;">
  <div style="background:#1C2056;padding:20px 24px;">
    <span style="color:#fff;font-size:18px;font-weight:bold;">INVOICES<span style="color:#A99EF0;">.KZ</span></span>
  </div>
  <div style="padding:24px;font-size:15px;color:#333;line-height:1.6;">
    ${body}
    <p style="margin:20px 0 0;"><a href="${mailUrl('/upgrade')}" style="display:inline-block;background:${ACCENT};color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:15px;">${escapeHtml(t.button)}</a></p>
  </div>
  <div style="padding:16px 24px;border-top:1px solid #eee;font-size:12px;color:#6b6b6b;line-height:1.5;">
    ${escapeHtml(t.footer)}
    <a href="${mailUrl('/profile/notifications')}" style="color:#6b6b6b;">${escapeHtml(t.footerLink)}</a>
  </div>
</div></body></html>`
}

/**
 * sent: Resend принял письмо.
 * rejected: письмо точно не ушло (отказ с понятным кодом), завтра можно пробовать снова.
 * unknown: ответа нет или сбой на стороне Resend. Письмо могло уйти, поэтому
 *   повторять завтра нельзя: ключ идемпотентности Resend живёт только сутки.
 */
export type SendOutcome = 'sent' | 'rejected' | 'unknown'

export interface PlanExpiryMail {
  to: string
  subject: string
  html: string
  idempotencyKey: string
}

const ATTEMPTS = 3
const ATTEMPT_TIMEOUT_MS = 15_000

export async function sendPlanExpiryMail(
  resend: Resend,
  mail: PlanExpiryMail,
  opts: { sleep?: (ms: number) => Promise<void>; timeoutMs?: number } = {},
): Promise<SendOutcome> {
  const sleep = opts.sleep ?? (ms => new Promise<void>(r => setTimeout(r, ms)))
  // Хоть одна попытка закончилась неясно: письмо могло уйти, дальше «точно нет» сказать нельзя.
  let maybeSent = false
  for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
    // null: ответа не получили (обрыв сети, таймаут).
    let status: number | null = null
    let message = 'timeout'
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const res = await Promise.race([
        resend.emails.send(
          { from: 'invoices.kz <mail@invoices.kz>', to: mail.to, subject: mail.subject, html: mail.html },
          { idempotencyKey: mail.idempotencyKey },
        ),
        new Promise<null>(r => { timer = setTimeout(() => r(null), opts.timeoutMs ?? ATTEMPT_TIMEOUT_MS) }),
      ])
      // Resend SDK не бросает на ошибке API, а возвращает { error }.
      if (res && !res.error) return 'sent'
      if (res?.error) { status = res.error.statusCode ?? null; message = res.error.message }
    } catch (e) {
      message = e instanceof Error ? e.message : String(e)
    } finally {
      clearTimeout(timer)
    }
    console.error('plan-expiry: send attempt', attempt, 'failed, status', status, ':', message)
    // 409: письмо с этим ключом уже принято или принимается сейчас.
    if (status === 409) return 'unknown'
    if (status === null || status >= 500) maybeSent = true
    else if (status !== 429) return maybeSent ? 'unknown' : 'rejected'
    if (attempt < ATTEMPTS) await sleep(attempt * 1000)
  }
  return maybeSent ? 'unknown' : 'rejected'
}
