import { NextRequest, NextResponse } from 'next/server'
import { requireAdmin, serviceSupabase } from '@/lib/salonSites/adminAuth'

// Организации CRM, к которым админ может привязать салон (выручка салона пойдёт в их учёт).
export async function GET(req: NextRequest) {
  const auth = await requireAdmin(req)
  if ('error' in auth) return NextResponse.json({ error: auth.error }, { status: auth.status })

  const { data, error } = await serviceSupabase
    .from('crm_organizations')
    .select('id, name, vat_payer')
    .order('name')
  if (error) {
    console.error('salon-sites crm-orgs failed:', error.message)
    return NextResponse.json({ error: 'Не удалось загрузить организации' }, { status: 500 })
  }
  return NextResponse.json({ orgs: (data ?? []).map((o) => ({ id: o.id, name: o.name, vatPayer: o.vat_payer === true })) })
}
