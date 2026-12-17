// Салон → CRM: подтверждённые визиты (salon_bookings.status = 'completed') превращаются в
// черновики реализации. Читает и пишет метки салона служебный клиент (admin), а контрагента,
// услугу и сам документ создаёт клиент ОТ ИМЕНИ ПОЛЬЗОВАТЕЛЯ (crm): так работают RLS, роли и
// нумерация (crm_claim_number требует auth.uid()), а в учёт ничего не попадает под служебным ключом.
//
// Правило: один визит → не больше одного документа, навсегда. Визит со ссылкой crm_document_id
// больше не ждёт документа, даже если документ помечен на удаление: бухгалтер снимает пометку
// с прежнего, а не получает второй документ на тот же визит.

import type { SupabaseClient } from '@supabase/supabase-js'
import { crmErrorCode } from '../crm/server/errors'
import { normalizePhone } from './phone'
import { servicePriceMap, serviceKey } from './price'
import { buildSaleDraft, type VisitForDraft } from './saleDraft'

export const NO_PHONE_CLIENT = 'Клиенты салона (без телефона)'
// Уже оформленные визиты нужны только для справки: показываем последние.
const DONE_LIMIT = 300
// Ждущие документа нельзя терять: читаем страницами до большого потолка и честно сообщаем, если он достигнут.
const PENDING_CAP = 5000
// PostgREST отдаёт не больше 1000 строк за запрос (max_rows), поэтому страницы по 1000.
const PAGE = 1000

const VISIT_COLUMNS = 'id, site_id, master_name, service_name, client_name, client_phone, starts_at, amount, source, conversation_id, crm_document_id'

export interface VisitDocument {
  id: string
  number: string | null
  status: 'draft' | 'posted' | 'marked_deleted'
}

export interface SalonVisit {
  id: string
  siteId: string
  salonName: string
  startsAt: string
  clientName: string | null
  clientPhone: string | null
  serviceName: string
  masterName: string | null
  amount: string
  source: 'ai_draft' | 'manual'
  conversationId: string | null
  /** Ссылка визита на документ. Есть ссылка, значит визит больше не ждёт документа. */
  documentId: string | null
  /** Документ по ссылке, если он в этой организации; иначе null. */
  document: VisitDocument | null
}

export interface VisitList {
  salons: { id: string; name: string }[]
  pending: SalonVisit[]
  done: SalonVisit[]
  /** Ждущих документа больше PENDING_CAP: показаны не все. */
  truncated: boolean
}

export type SyncError = 'not_found' | 'already' | 'bad_amount' | 'period_locked' | 'forbidden' | 'counterparty_deleted' | 'internal'

export type SyncResult =
  | { visitId: string; ok: true; documentId: string }
  | { visitId: string; ok: false; error: SyncError }

interface SiteRow { id: string; salon: Record<string, unknown> | null }
type BookingRow = Record<string, unknown>

const salonNameOf = (s: SiteRow) => (typeof s.salon?.name === 'string' && s.salon.name.trim() ? s.salon.name.trim() : 'Салон')

async function orgSites(admin: SupabaseClient, orgId: string): Promise<SiteRow[]> {
  const { data, error } = await admin.from('salon_sites').select('id, salon').eq('crm_org_id', orgId)
  if (error) throw new Error(error.message)
  return (data ?? []) as SiteRow[]
}

/** Организация салона-клиента: плательщик НДС или нет. null, если организации нет. */
export async function orgIsVatPayer(admin: SupabaseClient, orgId: string): Promise<boolean | null> {
  const { data, error } = await admin.from('crm_organizations').select('vat_payer').eq('id', orgId).maybeSingle()
  if (error) throw new Error(error.message)
  return data ? data.vat_payer === true : null
}

// Подтверждённые визиты с суммой в салонах организации: общая часть списка и синхронизации.
const completedVisits = (admin: SupabaseClient, siteIds: string[]) =>
  admin
    .from('salon_bookings')
    .select(VISIT_COLUMNS)
    .in('site_id', siteIds)
    .eq('status', 'completed')
    .not('amount', 'is', null)

function toVisit(r: BookingRow, nameById: Map<string, string>, docs: Map<string, VisitDocument>): SalonVisit {
  const documentId = (r.crm_document_id as string | null) ?? null
  return {
    id: r.id as string,
    siteId: r.site_id as string,
    salonName: nameById.get(r.site_id as string) ?? 'Салон',
    startsAt: r.starts_at as string,
    clientName: (r.client_name as string | null) ?? null,
    clientPhone: (r.client_phone as string | null) ?? null,
    serviceName: r.service_name as string,
    masterName: (r.master_name as string | null) ?? null,
    amount: String(r.amount),
    source: r.source === 'ai_draft' ? 'ai_draft' : 'manual',
    conversationId: (r.conversation_id as string | null) ?? null,
    documentId,
    document: documentId ? docs.get(documentId) ?? null : null,
  }
}

