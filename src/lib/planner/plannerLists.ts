// Два списка экрана планировщика из базы: расписание и заявки ИИ-агента. Их отдают и полные маршруты, и лёгкий
// ответ фонового опроса, поэтому запросы здесь одни на всех. siteId только из подписанной куки.
import { createHash } from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Booking, Draft } from './agenda'

// Founder's ask 19.09.2026: a left-side date picker for browsing history
// as well as upcoming bookings, not just the next two weeks -- widened
// from the original forward-only 14-day window to cover a real past
// window too. Still bounded (not "everything ever") so a long-lived salon
// doesn't eventually turn this into an unbounded table scan.
const PAST_WINDOW_DAYS = 90
const FUTURE_WINDOW_DAYS = 60

// Agenda from PAST_WINDOW_DAYS before today through FUTURE_WINDOW_DAYS
// after (Almaty time, fixed +05:00 -- same convention as the rest of this
// feature). Every status included, cancelled rows too -- the client greys
// them out rather than silently hiding history the owner might want to see.
// null: база не ответила.
export async function loadPlannerBookings(db: SupabaseClient, siteId: string): Promise<Booking[] | null> {
  const almatyNow = new Date(Date.now() + 5 * 60 * 60 * 1000)
  almatyNow.setUTCHours(0, 0, 0, 0)
  const todayStart = new Date(almatyNow.getTime() - 5 * 60 * 60 * 1000)
  const from = new Date(todayStart.getTime() - PAST_WINDOW_DAYS * 24 * 60 * 60 * 1000)
  const to = new Date(todayStart.getTime() + FUTURE_WINDOW_DAYS * 24 * 60 * 60 * 1000)

  const { data, error } = await db
    .from('salon_bookings')
    .select('id, master_name, service_name, client_name, client_phone, starts_at, duration_minutes, status, conversation_id, source, amount, created_at')
    .eq('site_id', siteId)
    .gte('starts_at', from.toISOString())
    .lt('starts_at', to.toISOString())
    .order('starts_at', { ascending: true })
  if (error) {
    console.error('planner bookings GET failed:', error.message)
    return null
  }
  return data || []
}

// Заявки, которые ждут решения или не ушли клиенту. null: база не ответила.
export async function loadPlannerDrafts(db: SupabaseClient, siteId: string): Promise<Draft[] | null> {
  const { data: drafts, error } = await db
    .from('ai_agent_booking_drafts')
    .select('id, service_name, master_name, starts_at, duration_minutes, customer_name, customer_phone, notes, status, error_message, conversation_id, created_at')
    .eq('site_id', siteId)
    .in('status', ['pending_approval', 'error'])
    .order('created_at', { ascending: false })
  if (error) {
    console.error('planner booking-drafts GET failed:', error.message)
    return null
  }

  // Channel per draft (so the card can show "написали в WhatsApp" etc) --
  // a second small query rather than a join, same style as the invoice
  // drafts route.
  const convIds = Array.from(new Set((drafts || []).map(d => d.conversation_id)))
  const channelByConv: Record<string, string> = {}
  if (convIds.length > 0) {
    const { data: conversations } = await db.from('ai_agent_conversations').select('id, channel').in('id', convIds)
    for (const c of conversations || []) channelByConv[c.id] = c.channel
  }
  return (drafts || []).map(d => ({ ...d, channel: channelByConv[d.conversation_id] || null }))
}

// Отпечаток списков: опрос присылает его обратно и, если ничего не изменилось, получает короткий ответ.
export function listsTag(bookings: Booking[], drafts: Draft[]): string {
  return createHash('sha256').update(JSON.stringify([bookings, drafts])).digest('base64url').slice(0, 22)
}
