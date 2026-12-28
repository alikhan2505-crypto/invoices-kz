import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requirePlannerSession } from '@/lib/plannerAuth'
import { resolveKzDateTime } from '@/lib/aiAgent/bookingDrafts'
import { formatAmount } from '@/lib/salonCrm/saleDraft'
import { loadAgentSalonInfo } from '@/lib/aiAgent/salonContext'
import { bookingMinutes, masterBusyMessage, masterBusyPayload } from '@/lib/planner/bookingConflict'
import { loadMasterConflict } from '@/lib/planner/bookingConflictDb'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// PATCH { date, time } to reschedule -- updates starts_at on this SAME
// row/id, never cancel+recreate, so the linked conversation/message
// history stays attached (smooth-wishing-pumpkin.md's own stated
// reasoning). PATCH { status: 'cancelled' } to cancel. One action per
// call, matching the two the plan actually asks for.
//
// PATCH { status: 'completed', amount } (evening reconciliation, 12.2026): the
// owner confirms the client showed up and the visit's sum, which is what the
// CRM link later turns into a draft sale. Only a past, still-confirmed
// booking can be completed, and a completed one is final here: cancelling or
// moving it would leave a CRM document behind a visit that "didn't happen".
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const session = await requirePlannerSession(req)
  if ('error' in session) return NextResponse.json({ error: session.error }, { status: session.status })
  const { id } = await params

  const { data: booking } = await supabase.from('salon_bookings').select('id, site_id, status, starts_at, master_name, service_name, duration_minutes').eq('id', id).maybeSingle()
  if (!booking || booking.site_id !== session.siteId) return NextResponse.json({ error: 'Запись не найдена' }, { status: 404 })
  if (booking.status === 'completed') return NextResponse.json({ error: 'Визит уже подтверждён, его нельзя отменить или перенести' }, { status: 409 })

  const body = await req.json().catch(() => null)
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() }

  if (body?.status === 'cancelled') {
    update.status = 'cancelled'
  } else if (body?.status === 'completed') {
    if (booking.status !== 'confirmed') return NextResponse.json({ error: 'Подтвердить можно только действующую запись' }, { status: 409 })
    if (new Date(booking.starts_at).getTime() > Date.now()) return NextResponse.json({ error: 'Запись ещё впереди' }, { status: 409 })
    const amount = formatAmount(body?.amount)
    if (amount === null) return NextResponse.json({ error: 'Укажите сумму визита' }, { status: 400 })
    update.status = 'completed'
    update.amount = amount
    update.visit_confirmed_at = new Date().toISOString()
  } else if (typeof body?.date === 'string' && typeof body?.time === 'string') {
    const startsAt = resolveKzDateTime(body.date, body.time)
    if (!startsAt) return NextResponse.json({ error: 'Некорректные дата или время' }, { status: 400 })
    // Перенос на время, когда мастер уже занят другой записью (находка основателя 28.12). Сама
    // переносимая запись в проверке не участвует; отменённую можно двигать без проверки.
    if (booking.master_name && booking.status !== 'cancelled') {
      const salonInfo = await loadAgentSalonInfo(supabase, session.siteId)
      const serviceMinutes = salonInfo?.serviceMinutes || {}
      const conflict = await loadMasterConflict(
        supabase, session.siteId,
        { masterName: booking.master_name, startsAt, minutes: bookingMinutes(booking, serviceMinutes), excludeId: booking.id },
        serviceMinutes,
      )
      if (conflict) return NextResponse.json(masterBusyPayload(conflict, masterBusyMessage(conflict, 'ru')), { status: 409 })
    }
    update.starts_at = startsAt
  } else {
    return NextResponse.json({ error: 'Нечего обновлять' }, { status: 400 })
  }

  // Запись меняется, только если она всё ещё в том состоянии, что проверено выше: иначе параллельная
  // вечерняя сверка и отмена/перенос могли бы перезаписать уже подтверждённый визит.
  const base = supabase.from('salon_bookings').update(update).eq('id', id).eq('site_id', session.siteId)
  const guarded = update.status === 'completed' ? base.eq('status', 'confirmed') : base.neq('status', 'completed')
  const { data: changed, error } = await guarded.select('id')
  if (error) {
    console.error('planner bookings PATCH failed:', error.message)
    return NextResponse.json({ error: 'Не удалось обновить запись' }, { status: 502 })
  }
  if (!changed || changed.length === 0) {
    return NextResponse.json({ error: 'Запись уже изменилась, обновите страницу' }, { status: 409 })
  }
  return NextResponse.json({ ok: true })
}
