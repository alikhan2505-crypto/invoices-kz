import { NextRequest, NextResponse } from 'next/server'
import { isValidBin, normalizeBin } from '@/lib/binLookup'
import { performBinLookup } from '@/lib/binLookupServer'
import { kgdRiskFromLookup } from '@/lib/crm/kgdRisk'
import { UUID_RE, requireCrmUser, requireOrgRole } from '@/lib/crm/server/auth'
import { CP_WRITE } from '@/lib/crm/server/membership'
import { claimWindowSlot, dayBucket, hourBucket, windowKey } from '@/lib/windowLimits'

// Те же потолки и те же счётчики, что у /api/bin-lookup: второй маршрут не удваивает лимит.
const BIN_LOOKUP_PER_HOUR = 60
const BIN_LOOKUP_PER_DAY = 400

// Карточка контрагента по БИН/ИИН для CRM. Членство проверяется ПЕРВЫМ: иначе по existingId
// можно было бы узнать, заведён ли такой БИН в чужой организации.
export async function GET(req: NextRequest) {
  const auth = await requireCrmUser(req)
  if (auth instanceof NextResponse) return auth
  const { admin, user } = auth

  const org = req.nextUrl.searchParams.get('org') ?? ''
  const bin = normalizeBin(req.nextUrl.searchParams.get('bin'))
  if (!UUID_RE.test(org) || !isValidBin(bin)) {
    return NextResponse.json({ error: 'bad_request' }, { status: 400 })
  }

  try {
    if (!(await requireOrgRole(admin, org, user.id, CP_WRITE))) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 })
    }

    const hour = await claimWindowSlot(admin, windowKey('binlookup-h', user.id, hourBucket()), BIN_LOOKUP_PER_HOUR)
    const day = hour.ok
      ? await claimWindowSlot(admin, windowKey('binlookup-d', user.id, dayBucket()), BIN_LOOKUP_PER_DAY)
      : hour
    if ((!hour.ok && hour.reason === 'limit') || (!day.ok && day.reason === 'limit')) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 })
    }

    const result = await performBinLookup(admin, bin, { extras: false })
    if (!result.found) {
      return NextResponse.json(result.unavailable ? { found: false, unavailable: true } : { found: false })
    }

    const { data: existing, error } = await admin
      .from('crm_counterparties')
      .select('id')
      .eq('org_id', org)
      .eq('bin_iin', bin)
      .maybeSingle()
    if (error) throw new Error(error.message)

    const c = result.company
    return NextResponse.json({
      found: true,
      card: {
        bin: c.bin,
        name: c.name,
        address: c.address,
        director: c.director,
        isVatPayer: c.isVatPayer,
        kind: /^\d{4}[456]/.test(bin) ? 'legal' : 'ip',
        kgdRisk: kgdRiskFromLookup(c, new Date().toISOString()),
        existingId: existing?.id ?? null,
      },
    })
  } catch (e) {
    console.error('api/crm/bin-lookup failed:', e instanceof Error ? e.message : e)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
}
