import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requirePlannerSession } from '@/lib/plannerAuth'
import { resolveKzDateTime } from '@/lib/aiAgent/bookingDrafts'
import { loadAgentSalonInfo } from '@/lib/aiAgent/salonContext'
import { servicePriceMap } from '@/lib/salonCrm/price'
import { salonSelfServeAvailableFor } from '@/lib/salonSelfServe/gate'
import { loadJourneyFacts, plannerHint, type PlannerHint } from '@/lib/salonSelfServe/journey'
import { manualBookingPhone, validateManualBooking, type ManualBookingError } from '@/lib/planner/bookingForm'
import { DEFAULT_BOOKING_MINUTES, masterBusyMessage, masterBusyPayload, minutesForService } from '@/lib/planner/bookingConflict'
import { loadMasterConflict } from '@/lib/planner/bookingConflictDb'
import { listsTag, loadPlannerBookings, loadPlannerDrafts } from '@/lib/planner/plannerLists'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// Фоновый опрос открытого экрана (29.12.2026): только записи и заявки, 2-3 запроса к базе. Салон, цены, профиль
// и подсказку экран получает полным ответом. seen: отпечаток списков, которые уже на экране.
async function liveAgenda(siteId: string, seen: string | null) {
  const meta = { at: new Date().toISOString(), salonId: siteId }
  const [bookings, drafts] = await Promise.all([loadPlannerBookings(supabase, siteId), loadPlannerDrafts(supabase, siteId)])
  if (!bookings && !drafts) return NextResponse.json({ error: 'Не удалось загрузить расписание' }, { status: 502 })
  // Половина не прочиталась (null): экран оставит прежнюю. Отпечатка нет, следующий ответ придёт целиком.
  if (!bookings || !drafts) return NextResponse.json({ bookings, drafts, ...meta })
  const tag = listsTag(bookings, drafts)
  return NextResponse.json(tag === seen ? { unchanged: true, ...meta } : { bookings, drafts, tag, ...meta })
}

// GET: расписание, справочники салона, цены и подсказка. С ?view=live только записи и заявки.
// Без параметра поля из ответа не убирать: их ждёт код уже открытых вкладок.
// at и salonId в обоих ответах нужны звуку новой заявки (src/lib/planner/newArrivals.ts); время берём до чтения базы.
export async function GET(req: NextRequest) {
  const session = await requirePlannerSession(req)
  if ('error' in session) return NextResponse.json({ error: session.error }, { status: session.status })

  const params = req.nextUrl.searchParams
  if (params.get('view') === 'live') return liveAgenda(session.siteId, params.get('seen'))

  const at = new Date().toISOString()
  const bookings = await loadPlannerBookings(supabase, session.siteId)
  if (!bookings) return NextResponse.json({ error: 'Не удалось загрузить расписание' }, { status: 502 })

  // The salon's own configured master roster -- so the agenda's grid can
  // show a column for every real member of staff, not just whoever
  // happens to already have a booking that day (the whole point of a
  // resource-style grid is seeing who's free, per founder's own framing).
  // Best-effort: loadAgentSalonInfo never throws, an empty list just
  // collapses the grid to whatever master_names the bookings carry.
  const salonInfo = await loadAgentSalonInfo(supabase, session.siteId)

  // Evening reconciliation (12.2026) exists only for a salon linked to a CRM
  // organization: its price list prefills each visit's sum. Best-effort -- a
  // failed read just hides the block, it never breaks the agenda.
  const { data: site } = await supabase.from('salon_sites').select('salon, crm_org_id, status').eq('id', session.siteId).maybeSingle()
  const crmLinked = Boolean(site?.crm_org_id)

  // Подсказка следующего шага «Пути салона» (17.12.2026): только владельцу, которому путь открыт.
  // Best-effort: сбой подсчёта прячет строку, расписание не ломает.
  // Тем же людям открыт звук новой заявки, пока основатель сам его не посмотрел.
  let nextStep: PlannerHint | null = null
  let soundAvailable = false
  try {
    soundAvailable = await salonSelfServeAvailableFor(supabase, session.ownerProfileId)
    if (soundAvailable) {
      const facts = await loadJourneyFacts(
        supabase,
        { id: session.siteId, crm_org_id: (site?.crm_org_id as string | null) ?? null, status: (site?.status as string | undefined) ?? 'draft' },
        session.ownerProfileId,
      )
      nextStep = plannerHint(facts)
    }
  } catch (e) {
    console.error('planner bookings nextStep failed:', e instanceof Error ? e.message : e)
  }

  return NextResponse.json({
    bookings,
    // Услуги салона для выпадающего списка формы записи (замечание основателя 28.12).
    services: salonInfo?.services || [],
    masters: salonInfo?.masters || [],
    masterCategories: salonInfo?.masterCategories || [],
    // «Минут» услуг: форма заранее показывает, когда мастер занят (находка основателя 28.12).
    serviceMinutes: salonInfo?.serviceMinutes || {},
    crmLinked,
    servicePrices: crmLinked ? servicePriceMap((site?.salon as { services?: unknown } | null)?.services) : {},
    nextStep,
    soundAvailable,
    at,
    salonId: session.siteId,
  })
}

