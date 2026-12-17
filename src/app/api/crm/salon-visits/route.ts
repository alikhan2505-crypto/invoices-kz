import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { UUID_RE, requireCrmUser, requireOrgRole } from '@/lib/crm/server/auth'
import { LEDGER_WRITE } from '@/lib/crm/server/membership'
import { listVisits, orgIsVatPayer, syncVisits } from '@/lib/salonCrm/sync'

// «Из салона»: подтверждённые визиты салонов этой организации и создание по ним черновиков
// реализации. Только админы (CRM закрыта до проверки основателем) и только owner/accountant
// организации: документ и контрагента создаёт клиент от имени пользователя, а не служебный ключ.

const MAX_BATCH = 50

async function authorize(req: NextRequest, org: string) {
  const auth = await requireCrmUser(req)
  if (auth instanceof NextResponse) return { res: auth }
  if (!UUID_RE.test(org)) return { res: NextResponse.json({ error: 'bad_request' }, { status: 400 }) }
  if (!(await requireOrgRole(auth.admin, org, auth.user.id, LEDGER_WRITE))) {
    return { res: NextResponse.json({ error: 'forbidden' }, { status: 403 }) }
  }
  return { auth }
}

export async function GET(req: NextRequest) {
  const org = req.nextUrl.searchParams.get('org') ?? ''
  const a = await authorize(req, org)
  if (a.res) return a.res
  try {
    const vatPayer = await orgIsVatPayer(a.auth.admin, org)
    // Ждущие и оформленные визиты список читает раздельно; truncated: ждущих больше, чем показано.
    const { salons, pending, done, truncated } = await listVisits(a.auth.admin, org)
    return NextResponse.json({ vatPayer: vatPayer === true, salons, pending, done, truncated })
  } catch (e) {
    console.error('salon-visits GET failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null)
  const org = typeof body?.org === 'string' ? body.org : ''
  const a = await authorize(req, org)
  if (a.res) return a.res

  const ids: unknown = body?.visitIds
  if (!Array.isArray(ids) || ids.length === 0 || ids.length > MAX_BATCH || !ids.every((x) => typeof x === 'string' && UUID_RE.test(x))) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  }

  try {
    // Цена в салоне обычно с НДС, и разложить её на выручку и налог без бухгалтера нельзя.
    if ((await orgIsVatPayer(a.auth.admin, org)) !== false) {
      return NextResponse.json({ error: 'vat_payer' }, { status: 409 })
    }
    const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1] ?? ''
    // Клиент от имени пользователя: RLS, роли и нумерация документов работают как в кабинете CRM.
    const crm = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false, autoRefreshToken: false },
    })
    const results = await syncVisits({ admin: a.auth.admin, crm }, org, [...new Set(ids as string[])])
    return NextResponse.json({ results })
  } catch (e) {
    console.error('salon-visits POST failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}
