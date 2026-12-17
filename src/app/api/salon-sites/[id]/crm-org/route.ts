import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, serviceSupabase } from '@/lib/salonSites/adminAuth'
import { UUID_RE } from '@/lib/crm/server/auth'
import { activeRoles, hasAnyRole, LEDGER_WRITE } from '@/lib/crm/server/membership'

// PATCH { orgId: uuid | null }: привязать салон к организации CRM или отвязать. Только админ.
// Привязка включает у владельца вечернюю сверку в планировщике, а у админа страницу CRM «Из салона».
//
// Отказы:
// - 400 owner_not_member: владелец салона не активный owner/accountant организации, то есть не ведёт этот учёт;
// - 409 has_documents: визиты салона уже стали документами другой организации. После переноса или
//   отвязки они выглядели бы «ждущими», а создание документа падало бы или давало дубли.

// Есть ли у визитов салона документы не в организации orgId (при отвязке, orgId = null, любые).
async function hasForeignDocuments(siteId: string, orgId: string | null): Promise<boolean> {
  if (orgId === null) {
    const { data, error } = await serviceSupabase
      .from('salon_bookings').select('id').eq('site_id', siteId).not('crm_document_id', 'is', null).limit(1)
    if (error) throw new Error(error.message)
    return (data ?? []).length > 0
  }
  const { data, error } = await serviceSupabase
    .from('salon_bookings')
    .select('id, crm_documents!inner(org_id)')
    .eq('site_id', siteId)
    .neq('crm_documents.org_id', orgId)
    .limit(1)
  if (error) throw new Error(error.message)
  return (data ?? []).length > 0
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req)
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const { id } = await params
  const body = await req.json().catch(() => null)
  const orgId: unknown = body?.orgId
  if (orgId !== null && !(typeof orgId === 'string' && UUID_RE.test(orgId))) {
    return NextResponse.json({ error: 'bad_org' }, { status: 400 })
  }
  if (!UUID_RE.test(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 })

  try {
    const { data: site, error: siteErr } = await serviceSupabase
      .from('salon_sites').select('id, owner_profile_id').eq('id', id).maybeSingle()
    if (siteErr) throw new Error(siteErr.message)
    if (!site) return NextResponse.json({ error: 'not_found' }, { status: 404 })

    if (orgId) {
      const { data: org } = await serviceSupabase.from('crm_organizations').select('id').eq('id', orgId).maybeSingle()
      if (!org) return NextResponse.json({ error: 'bad_org' }, { status: 400 })
      // Черновики из визитов проводит владелец салона: без роли owner/accountant он их не увидит.
      const owner = (site.owner_profile_id as string | null) ?? null
      const roles = owner ? await activeRoles(serviceSupabase, orgId, owner) : null
      if (!roles || !hasAnyRole(roles, LEDGER_WRITE)) {
        return NextResponse.json({ error: 'owner_not_member' }, { status: 400 })
      }
    }

    if (await hasForeignDocuments(id, (orgId as string | null) ?? null)) {
      return NextResponse.json({ error: 'has_documents' }, { status: 409 })
    }
  } catch (e) {
    console.error('salon-sites crm-org check failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'Не удалось сохранить привязку' }, { status: 500 })
  }

  const { data, error } = await serviceSupabase
    .from('salon_sites')
    .update({ crm_org_id: orgId, updated_at: new Date().toISOString() })
    .eq('id', id)
    .select('id, crm_org_id')
    .maybeSingle()
  if (error) {
    console.error('salon-sites crm-org update failed:', error.message)
    return NextResponse.json({ error: 'Не удалось сохранить привязку' }, { status: 500 })
  }
  if (!data) return NextResponse.json({ error: 'not_found' }, { status: 404 })
  return NextResponse.json({ site: data })
}
