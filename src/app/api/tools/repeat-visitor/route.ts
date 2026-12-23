import { NextRequest, NextResponse } from 'next/server'
import { AFTER_DOC_REPEAT_ON } from '@/lib/tools-i18n/afterDocRepeatGate'
import { isRepeatDocVisitor } from '@/lib/toolEvents/repeatVisitor'
import { toolEventsDb } from '@/lib/toolEvents/serviceDb'

// Делал ли этот браузер документ в другой день (Г1, 23.12.2026). Публичный, ответ
// всегда {repeat: boolean} без подробностей: выключено, кривой id, частые запросы и
// ошибки базы дают «нет», и гость видит прежнюю карточку.

const RATE_WINDOW_MS = 60_000
const RATE_LIMIT = 30
const hits = new Map<string, number[]>()

function limited(ip: string, now = Date.now()): boolean {
  const recent = (hits.get(ip) || []).filter(t => now - t < RATE_WINDOW_MS)
  recent.push(now)
  hits.set(ip, recent)
  if (hits.size > 5000) hits.clear()
  return recent.length > RATE_LIMIT
}

const answer = (repeat: boolean) => NextResponse.json({ repeat }, { headers: { 'Cache-Control': 'no-store' } })

export async function GET(req: NextRequest) {
  if (!AFTER_DOC_REPEAT_ON) return answer(false)
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown'
  if (limited(ip)) return answer(false)
  const visitor = req.nextUrl.searchParams.get('visitor') ?? ''
  return answer(await isRepeatDocVisitor(toolEventsDb(), visitor))
}