export async function listVisits(admin: SupabaseClient, orgId: string): Promise<VisitList> {
  const sites = await orgSites(admin, orgId)
  const salons = sites.map((s) => ({ id: s.id, name: salonNameOf(s) }))
  if (sites.length === 0) return { salons, pending: [], done: [], truncated: false }
  const siteIds = sites.map((s) => s.id)

  // Ждущие документа читаются отдельно от оформленных: иначе сотни свежих документов вытесняли
  // из окна старые визиты без документа, и те пропадали со страницы.
  const pendingRows: BookingRow[] = []
  for (let from = 0; from <= PENDING_CAP; from += PAGE) {
    // Последний запрос берёт одну строку сверх потолка: по ней видно, что список обрезан.
    const to = Math.min(from + PAGE, PENDING_CAP + 1) - 1
    const { data, error } = await completedVisits(admin, siteIds)
      .is('crm_document_id', null)
      .order('starts_at', { ascending: false })
      .order('id')
      .range(from, to)
    if (error) throw new Error(error.message)
    const page = (data ?? []) as BookingRow[]
    pendingRows.push(...page)
    if (page.length < to - from + 1) break
  }
  const truncated = pendingRows.length > PENDING_CAP

  const { data: doneData, error: doneErr } = await completedVisits(admin, siteIds)
    .not('crm_document_id', 'is', null)
    .order('starts_at', { ascending: false })
    .limit(DONE_LIMIT)
  if (doneErr) throw new Error(doneErr.message)
  const doneRows = (doneData ?? []) as BookingRow[]

  const docIds = doneRows.map((r) => r.crm_document_id as string)
  const docs = new Map<string, VisitDocument>()
  if (docIds.length > 0) {
    const { data: d, error: dErr } = await admin.from('crm_documents').select('id, number, status').eq('org_id', orgId).in('id', docIds)
    if (dErr) throw new Error(dErr.message)
    for (const x of d ?? []) docs.set(x.id as string, { id: x.id as string, number: (x.number as string | null) ?? null, status: x.status as VisitDocument['status'] })
  }
  const nameById = new Map(salons.map((s) => [s.id, s.name]))

  return {
    salons,
    pending: pendingRows.slice(0, PENDING_CAP).map((r) => toVisit(r, nameById, docs)),
    done: doneRows.map((r) => toVisit(r, nameById, docs)),
    truncated,
  }
}

/** Визит ждёт документа, пока у него нет ссылки. Пометка документа на удаление его не возвращает. */
export const isPending = (v: SalonVisit) => v.documentId === null

// Клиент с этим телефоном есть, но помечен на удаление: второго с тем же телефоном база не даст.
class CounterpartyDeleted extends Error {}

async function ensureCounterparty(
  crm: SupabaseClient,
  orgId: string,
  v: { clientName: string | null; clientPhone: string | null },
): Promise<string> {
  const phone = normalizePhone(v.clientPhone)
  const find = async (): Promise<string | null> => {
    const q = crm.from('crm_counterparties').select('id, marked_deleted').eq('org_id', orgId)
    // По телефону ищем и среди помеченных на удаление: уникальный индекс (org_id, phone) держит и их.
    const { data, error } = await (phone ? q.eq('phone', phone) : q.eq('marked_deleted', false).eq('kind', 'person').eq('name', NO_PHONE_CLIENT)).limit(1)
    if (error) throw new Error(error.message)
    const row = data?.[0]
    if (!row) return null
    if (row.marked_deleted === true) throw new CounterpartyDeleted()
    return row.id as string
  }
  const found = await find()
  if (found) return found
  const name = phone ? (v.clientName?.trim() || `Клиент +${phone}`) : NO_PHONE_CLIENT
  const { data, error } = await crm
    .from('crm_counterparties')
    .insert({ org_id: orgId, kind: 'person', name: name.slice(0, 200), phone })
    .select('id')
    .single()
  if (error) {
    if (error.code === '23505') {
      const again = await find()
      if (again) return again
    }
    throw new Error(error.message)
  }
  return data.id as string
}

async function loadServiceItems(crm: SupabaseClient, orgId: string): Promise<Map<string, string>> {
  const { data, error } = await crm.from('crm_items').select('id, name').eq('org_id', orgId).eq('kind', 'service').eq('marked_deleted', false)
  if (error) throw new Error(error.message)
  const map = new Map<string, string>()
  for (const i of data ?? []) {
    const k = serviceKey(i.name as string)
    if (!map.has(k)) map.set(k, i.id as string)
  }
  return map
}

