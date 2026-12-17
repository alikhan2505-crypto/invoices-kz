import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, serviceSupabase } from '@/lib/salonSites/adminAuth'
import { UUID_RE } from '@/lib/crm/server/auth'
import { hasAnyRole, LEDGER_WRITE } from '@/lib/crm/server/membership'

// Организации CRM, к которым админ может привязать салон (выручка салона пойдёт в их учёт).
// С ?site=<id> только те, где владелец салона активный owner/accountant: в другие PATCH
// привязки всё равно откажет (owner_not_member). Без ?site прежний полный список.
export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req)
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const siteId = req.nextUrl.searchParams.get('site')
  let allowed: string[] | null = null
  if (siteId !== null) {
    if (!UUID_RE.test(siteId)) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const { data: site, error: siteErr } = await serviceSupabase
      .from('salon_sites').select('owner_profile_id').eq('id', siteId).maybeSingle()
    if (siteErr) {
      console.error('salon-sites crm-orgs site failed:', siteErr.message)
      return NextResponse.json({ error: 'Не удалось загрузить организации' }, { status: 500 })
    }
    if (!site) return NextResponse.json({ error: 'not_found' }, { status: 404 })
    const owner = (site.owner_profile_id as string | null) ?? null
    if (!owner) return NextResponse.json({ orgs: [] })

    const { data: members, error: mErr } = await serviceSupabase
      .from('crm_org_members').select('org_id, roles').eq('user_id', owner).eq('status', 'active')
    if (mErr) {
      console.error('salon-sites crm-orgs members failed:', mErr.message)
      return NextResponse.json({ error: 'Не удалось загрузить организации' }, { status: 500 })
    }
    allowed = (members ?? []).filter((m) => hasAnyRole(m.roles as string[], LEDGER_WRITE)).map((m) => m.org_id as string)
    if (allowed.length === 0) return NextResponse.json({ orgs: [] })
  }

  const base = serviceSupabase.from('crm_organizations').select('id, name, vat_payer')
  const { data, error } = await (allowed ? base.in('id', allowed) : base).order('name')
  if (error) {
    console.error('salon-sites crm-orgs failed:', error.message)
    return NextResponse.json({ error: 'Не удалось загрузить организации' }, { status: 500 })
  }
  return NextResponse.json({ orgs: (data ?? []).map((o) => ({ id: o.id, name: o.name, vatPayer: o.vat_payer === true })) })
}
