import { NextRequest, NextResponse } from 'next/server'
import { getFreedomPayConfig } from '@/lib/freedomPay/client'
import { xmlEscape } from '@/lib/freedomPay/sign'
import { handleFreedomPayResult } from '@/lib/cardPayments/settle'

// Колбэк Freedom Pay (pg_result_url). Публичный: защищён подписью pg_sig, а не сессией.
// Ответ: HTTP 200 и XML с pg_status. Любой не-2xx Freedom Pay считает недоставкой и
// повторяет (через 15, 30 и 30 минут), поэтому не-2xx отдаём только при нашем временном
// сбое. Неверная подпись получает 400 без подробностей.
export const maxDuration = 30

function xml(status: 'ok' | 'rejected' | 'error', description?: string): NextResponse {
  const body = `<?xml version="1.0" encoding="utf-8"?><response><pg_status>${status}</pg_status>${description ? `<pg_description>${xmlEscape(description)}</pg_description>` : ''}</response>`
  return new NextResponse(body, { status: 200, headers: { 'Content-Type': 'application/xml; charset=utf-8' } })
}

async function readParams(req: NextRequest): Promise<Record<string, string>> {
  const out: Record<string, string> = {}
  if (req.method === 'GET') {
    req.nextUrl.searchParams.forEach((v, k) => { out[k] = v })
    return out
  }
  const raw = await req.text()
  const type = req.headers.get('content-type') || ''
  if (type.includes('application/json')) {
    const obj = JSON.parse(raw) as Record<string, unknown>
    for (const [k, v] of Object.entries(obj)) if (v !== null && typeof v !== 'object') out[k] = String(v)
    return out
  }
  new URLSearchParams(raw).forEach((v, k) => { out[k] = v })
  return out
}

async function handle(req: NextRequest) {
  const cfg = getFreedomPayConfig()
  if (!cfg) return new NextResponse('not configured', { status: 503 })
  let params: Record<string, string>
  try {
    params = await readParams(req)
  } catch {
    return new NextResponse('bad request', { status: 400 })
  }
  try {
    const outcome = await handleFreedomPayResult(params, cfg)
    if (outcome.kind === 'bad_signature') return new NextResponse('bad signature', { status: 400 })
    if (outcome.kind === 'retry') return new NextResponse('try again', { status: 503 })
    if (outcome.kind === 'rejected') return xml('rejected', outcome.reason)
    return xml('ok')
  } catch (e) {
    console.error('cardPayments/result: unexpected error:', e instanceof Error ? e.message : e)
    return new NextResponse('try again', { status: 503 })
  }
}

export const POST = handle
export const GET = handle
