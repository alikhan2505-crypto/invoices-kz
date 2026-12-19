import { NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { sendFounderTelegram } from '@/lib/founderTelegram'
import { isCronAuthorized } from '@/lib/cronAuth'
import { almatyDay, formatAlmatyDay, ALMATY_OFFSET_MS } from '@/lib/visits/almatyDay'
import { isMissingTableError } from '@/lib/visits/server'
import { aggregateToolFunnel, type ToolEventDbRow } from '@/lib/toolEvents/funnel'
import { buildDailyFunnelText, type DailyPayment } from '@/lib/funnelDaily/report'
import { loadWhatsAppConnection } from '@/lib/aiAgent/whatsappWebhookHandler'
import { checkWhatsAppLoginHealth } from '@/lib/whatsappLogin/health'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Утренняя сводка основателю «воронка за вчера»: 04:00 UTC = 09:00 в Алматы
// (vercel.json). Регистрации, инструменты, страница входа, публикации Instagram
// за прошедшие сутки по Алматы. Один отчёт в сутки: день «захватывается»
// строкой daily_reports (kind 'funnel'), как у cron/car-report; при сбое
// отправки захват снимается, чтобы повтор дошёл.
//
// ?dry=1 (с тем же CRON_SECRET) — вернуть текст, ничего не отправляя.
// ?day=YYYY-MM-DD — собрать сводку за указанный день (только с dry=1).
export const maxDuration = 60

const PAGE = 1000

async function count(table: string, from: string, to: string, filter?: (q: any) => any): Promise<number | null> {
  try {
    let q: any = supabase.from(table).select('*', { count: 'exact', head: true }).gte('created_at', from).lt('created_at', to)
    if (filter) q = filter(q)
    const { count: c, error } = await q
    return error || typeof c !== 'number' ? null : c
  } catch { return null }
}

// Оплаты подписок и пакетов за сутки: Kaspi (payment_requests, оплачено и активировано) и карта
// (card_payments, не тестовые). Админов и тестовые ящики основателя (alikhan2505+...) не считаем.
// null: чтение не удалось, в сводке будет «н/д», а не «не было».
async function loadPayments(from: string, to: string): Promise<DailyPayment[] | null> {
  try {
    const [kaspi, card] = await Promise.all([
      supabase.from('payment_requests').select('user_id, email, plan, amount')
        .in('status', ['paid', 'activated']).gte('activated_at', from).lt('activated_at', to),
      supabase.from('card_payments').select('user_id, plan, amount')
        .eq('status', 'paid').eq('testing', false).gte('paid_at', from).lt('paid_at', to),
    ])
    if (kaspi.error || card.error) return null
    const raw = [
      ...(kaspi.data ?? []).map(r => ({ ...r, via: 'kaspi' as const })),
      ...(card.data ?? []).map(r => ({ ...r, email: null as string | null, via: 'card' as const })),
    ]
    if (raw.length === 0) return []
    const ids = [...new Set(raw.map(r => r.user_id).filter(Boolean))]
    const { data: profs, error } = await supabase.from('profiles').select('id, company_name, email, is_admin').in('id', ids)
    if (error) return null
    const byId = new Map((profs ?? []).map(p => [p.id as string, p]))
    const out: DailyPayment[] = []
    for (const r of raw) {
      const p = byId.get(r.user_id as string)
      const email = String(p?.email ?? r.email ?? '')
      if (p?.is_admin || /^alikhan2505/i.test(email)) continue
      out.push({ who: String(p?.company_name ?? '').trim() || email || 'без названия', plan: String(r.plan), amount: Number(r.amount) || 0, via: r.via })
    }
    return out
  } catch { return null }
}

async function run(request: Request) {

  const url = new URL(request.url)
  const dry = url.searchParams.get('dry') === '1'
  const dayParam = url.searchParams.get('day')
  const now = new Date()
  let target = almatyDay(now, -1)
  if (dry && dayParam && /^\d{4}-\d{2}-\d{2}$/.test(dayParam)) {
    const noon = new Date(Date.parse(`${dayParam}T12:00:00Z`) - ALMATY_OFFSET_MS)
    target = almatyDay(noon)
  }
  const prev = almatyDay(new Date(Date.parse(target.startIso) - 1))

  const rows: ToolEventDbRow[] = []
  let eventsOk = true
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase
      .from('tool_events')
      .select('created_at, event, tool, visitor, user_id, internal, medium, utm_source, utm_medium, utm_campaign')
      .gte('created_at', target.startIso).lt('created_at', target.endIso)
      .order('id', { ascending: false })
      .range(from, from + PAGE - 1)
    if (error) { eventsOk = false; console.error('cron/funnel-daily: tool_events read failed:', error.message); break }
    rows.push(...((data as ToolEventDbRow[]) || []))
    if (!data || data.length < PAGE || rows.length >= 50_000) break
  }
  if (!eventsOk) return NextResponse.json({ ok: false, error: 'events read failed' }, { status: 502 })

  const funnel = aggregateToolFunnel(rows, { days: 1, includeInternal: false, now: Date.parse(target.endIso) - 1 })

  let igPosts: { kind: string; at: string }[] | null = null
  try {
    const { data, error } = await supabase.from('instagram_drafts').select('media_kind, published_at')
      .eq('status', 'published').gte('published_at', target.startIso).lt('published_at', target.endIso).order('published_at')
    if (!error) {
      igPosts = (data ?? []).map(p => {
        const local = new Date(Date.parse(p.published_at as string) + ALMATY_OFFSET_MS)
        const hhmm = `${String(local.getUTCHours()).padStart(2, '0')}:${String(local.getUTCMinutes()).padStart(2, '0')}`
        return { kind: p.media_kind === 'reel' ? 'Reel' : p.media_kind === 'image' ? 'картинка' : String(p.media_kind ?? 'пост'), at: hhmm }
      })
    }
  } catch { /* н/д */ }

  const notAdmin = (q: any) => q.not('is_admin', 'is', true)
  const [signups, signupsPrev, invoices, binWatch] = await Promise.all([
    count('profiles', target.startIso, target.endIso, notAdmin),
    count('profiles', prev.startIso, prev.endIso, notAdmin),
    count('invoices', target.startIso, target.endIso),
    count('bin_watch', target.startIso, target.endIso),
  ])

  const igDmChats = await count('ai_agent_conversations', target.startIso, target.endIso, q => q.eq('channel', 'instagram'))

  const payments = await loadPayments(target.startIso, target.endIso)

  let text = buildDailyFunnelText({ label: formatAlmatyDay(target.day), funnel, signups, signupsPrev, invoices, binWatch, igPosts, igDmChats, payments })
  // Вход через WhatsApp держится на связи номера с API: обрыв (например, приложение не открывали 13 дней) заметен только здесь.
  const waHealth = await checkWhatsAppLoginHealth({ loadConnection: loadWhatsAppConnection }).catch(() => null)
  if (waHealth?.state === 'down') text += `

⚠ Вход через WhatsApp не работает: ${waHealth.reason}. Откройте WhatsApp Business на телефоне с номером входа.`
  if (dry) return NextResponse.json({ dry: true, day: target.day, text })

  const KIND = 'funnel'
  let claimed = false
  const { error: claimError } = await supabase.from('daily_reports').insert({ day: target.day, kind: KIND })
  if (claimError) {
    if (claimError.code === '23505') return NextResponse.json({ ok: true, already: true, day: target.day })
    if (!isMissingTableError(claimError)) console.error('cron/funnel-daily: claim failed:', claimError.message)
  } else {
    claimed = true
  }

  const sent = await sendFounderTelegram(text)
  if (!sent.ok) {
    console.error('cron/funnel-daily: send failed:', sent.reason)
    if (claimed) await supabase.from('daily_reports').delete().eq('day', target.day).eq('kind', KIND)
    return NextResponse.json({ ok: false, error: 'send failed' }, { status: 502 })
  }
  if (claimed) await supabase.from('daily_reports').update({ sent_at: new Date().toISOString() }).eq('day', target.day).eq('kind', KIND)
  return NextResponse.json({ ok: true, day: target.day })
}

export async function GET(request: Request) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  }
  try {
    return await run(request)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('cron/funnel-daily: failed:', msg)
    return NextResponse.json({ ok: false, error: msg }, { status: 500 })
  }
}
