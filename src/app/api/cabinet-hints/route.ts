import { NextRequest, NextResponse } from 'next/server'
import { hintsDb, hintsUser, hintsUserId } from '@/lib/cabinetHints/server'
import { cabinetHintsOpenFor } from '@/lib/cabinetHints/config'
import { isHintKey, isPreviewKey, pickHint, previewHint, previewPage, type HintPage } from '@/lib/cabinetHints/rules'
import { isHintEvent, loadHintFacts, loadHintProfile, recordHintEvent } from '@/lib/cabinetHints/store'

// Подсказки в кабинете (спека docs/superpowers/specs/2026-12-21-cabinet-hints-design.md).
//   GET  ?page=history | ?page=invoice&invoice=<uuid> [&preview=<ключ>, только админу]
//        -> { hint: null } | { hint: { key, variant, invoiceId, clientName, bin, watchLimit, preview } }
//   POST { hint, event: 'view' | 'click' | 'dismiss', invoice? } -> 204
// Гейт проверяется до остальных запросов: пока он закрыт, не-админу стоит один запрос профиля.

const NO_STORE = { 'Cache-Control': 'no-store' }
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const isUuid = (v: unknown): v is string => typeof v === 'string' && UUID_RE.test(v)
const none = () => NextResponse.json({ hint: null }, { headers: NO_STORE })

export async function GET(req: NextRequest) {
  const user = await hintsUser(req)
  const userId = user?.id
  if (!user || !userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401, headers: NO_STORE })

  const sp = req.nextUrl.searchParams
  const pageRaw = sp.get('page')
  if (pageRaw !== 'history' && pageRaw !== 'invoice') {
    return NextResponse.json({ error: 'bad_page' }, { status: 400, headers: NO_STORE })
  }
  const page: HintPage = pageRaw
  const invoiceId = page === 'invoice' ? sp.get('invoice') : null
  if (page === 'invoice' && !isUuid(invoiceId)) {
    return NextResponse.json({ error: 'bad_invoice' }, { status: 400, headers: NO_STORE })
  }
  const preview = sp.get('preview')

  try {
    const db = hintsDb()
    const now = new Date()
    const profile = await loadHintProfile(db, userId)
    const isAdmin = profile?.is_admin === true
    if (!cabinetHintsOpenFor(isAdmin)) return none()
    if (preview && (!isAdmin || !isPreviewKey(preview) || previewPage(preview) !== page)) return none()

    const facts = await loadHintFacts(db, userId, profile, page, invoiceId, now, user.email)
    if (preview && isPreviewKey(preview)) {
      if (page === 'invoice' && !facts.invoice) return none()
      return NextResponse.json({ hint: { ...previewHint(preview, facts), preview: true } }, { headers: NO_STORE })
    }
    const hint = pickHint(page, facts, now)
    return NextResponse.json({ hint: hint ? { ...hint, preview: false } : null }, { headers: NO_STORE })
  } catch (e) {
    console.error('api/cabinet-hints GET failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500, headers: NO_STORE })
  }
}

export async function POST(req: NextRequest) {
  const userId = await hintsUserId(req)
  if (!userId) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const body = await req.json().catch(() => null)
  const hint = body?.hint
  const event = body?.event
  if (!isHintKey(hint) || !isHintEvent(event)) return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  const invoiceId = isUuid(body?.invoice) ? body.invoice : null

  try {
    const db = hintsDb()
    const profile = await loadHintProfile(db, userId)
    if (cabinetHintsOpenFor(profile?.is_admin === true)) {
      await recordHintEvent(db, userId, hint, event, invoiceId, new Date())
    }
    return new NextResponse(null, { status: 204 })
  } catch (e) {
    console.error('api/cabinet-hints POST failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}
