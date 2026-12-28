import { NextRequest, NextResponse } from 'next/server'
import { serviceDb, userIdFromRequest } from '@/lib/salonSelfServe/server'
import { salonSelfServeAvailableFor } from '@/lib/salonSelfServe/gate'
import { parseWizardInput } from '@/lib/salonSelfServe/wizard'
import { isValidSalonSlug, slugFromName } from '@/lib/salonSelfServe/slug'
import { createSalon, findOwnSalon, updateSalon } from '@/lib/salonSelfServe/service'
import { claimWindowSlot, hourBucket, windowKey } from '@/lib/windowLimits'
import { setPlannerCookie } from '@/lib/plannerAuth'
import { storedSalonPhone } from '@/lib/planner/bookingForm'
import type { SalonData } from '@/lib/salonSites/types'

// Самостоятельный салон (часть 1 пути салона, 17.12.2026): владелец сам заводит планировщик.
// GET — доступен ли путь и свой салон; POST — создание из мастера; PATCH — правка услуг и мастеров.
const CREATE_PER_HOUR = 3

const fail = (error: string, status: number) => NextResponse.json({ error }, { status })

// «87763555177», «+7 776 355 51 77» и «+77763555177» хранятся одинаково: «+77763555177».
const withStoredPhone = (salon: SalonData): SalonData => ({ ...salon, phone: storedSalonPhone(salon.phone ?? '') })

export async function GET(req: NextRequest) {
  const userId = await userIdFromRequest(req)
  if (!userId) return fail('unauthorized', 401)
  const db = serviceDb()
  try {
    const [available, site] = await Promise.all([salonSelfServeAvailableFor(db, userId), findOwnSalon(db, userId)])
    return NextResponse.json({ available, site })
  } catch (e) {
    console.error('api/salon GET failed:', e instanceof Error ? e.message : e)
    return fail('internal', 500)
  }
}

export async function POST(req: NextRequest) {
  const userId = await userIdFromRequest(req)
  if (!userId) return fail('unauthorized', 401)
  const db = serviceDb()
  if (!(await salonSelfServeAvailableFor(db, userId))) return fail('not_available', 403)

  const body = await req.json().catch(() => null)
  const parsed = parseWizardInput(body)
  if (!parsed.ok) return fail(parsed.error, 400)

  // Адрес, набранный человеком, проверяем как есть; иначе собираем из названия.
  const typed = typeof body?.slug === 'string' ? body.slug.trim().toLowerCase() : ''
  if (typed && !isValidSalonSlug(typed)) return fail('bad_slug', 400)
  const slug = typed || slugFromName(parsed.salon.name)

  // Слот тратится только на корректную анкету. Сбой счётчика не мешает создать один салон.
  const claim = await claimWindowSlot(db, windowKey('salon-create', userId, hourBucket()), CREATE_PER_HOUR)
  if (!claim.ok && claim.reason === 'limit') return fail('too_many', 429)

  try {
    const r = await createSalon(db, userId, { slug, slugFromUser: !!typed, salon: withStoredPhone(parsed.salon) })
    if (!r.ok) return fail(r.error, 409)
    const res = NextResponse.json({ slug: r.site.slug })
    setPlannerCookie(res, { ownerProfileId: userId, siteId: r.site.id })
    return res
  } catch (e) {
    console.error('api/salon POST failed:', e instanceof Error ? e.message : e)
    return fail('internal', 500)
  }
}

export async function PATCH(req: NextRequest) {
  const userId = await userIdFromRequest(req)
  if (!userId) return fail('unauthorized', 401)
  const db = serviceDb()
  if (!(await salonSelfServeAvailableFor(db, userId))) return fail('not_available', 403)

  const parsed = parseWizardInput(await req.json().catch(() => null))
  if (!parsed.ok) return fail(parsed.error, 400)
  try {
    // Адрес планировщика после создания не меняется: на нём держатся ссылки для планшета.
    if (!(await updateSalon(db, userId, withStoredPhone(parsed.salon)))) return fail('not_found', 404)
    return NextResponse.json({ ok: true })
  } catch (e) {
    console.error('api/salon PATCH failed:', e instanceof Error ? e.message : e)
    return fail('internal', 500)
  }
}
