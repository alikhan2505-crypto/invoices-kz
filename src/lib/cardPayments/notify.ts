import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { escapeHtml } from '@/lib/htmlEscape'
import { sendFounderTelegram } from '@/lib/founderTelegram'
import { siteBaseUrl } from '@/lib/freedomPay/client'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

/** Письма клиенту про карту. Не бросает: оплата и продление от письма не зависят. */
export async function emailCardUser(userId: string, subject: string, bodyHtml: string): Promise<boolean> {
  try {
    if (!process.env.RESEND_API_KEY) return false
    const { data, error } = await supabase.auth.admin.getUserById(userId)
    const email = data?.user?.email
    // Вход через WhatsApp заводит почту вида …@wa.invalid: письмо туда не дойдёт.
    if (error || !email || /\.invalid$/i.test(email)) return false
    const resend = new Resend(process.env.RESEND_API_KEY)
    await resend.emails.send({
      from: 'invoices.kz <mail@invoices.kz>',
      to: email,
      subject,
      html: `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background:#f5f5f5;font-family:Arial,sans-serif;">
<div style="max-width:560px;margin:30px auto;background:#fff;border:1px solid #e0e0e0;">
<div style="background:#1C2056;padding:20px 32px;"><div style="color:#fff;font-size:18px;font-weight:bold;">${escapeHtml(subject)}</div></div>
<div style="padding:24px 32px;font-size:14px;color:#333;line-height:1.5;">${bodyHtml}
<p style="margin:20px 0 0;"><a href="${siteBaseUrl()}/upgrade" style="color:#1C2056;font-weight:bold;">Открыть тарифы</a></p>
</div></div></body></html>`,
    })
    return true
  } catch (e) {
    console.error('cardPayments: email failed for', userId, ':', e instanceof Error ? e.message : e)
    return false
  }
}

export async function alertFounder(text: string): Promise<void> {
  const r = await sendFounderTelegram(`💳 Карты: ${text}`)
  if (!r.ok) console.error('cardPayments: founder alert failed:', r.reason, '| text:', text)
}

export function planLabel(plan: string): string {
  return plan === 'pro' ? 'Про' : plan === 'basic' ? 'Базовый' : plan
}
