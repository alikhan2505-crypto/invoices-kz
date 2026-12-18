import { supabase } from '@/lib/supabase'
import type { SalonData } from '@/lib/salonSites/types'

// Запросы страниц /salon к своим API с токеном текущего входа.
export class NotSignedIn extends Error {}

export type SalonMe = {
  available: boolean
  site: { id: string; slug: string; salon: SalonData; status: 'draft' | 'published'; crm_org_id: string | null } | null
}

export async function salonFetch(url: string, init: { method?: string; body?: string } = {}): Promise<Response> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) throw new NotSignedIn()
  const headers: Record<string, string> = { Authorization: `Bearer ${session.access_token}` }
  if (init.body !== undefined) headers['Content-Type'] = 'application/json'
  return fetch(url, { method: init.method ?? 'GET', headers, body: init.body })
}

export async function loadSalonMe(): Promise<SalonMe> {
  const res = await salonFetch('/api/salon')
  if (!res.ok) throw new Error(`api/salon ${res.status}`)
  return res.json()
}

/** Ставит куку планировщика для своего салона; дальше страница открывает /planner/<slug>. */
export async function openPlanner(slug: string): Promise<'ok' | 'not_found' | 'error'> {
  const res = await salonFetch('/api/planner/session/cabinet', { method: 'POST', body: JSON.stringify({ slug }) })
  if (res.ok) return 'ok'
  return res.status === 404 ? 'not_found' : 'error'
}