async function ensureServiceItem(
  crm: SupabaseClient,
  orgId: string,
  cache: Map<string, string>,
  name: string,
  salePrice: number | null,
): Promise<string> {
  const key = serviceKey(name)
  const hit = cache.get(key)
  if (hit) return hit
  const { data, error } = await crm
    .from('crm_items')
    .insert({ org_id: orgId, kind: 'service', name: name.trim().slice(0, 200), sale_price: salePrice, vat_rate_code: 'novat' })
    .select('id')
    .single()
  if (error) throw new Error(error.message)
  cache.set(key, data.id as string)
  return data.id as string
}

function errorOf(e: unknown): SyncError {
  if (e instanceof CounterpartyDeleted) return 'counterparty_deleted'
  const msg = e instanceof Error ? e.message : String(e)
  const code = crmErrorCode(msg)
  if (code === 'CRM_PERIOD_LOCKED') return 'period_locked'
  if (code === 'CRM_FORBIDDEN' || /row-level security/i.test(msg)) return 'forbidden'
  console.error('salon→crm sync failed:', msg)
  return 'internal'
}

/** Создаёт черновики реализации для выбранных визитов. Повтор безопасен: документ уже есть → пропуск. */
export async function syncVisits(
  deps: { admin: SupabaseClient; crm: SupabaseClient },
  orgId: string,
  visitIds: string[],
): Promise<SyncResult[]> {
  const { admin, crm } = deps
  const sites = await orgSites(admin, orgId)
  const prices = new Map<string, Record<string, number | null>>()
  for (const s of sites) prices.set(s.id, servicePriceMap(s.salon?.services))
  const siteName = new Map(sites.map((s) => [s.id, salonNameOf(s)]))

  // Читаем ровно запрошенные визиты, а не окно списка: старый визит не должен стать «не найден».
  const byId = new Map<string, SalonVisit>()
  if (sites.length > 0 && visitIds.length > 0) {
    const { data, error } = await completedVisits(admin, sites.map((s) => s.id)).in('id', visitIds)
    if (error) throw new Error(error.message)
    for (const r of (data ?? []) as BookingRow[]) {
      const v = toVisit(r, siteName, new Map())
      byId.set(v.id, v)
    }
  }

  const itemCache = await loadServiceItems(crm, orgId)
  const results: SyncResult[] = []

  for (const id of visitIds) {
    const v = byId.get(id)
    if (!v) { results.push({ visitId: id, ok: false, error: 'not_found' }); continue }
    if (!isPending(v)) { results.push({ visitId: id, ok: false, error: 'already' }); continue }
    try {
      const counterpartyId = await ensureCounterparty(crm, orgId, v)
      const price = prices.get(v.siteId)?.[serviceKey(v.serviceName)] ?? null
      const itemId = await ensureServiceItem(crm, orgId, itemCache, v.serviceName, price)

      const forDraft: VisitForDraft = {
        startsAt: v.startsAt, serviceName: v.serviceName, clientName: v.clientName, clientPhone: v.clientPhone,
        amount: v.amount, source: v.source, masterName: v.masterName,
      }
      let payload
      try {
        payload = buildSaleDraft(siteName.get(v.siteId) ?? v.salonName, forDraft, { counterpartyId, itemId })
      } catch {
        results.push({ visitId: id, ok: false, error: 'bad_amount' })
        continue
      }
      // Документ визита получает id визита: повтор после потерянного ответа находит его ('exists'), а не создаёт второй.
      const { data, error } = await crm.rpc('crm_save_draft', {
        p_doc_id: v.id,
        p_expected_version: null,
        p_header: { org_id: orgId, ...payload.header },
        p_lines: payload.lines,
      })
      if (error) throw new Error(error.message)
      const savedId = (data as { id: string }).id

      // Ссылку ставим, только если её ещё нет: параллельный запрос не перезапишет уже поставленную.
      const { data: linked, error: linkErr } = await admin
        .from('salon_bookings')
        .update({ crm_document_id: savedId })
        .eq('id', v.id)
        .is('crm_document_id', null)
        .select('id')
      if (linkErr) throw new Error(linkErr.message)
      if (!linked || linked.length === 0) { results.push({ visitId: id, ok: false, error: 'already' }); continue }
      results.push({ visitId: id, ok: true, documentId: savedId })
    } catch (e) {
      results.push({ visitId: id, ok: false, error: errorOf(e) })
    }
  }
  return results
}
