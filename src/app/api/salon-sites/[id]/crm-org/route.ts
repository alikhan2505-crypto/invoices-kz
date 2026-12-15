import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, serviceSupabase } from '@/lib/salonSites/adminAuth'
import { UUID_RE } from '@/lib/crm/server/auth'

// PATCH { orgId: uuid | null }: привязать салон к организации CRM или отвязать. Только админ.
// Привязка включает у владельца вечернюю сверку в планировщике, а у админа страницу CRM «Из салона».
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdmin(req)
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const { id } = await params
  const body = await req.json().catch(() => null)
  const orgId: unknown = body?.orgId
  if (orgId !== null && !(typeof orgId === 'string' && UUID_RE.test(orgId))) {
    return NextResponse.json({ error: 'bad_org' }, { status: 400 })
  }

  if (orgId) {
    const { data: org } = await serviceSupabase.from('crm_organizations').select('id').eq('id', orgId).maybeSingle()
    if (!org) return NextResponse.json({ error: 'bad_org' }, { status: 400 })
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
