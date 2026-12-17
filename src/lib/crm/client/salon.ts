// Браузер → /api/crm/salon-visits: визиты салонов этой организации и создание черновиков реализации.
import { supabase } from '@/lib/supabase'
import type { SalonVisit, SyncResult } from '@/lib/salonCrm/sync'

export type { SalonVisit, SyncResult }

export interface SalonVisitsView {
  vatPayer: boolean
  salons: { id: string; name: string }[]
  pending: SalonVisit[]
  done: SalonVisit[]
  /** Ждущих документа больше, чем отдал сервер: показаны самые свежие. */
  truncated: boolean
}

async function authHeaders(): Promise<Record<string, string>> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }
}

export async function loadSalonVisits(orgId: string): Promise<SalonVisitsView> {
  const res = await fetch(`/api/crm/salon-visits?org=${encodeURIComponent(orgId)}`, { headers: await authHeaders() })
  if (!res.ok) throw new Error(`salon-visits ${res.status}`)
  return (await res.json()) as SalonVisitsView
}

export type SyncOutcome = { ok: true; results: SyncResult[] } | { ok: false; error: string }

export async function createSaleDrafts(orgId: string, visitIds: string[]): Promise<SyncOutcome> {
  const res = await fetch('/api/crm/salon-visits', {
    method: 'POST',
    headers: await authHeaders(),
    body: JSON.stringify({ org: orgId, visitIds }),
  })
  const body = (await res.json().catch(() => ({}))) as { results?: SyncResult[]; error?: string }
  if (res.ok && Array.isArray(body.results)) return { ok: true, results: body.results }
  return { ok: false, error: typeof body.error === 'string' ? body.error : 'internal' }
}