const MANUAL_BOOKING_ERRORS: Record<ManualBookingError, string> = {
  unknown_service: 'Выберите услугу из списка салона',
  unknown_master: 'Выберите мастера из списка салона',
  master_not_for_service: 'Этот мастер не делает выбранную услугу',
  master_required: 'Выберите мастера',
  service_without_masters: 'Эту услугу пока не делает ни один мастер. Отметьте мастеров в настройках салона.',
}

// POST: manual booking entry (source: 'manual') -- the form the founder
// asked to have from v1, not deferred. No conversation_id (there is no
// chat behind a manual entry), so "написать клиенту" stays disabled for
// it client-side. Deliberately no past-time rejection: see
// resolveKzDateTime's own comment -- an owner logging a walk-in or a
// same-day visit after the fact is legitimate, unlike an AI-proposed slot
// for someone who isn't there.
export async function POST(req: NextRequest) {
  const session = await requirePlannerSession(req)
  if ('error' in session) return NextResponse.json({ error: session.error }, { status: session.status })

  const body = await req.json().catch(() => null)
  const serviceName = typeof body?.serviceName === 'string' ? body.serviceName.trim().slice(0, 200) : ''
  const masterName = typeof body?.masterName === 'string' && body.masterName.trim() ? body.masterName.trim().slice(0, 100) : null
  const clientName = typeof body?.clientName === 'string' && body.clientName.trim() ? body.clientName.trim().slice(0, 200) : null
  const rawPhone = typeof body?.clientPhone === 'string' ? body.clientPhone.slice(0, 40) : ''
  const date = typeof body?.date === 'string' ? body.date.trim() : ''
  const time = typeof body?.time === 'string' ? body.time.trim() : ''
  const durationMinutes = Number.isInteger(body?.durationMinutes) && body.durationMinutes > 0 ? body.durationMinutes : null

  if (!serviceName) return NextResponse.json({ error: 'Укажите услугу' }, { status: 400 })
  // Телефон 8XXXXXXXXXX сохраняется как +7XXXXXXXXXX (замечание основателя 28.12).
  const phone = manualBookingPhone(rawPhone)
  if ('error' in phone) return NextResponse.json({ error: 'Телефон: 10 цифр после +7' }, { status: 400 })
  const clientPhone = phone.phone
  // Услуга и мастер только из списка салона, мастер только тот, кто делает услугу. Раньше оба поля
  // были свободным текстом, и в расписание попадали мастера, которых в салоне нет.
  const salonInfo = await loadAgentSalonInfo(supabase, session.siteId)
  if (salonInfo) {
    const bad = validateManualBooking(salonInfo, serviceName, masterName)
    // code: форма показывает по нему свою строку на языке планировщика (ru/kk).
    if (bad) return NextResponse.json({ error: MANUAL_BOOKING_ERRORS[bad], code: bad }, { status: 400 })
  }
  const startsAt = resolveKzDateTime(date, time)
  if (!startsAt) return NextResponse.json({ error: 'Некорректные дата или время' }, { status: 400 })

  // Мастер уже занят в это время (находка основателя 28.12: две записи к Ларисе на одно время).
  // Длительность записи: присланная, иначе «Минут» услуги; она же сохраняется в записи.
  const serviceMinutes = salonInfo?.serviceMinutes || {}
  const storedMinutes = durationMinutes ?? minutesForService(serviceName, serviceMinutes)
  const conflict = await loadMasterConflict(
    supabase, session.siteId,
    { masterName, startsAt, minutes: storedMinutes ?? DEFAULT_BOOKING_MINUTES },
    serviceMinutes,
  )
  if (conflict) return NextResponse.json(masterBusyPayload(conflict, masterBusyMessage(conflict, 'ru')), { status: 409 })

  const { data: booking, error } = await supabase.from('salon_bookings').insert({
    site_id: session.siteId,
    master_name: masterName,
    service_name: serviceName,
    client_name: clientName,
    client_phone: clientPhone,
    starts_at: startsAt,
    duration_minutes: storedMinutes,
    source: 'manual',
  }).select('id').single()
  if (error || !booking) {
    console.error('planner bookings POST failed:', error?.message)
    return NextResponse.json({ error: 'Не удалось создать запись' }, { status: 502 })
  }
  return NextResponse.json({ ok: true, id: booking.id })
}
