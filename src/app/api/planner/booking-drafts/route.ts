import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { requirePlannerSession } from '@/lib/plannerAuth'
import { confirmBookingDraft } from '@/lib/aiAgent/bookingSend'
import { masterBusyPayload } from '@/lib/planner/bookingConflict'
import { loadPlannerDrafts } from '@/lib/planner/plannerLists'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

// GET: pending/error booking drafts for this planner's own salon (site_id
// comes from the signed cookie, never the client) -- same shape as the
// admin ai-agent/invoice-drafts route, scoped by site instead of by the
// caller's own agent ids since a planner login has no user_id at all.
export async function GET(req: NextRequest) {
  const session = await requirePlannerSession(req)
  if ('error' in session) return NextResponse.json({ error: session.error }, { status: session.status })

  const drafts = await loadPlannerDrafts(supabase, session.siteId)
  if (!drafts) return NextResponse.json({ error: 'Не удалось загрузить черновики' }, { status: 502 })
  return NextResponse.json({ drafts })
}

// POST { draftId, action: 'approve' | 'reject', masterName?, seen? } -- mirrors
// ai-agent/invoice-drafts/route.ts exactly, scoped by site_id instead of
// agent ownership. approve also serves as retry for status='error' drafts,
// same idempotency guarantee as confirmBookingDraft's atomic claim.
//
// masterName: мастер, которого выбрал сотрудник. Мастер не известен или не подходит: ответ с code и masters
// (из кого выбирать), запись не создана, клиенту ничего не ушло, заявка ждёт дальше.
const MASTER_ERRORS = {
  master_required: { status: 409, error: 'Выберите мастера' },
  unknown_master: { status: 400, error: 'Выберите мастера из списка салона' },
  master_not_for_service: { status: 400, error: 'Этот мастер не делает выбранную услугу' },
  // Клиент написал новое, чем то, что видел сотрудник (seen: { masterName, notes } из списка): заявка не
  // изменена, карточка перечитывает список.
  draft_changed: { status: 409, error: 'Клиент изменил заявку, проверьте её ещё раз' },
}

export async function POST(req: NextRequest) {
  const session = await requirePlannerSession(req)
  if ('error' in session) return NextResponse.json({ error: session.error }, { status: session.status })

  const body = await req.json().catch(() => null)
  const draftId = typeof body?.draftId === 'string' ? body.draftId : null
  const action = body?.action
  if (!draftId || (action !== 'approve' && action !== 'reject')) {
    return NextResponse.json({ error: 'draftId и action обязательны' }, { status: 400 })
  }

  const { data: draft } = await supabase
    .from('ai_agent_booking_drafts')
    .select('id, site_id, status')
    .eq('id', draftId)
    .single()
  if (!draft || draft.site_id !== session.siteId) {
    return NextResponse.json({ error: 'Черновик не найден' }, { status: 404 })
  }
  if (draft.status !== 'pending_approval' && draft.status !== 'error') {
    return NextResponse.json({ error: 'Черновик уже обработан' }, { status: 409 })
  }

  if (action === 'reject') {
    const { error } = await supabase.from('ai_agent_booking_drafts')
      .update({ status: 'rejected', decided_at: new Date().toISOString() })
      .eq('id', draftId)
      .in('status', ['pending_approval', 'error'])
    if (error) return NextResponse.json({ error: 'Не удалось отклонить' }, { status: 502 })
    return NextResponse.json({ ok: true, status: 'rejected' })
  }

  const masterName = typeof body.masterName === 'string' ? body.masterName.trim().slice(0, 100) || null : null
  const text = (v: unknown) => (typeof v === 'string' ? v : null)
  const seen = body.seen && typeof body.seen === 'object' ? { masterName: text(body.seen.masterName), notes: text(body.seen.notes) } : undefined
  const result = await confirmBookingDraft(supabase, draftId, { masterName, seen })
  // Мастер в это время уже занят: 409 с данными пересечения, планировщик показывает строку на своём языке.
  if (!result.ok && result.code === 'master_busy' && result.conflict) {
    return NextResponse.json(masterBusyPayload(result.conflict, result.error || 'Мастер в это время занят'), { status: 409 })
  }
  if (!result.ok && result.code && result.code !== 'master_busy') {
    const { status, error } = MASTER_ERRORS[result.code]
    return NextResponse.json({ error, code: result.code, masters: result.masters ?? [] }, { status })
  }
  if (!result.ok) {
    // 'draft already claimed' = a concurrent approve won the atomic claim
    // -- not a failure of this draft, just a duplicate click.
    const status = result.error === 'draft already claimed' ? 409 : 502
    // result.error - внутренний текст (SQL базы, ответ канала): в ответ не отдаём, он только в логе
    // (и в error_message черновика, который показывает карточка).
    if (status !== 409) console.error('planner booking-drafts POST: confirm failed:', result.error)
    return NextResponse.json({ error: status === 409 ? 'Черновик уже обрабатывается' : 'Не удалось подтвердить запись' }, { status })
  }
  return NextResponse.json({ ok: true, status: 'confirmed' })
}
