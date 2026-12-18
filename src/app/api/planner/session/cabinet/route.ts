import { NextRequest, NextResponse } from 'next/server'
import { serviceDb, userIdFromRequest } from '@/lib/salonSelfServe/server'
import { findOwnSalonBySlug } from '@/lib/salonSelfServe/service'
import { setPlannerCookie } from '@/lib/plannerAuth'

// Вход в свой планировщик из кабинета invoices.kz (17.12.2026), без Telegram-QR. Салон ищется
// строго по owner_profile_id = вошедший: чужой адрес отвечает 404, как несуществующий.
// Отдельного шлюза доступа нет: право даёт владение салоном (так входит и владелец салона админа).
export async function POST(req: NextRequest) {
  const userId = await userIdFromRequest(req)
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })
  const body = await req.json().catch(() => null)
  const slug = typeof body?.slug === 'string' ? body.slug.trim().toLowerCase() : ''
  if (!slug) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  try {
    const site = await findOwnSalonBySlug(serviceDb(), userId, slug)
    if (!site) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const res = NextResponse.json({ slug: site.slug })
    setPlannerCookie(res, { ownerProfileId: userId, siteId: site.id })
    return res
  } catch (e) {
    console.error('planner session/cabinet failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}
