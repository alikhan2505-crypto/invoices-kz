// src/lib/crm/client/data.ts
// Доступ к данным CRM из браузера (план, D2). Две обязательные вещи:
//  * правило активной организации: RLS отдаёт строки ВСЕХ организаций человека, поэтому каждое
//    чтение таблицы идёт через crmFrom(table, orgId), который всегда добавляет .eq('org_id', ...);
//  * всё, что может вырасти больше 1000 строк, читается пачками (fetchAllPages).
// Записи в учёт отсюда нет: черновик сохраняет RPC crm_save_draft, проводит сервер.

import { supabase } from '@/lib/supabase'
import { fromSqlRows, verifyStoredHashes, type BooksCheckResult } from '../booksCheck'
import type { CounterpartyEntry } from '../desk'
import { entriesBefore, type ItemEntry } from '../docStock'
import { parseKgdRisk } from '../kgdRisk'
import type { OsvRawRow } from '../osv'
import { chunk, fetchAllPages, type PageResult } from '../paging'
import { monthBounds } from '../period'
import { valuationFromBalances } from '../posting/buildPostings'
import { movementsFromStored, type StoredGlEntry } from '../posting/hash'
import { crmErrorCode } from '../server/errors'
import type { Issue, Movement, StockValuation, SubcontoKind } from '../types'
import type {
  BinLookupAnswer,
  CrmAccount,
  CrmCounterparty,
  CrmDocument,
  CrmDocumentLine,
  CrmGlEntryRow,
  CrmItem,
  CrmOrg,
  CrmRole,
  CrmUnit,
  CrmWarehouse,
  DocStatus,
  DraftHeader,
  NewCounterparty,
  NewItem,
} from './types'

type Raw = Record<string, unknown>

/** Сколько uuid помещается в адрес одного запроса с запасом. */
const IDS_PER_REQUEST = 100

/** Ошибка базы или RPC; code = 'CRM_...' для ошибок бизнес-логики, иначе код Postgres или null. */
export class CrmRpcError extends Error {
  constructor(public readonly code: string | null, message: string) {
    super(message)
    this.name = 'CrmRpcError'
  }
}

function fail(e: { message: string; code?: string }): never {
  // Обрыв связи PostgREST отдаёт с пустым кодом: для экрана это «нет связи», а не ошибка базы
  throw new CrmRpcError(crmErrorCode(e.message) ?? (e.code || null), e.message)
}

/** Чтение таблицы только активной организации. */
export function crmFrom(table: string, orgId: string, columns: string) {
  return supabase.from(table).select(columns).eq('org_id', orgId)
}

/** Все строки таблицы активной организации; последний ключ сортировки всегда уникальный id. */
function listAll<T>(
  table: string,
  orgId: string,
  columns: string,
  refine: (q: ReturnType<typeof crmFrom>) => ReturnType<typeof crmFrom> = (q) => q,
): Promise<T[]> {
  return fetchAllPages<T>(
    (from, to) =>
      refine(crmFrom(table, orgId, columns)).order('id').range(from, to) as unknown as PromiseLike<PageResult<T>>,
  )
}

// ---------------------------------------------------------------------------
// Организация

export async function bootstrap(): Promise<string> {
  const { data, error } = await supabase.rpc('crm_bootstrap')
  if (error) fail(error)
  return data as string
}

export async function listOrgs(): Promise<CrmOrg[]> {
  const { data, error } = await supabase
    .from('crm_organizations')
    .select('id, name, bin, kind, vat_payer')
    .order('created_at')
    .order('id')
  if (error) fail(error)
  return (data ?? []).map((o) => ({ id: o.id, name: o.name, bin: o.bin, kind: o.kind, vatPayer: o.vat_payer }))
}

export async function myRoles(orgId: string, userId: string): Promise<CrmRole[]> {
  const { data, error } = await supabase
    .from('crm_org_members')
    .select('roles')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle()
  if (error) fail(error)
  return (data?.roles ?? []) as CrmRole[]
}

// ---------------------------------------------------------------------------
// Справочники

export async function listAccounts(orgId: string): Promise<CrmAccount[]> {
  const [accounts, subconto] = await Promise.all([
    listAll<Raw>('crm_accounts', orgId, 'id, code, name_ru, name_kk, name_en, kind, is_quantitative, is_technical', (q) =>
      q.order('code'),
    ),
    fetchAllPages<Raw>(
      (from, to) =>
        crmFrom('crm_account_subconto', orgId, 'account_id, kind, sort')
          .order('account_id')
          .order('kind')
          .range(from, to) as unknown as PromiseLike<PageResult<Raw>>,
    ),
  ])
  const kinds = new Map<string, SubcontoKind[]>()
  for (const s of subconto) {
    const id = s.account_id as string
    kinds.set(id, [...(kinds.get(id) ?? []), s.kind as SubcontoKind])
  }
  return accounts.map((a) => ({
    id: a.id as string,
    code: a.code as string,
    nameRu: a.name_ru as string,
    nameKk: a.name_kk as string,
    nameEn: a.name_en as string,
    kind: a.kind as CrmAccount['kind'],
    isQuantitative: a.is_quantitative as boolean,
    isTechnical: a.is_technical as boolean,
    subconto: kinds.get(a.id as string) ?? [],
  }))
}

const CP_COLUMNS =
  'id, kind, name, bin_iin, country, foreign_tax_id, is_resident, vat_payer, address, director, kgd_risk, kgd_checked_at'

function toCounterparty(r: Raw): CrmCounterparty {
  return {
    id: r.id as string,
    kind: r.kind as CrmCounterparty['kind'],
    name: r.name as string,
    binIin: r.bin_iin as string | null,
    country: r.country as string,
    foreignTaxId: r.foreign_tax_id as string | null,
    isResident: r.is_resident as boolean,
    vatPayer: r.vat_payer as boolean | null,
    address: r.address as string | null,
    director: r.director as string | null,
    kgdRisk: parseKgdRisk(r.kgd_risk),
    kgdCheckedAt: r.kgd_checked_at as string | null,
  }
}

export async function listCounterparties(orgId: string): Promise<CrmCounterparty[]> {
  const rows = await listAll<Raw>('crm_counterparties', orgId, CP_COLUMNS, (q) =>
    q.eq('marked_deleted', false).order('name'),
  )
  return rows.map(toCounterparty)
}

export async function createCounterparty(orgId: string, c: NewCounterparty): Promise<CrmCounterparty> {
  const { data, error } = await supabase
    .from('crm_counterparties')
    .insert({
      org_id: orgId,
      kind: c.kind,
      name: c.name.trim(),
      bin_iin: c.binIin,
      country: c.country,
      foreign_tax_id: c.foreignTaxId,
      is_resident: c.isResident,
      vat_payer: c.vatPayer,
      address: c.address,
      director: c.director,
      kgd_risk: c.kgdRisk,
      kgd_checked_at: c.kgdRisk?.checkedAt ?? null,
    })
    .select(CP_COLUMNS)
    .single()
  if (error) fail(error)
  return toCounterparty(data as unknown as Raw)
}

const ITEM_COLUMNS = 'id, kind, name, sku, unit_id, stock_account_code, vat_rate_code'

function toItem(r: Raw): CrmItem {
  return {
    id: r.id as string,
    kind: r.kind as CrmItem['kind'],
    name: r.name as string,
    sku: r.sku as string | null,
    unitId: r.unit_id as string | null,
    stockAccountCode: r.stock_account_code as CrmItem['stockAccountCode'],
    vatRateCode: r.vat_rate_code as CrmItem['vatRateCode'],
  }
}

export async function listItems(orgId: string): Promise<CrmItem[]> {
  const rows = await listAll<Raw>('crm_items', orgId, ITEM_COLUMNS, (q) => q.eq('marked_deleted', false).order('name'))
  return rows.map(toItem)
}

export async function createItem(orgId: string, i: NewItem): Promise<CrmItem> {
  const { data, error } = await supabase
    .from('crm_items')
    .insert({
      org_id: orgId,
      kind: i.kind,
      name: i.name.trim(),
      sku: i.sku,
      unit_id: i.unitId,
      stock_account_code: i.stockAccountCode,
      vat_rate_code: i.vatRateCode,
    })
    .select(ITEM_COLUMNS)
    .single()
  if (error) fail(error)
  return toItem(data as unknown as Raw)
}

export async function listUnits(orgId: string): Promise<CrmUnit[]> {
  const rows = await listAll<Raw>('crm_units', orgId, 'id, code, name_ru, name_kk, name_en')
  return rows.map((u) => ({
    id: u.id as string,
    code: u.code as string,
    nameRu: u.name_ru as string,
    nameKk: u.name_kk as string,
    nameEn: u.name_en as string,
  }))
}

export async function listWarehouses(orgId: string): Promise<CrmWarehouse[]> {
  const rows = await listAll<Raw>('crm_warehouses', orgId, 'id, name, is_default', (q) =>
    q.eq('marked_deleted', false).order('name'),
  )
  return rows.map((w) => ({ id: w.id as string, name: w.name as string, isDefault: w.is_default as boolean }))
}

/** Названия по id, включая помеченные на удаление: история обязана показывать их тоже. */
export async function fetchNames(
  table: 'crm_counterparties' | 'crm_items' | 'crm_warehouses',
  orgId: string,
  ids: Iterable<string | null>,
): Promise<Map<string, string>> {
  const unique = new Set<string>()
  for (const id of ids) if (id) unique.add(id)
  const names = new Map<string, string>()
  for (const part of chunk([...unique], IDS_PER_REQUEST)) {
    const { data, error } = await crmFrom(table, orgId, 'id, name').in('id', part)
    if (error) fail(error)
    for (const r of (data ?? []) as unknown as Raw[]) names.set(r.id as string, r.name as string)
  }
  return names
}

// ---------------------------------------------------------------------------
// Документы

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const DOC_COLUMNS =
  'id, org_id, doc_type, number, doc_date, period, status, counterparty_id, warehouse_id, vat_mode, amount::text, vat_amount::text, comment, posted_at, version, movements_hash, created_at, created_by, posted_by'

function toDocument(d: Raw): CrmDocument {
  return {
    id: d.id as string,
    orgId: d.org_id as string,
    docType: d.doc_type as string,
    number: d.number as string | null,
    docDate: d.doc_date as string,
    period: d.period as string,
    status: d.status as DocStatus,
    counterpartyId: d.counterparty_id as string | null,
    warehouseId: d.warehouse_id as string | null,
    vatMode: d.vat_mode as CrmDocument['vatMode'],
    amount: d.amount as string,
    vatAmount: d.vat_amount as string,
    comment: d.comment as string | null,
    postedAt: d.posted_at as string | null,
    version: d.version as number,
    movementsHash: d.movements_hash as string | null,
    createdAt: d.created_at as string | undefined,
    createdBy: d.created_by as string | null | undefined,
    postedBy: d.posted_by as string | null | undefined,
  }
}

export interface DocumentFilter {
  type?: string
  status?: DocStatus
  /** YYYY-MM */
  month?: string
  counterpartyId?: string
}

export async function listDocuments(orgId: string, f: DocumentFilter = {}): Promise<CrmDocument[]> {
  const rows = await listAll<Raw>('crm_documents', orgId, DOC_COLUMNS, (q) => {
    let out = q
    if (f.type) out = out.eq('doc_type', f.type)
    if (f.status) out = out.eq('status', f.status)
    if (f.counterpartyId) out = out.eq('counterparty_id', f.counterpartyId)
    if (f.month) {
      const { from, to } = monthBounds(f.month)
      out = out.gte('period', from).lte('period', to)
    }
    return out.order('doc_date', { ascending: false })
  })
  return rows.map(toDocument)
}

/** Поиск по номеру документа для быстрого перехода (Ctrl K): последние совпадения сверху. */
export async function searchDocuments(orgId: string, query: string, limit = 6): Promise<CrmDocument[]> {
  const q = query.trim()
  if (!q) return []
  // %, _ и \ в шаблоне ilike значат своё: экранируем, чтобы искался сам текст
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
  const { data, error } = await crmFrom('crm_documents', orgId, DOC_COLUMNS)
    .ilike('number', pattern)
    .order('doc_date', { ascending: false })
    .order('id')
    .limit(limit)
  if (error) fail(error)
  return ((data ?? []) as unknown as Raw[]).map(toDocument)
}

export async function getDocument(
  orgId: string,
  id: string,
): Promise<{ doc: CrmDocument; lines: CrmDocumentLine[] } | null> {
  if (!UUID_RE.test(id)) return null // обрезанная ссылка: «не найден», а не ошибка базы
  const { data, error } = await crmFrom('crm_documents', orgId, DOC_COLUMNS).eq('id', id).maybeSingle()
  if (error) fail(error)
  if (!data) return null
  const rows = await fetchAllPages<Raw>(
    (from, to) =>
      crmFrom(
        'crm_document_lines',
        orgId,
        'line_no, item_id, unit_id, account_id, side, counterparty_id, qty::text, price::text, amount::text, vat_rate_code, vat_amount::text',
      )
        .eq('document_id', id)
        .order('line_no')
        .range(from, to) as unknown as PromiseLike<PageResult<Raw>>,
  )
  return {
    doc: toDocument(data as unknown as Raw),
    lines: rows.map((l) => ({
      lineNo: l.line_no as number,
      itemId: l.item_id as string | null,
      unitId: l.unit_id as string | null,
      accountId: l.account_id as string | null,
      side: l.side as CrmDocumentLine['side'],
      counterpartyId: l.counterparty_id as string | null,
      qty: l.qty as string | null,
      price: l.price as string | null,
      amount: l.amount as string,
      vatRateCode: l.vat_rate_code as CrmDocumentLine['vatRateCode'],
      vatAmount: l.vat_amount as string,
    })),
  }
}

export type SaveResult =
  | { result: 'saved' | 'stale'; id: string; version: number }
  /** Документ с этим id уже создан прошлой попыткой; pristine: с тех пор его никто не менял. */
  | { result: 'exists'; id: string; version: number; pristine: boolean }

/**
 * Шапка и строки одной транзакцией. expectedVersion = null создаёт документ с id, который
 * придумала форма: повтор после потерянного ответа вернёт 'exists', а не создаст второй.
 */
export async function saveDraft(
  orgId: string,
  docId: string,
  expectedVersion: number | null,
  h: DraftHeader,
  lines: readonly CrmDocumentLine[],
): Promise<SaveResult> {
  const { data, error } = await supabase.rpc('crm_save_draft', {
    p_doc_id: docId,
    p_expected_version: expectedVersion,
    p_header: {
      org_id: orgId,
      doc_type: h.docType,
      doc_date: h.docDate,
      counterparty_id: h.counterpartyId,
      warehouse_id: h.warehouseId,
      vat_mode: h.vatMode,
      comment: h.comment,
    },
    p_lines: lines.map((l) => ({
      line_no: l.lineNo,
      tab: l.itemId === null ? 'accounts' : 'goods',
      item_id: l.itemId,
      unit_id: l.unitId,
      account_id: l.accountId,
      side: l.side,
      counterparty_id: l.counterpartyId,
      qty: l.qty,
      price: l.price,
      amount: l.amount,
      vat_rate_code: l.vatRateCode,
      vat_amount: l.vatAmount,
    })),
  })
  if (error) fail(error)
  return data as SaveResult
}

/** Пометка удаления с проверкой версии: ноль затронутых строк = документ уже изменили. */
export async function setMarkedDeleted(
  orgId: string,
  id: string,
  expectedVersion: number,
  on: boolean,
): Promise<'ok' | 'stale'> {
  const { data, error } = await supabase
    .from('crm_documents')
    .update({ status: on ? 'marked_deleted' : 'draft' })
    .eq('org_id', orgId)
    .eq('id', id)
    .eq('version', expectedVersion)
    .select('id')
  if (error) fail(error)
  return data?.length === 1 ? 'ok' : 'stale'
}

/** Остатки для живой панели; движения самого документа не учитываются. */
export async function fetchValuation(
  orgId: string,
  itemIds: readonly string[],
  excludeDocId: string | null,
): Promise<StockValuation> {
  const balances: { accountCode: string; itemId: string; warehouseId: string; qty: string; amount: string }[] = []
  for (const ids of chunk([...new Set(itemIds)], IDS_PER_REQUEST)) {
    const rows = await fetchAllPages<Raw>(
      (from, to) =>
        supabase
          .rpc('crm_stock_balances', { p_org: orgId, p_item_ids: ids, p_exclude_recorder: excludeDocId })
          .range(from, to) as unknown as PromiseLike<PageResult<Raw>>,
    )
    for (const b of rows) {
      balances.push({
        accountCode: b.account_code as string,
        itemId: b.item_id as string,
        warehouseId: b.warehouse_id as string,
        qty: b.qty as string,
        amount: b.amount as string,
      })
    }
  }
  return valuationFromBalances(balances)
}

// ---------------------------------------------------------------------------
// Маршруты /api/crm

async function callApi(path: string, init: RequestInit = {}): Promise<{ status: number; body: Raw }> {
  const { data } = await supabase.auth.getSession()
  const token = data.session?.access_token
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  const body = (await res.json().catch(() => ({}))) as Raw
  return { status: res.status, body }
}

export type PostOutcome =
  | { ok: true; result: 'posted' | 'unchanged'; version: number; movementsHash: string; matchesClient: boolean | null; movements: Movement[] }
  | { ok: false; error: string; issues?: Issue[] }

export async function postDocument(id: string, expectedVersion: number, clientHash: string | null): Promise<PostOutcome> {
  const { status, body } = await callApi(`/api/crm/documents/${id}/post`, {
    method: 'POST',
    body: JSON.stringify({ expectedVersion, ...(clientHash ? { clientHash } : {}) }),
  })
  if (status === 200) {
    return {
      ok: true,
      result: body.result as 'posted' | 'unchanged',
      version: body.version as number,
      movementsHash: body.movementsHash as string,
      matchesClient: body.matchesClient as boolean | null,
      movements: body.movements as Movement[],
    }
  }
  return {
    ok: false,
    error: typeof body.error === 'string' ? body.error : 'internal',
    ...(Array.isArray(body.issues) ? { issues: body.issues as Issue[] } : {}),
  }
}

export async function unpostDocument(
  id: string,
  expectedVersion: number,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const { status, body } = await callApi(`/api/crm/documents/${id}/unpost`, {
    method: 'POST',
    body: JSON.stringify({ expectedVersion }),
  })
  return status === 200 ? { ok: true } : { ok: false, error: typeof body.error === 'string' ? body.error : 'internal' }
}

export async function lookupBin(orgId: string, bin: string): Promise<BinLookupAnswer> {
  const { status, body } = await callApi(`/api/crm/bin-lookup?${new URLSearchParams({ org: orgId, bin })}`)
  if (status === 429) return { found: false, rateLimited: true }
  if (status !== 200) throw new Error(typeof body.error === 'string' ? body.error : 'internal')
  return body as unknown as BinLookupAnswer
}

// ---------------------------------------------------------------------------
// Отчёты

export async function fetchOsvRaw(orgId: string, from: string, to: string): Promise<OsvRawRow[]> {
  const rows = await fetchAllPages<Raw>(
    (a, b) =>
      supabase.rpc('crm_osv_raw', { p_org: orgId, p_from: from, p_to: to }).range(a, b) as unknown as PromiseLike<
        PageResult<Raw>
      >,
  )
  return rows.map((r) => ({
    accountId: r.account_id as string,
    code: r.code as string,
    openingDr: r.opening_dr as string,
    openingCr: r.opening_cr as string,
    turnoverDr: r.turnover_dr as string,
    turnoverCr: r.turnover_cr as string,
  }))
}

const GL_COLUMNS =
  'id, recorder_id, line_no, period, account_dr_id, account_cr_id, amount::text, qty::text, template_rule_id, source_line_no, dr_counterparty_id, dr_item_id, dr_warehouse_id, cr_counterparty_id, cr_item_id, cr_warehouse_id'

function toGlEntry(e: Raw): CrmGlEntryRow {
  return {
    id: e.id as string,
    recorderId: e.recorder_id as string,
    lineNo: e.line_no as number,
    period: e.period as string,
    accountDrId: e.account_dr_id as string,
    accountCrId: e.account_cr_id as string,
    amount: e.amount as string,
    qty: e.qty as string | null,
    ruleId: e.template_rule_id as string,
    sourceLineNo: e.source_line_no as number | null,
    drCounterpartyId: e.dr_counterparty_id as string | null,
    drItemId: e.dr_item_id as string | null,
    drWarehouseId: e.dr_warehouse_id as string | null,
    crCounterpartyId: e.cr_counterparty_id as string | null,
    crItemId: e.cr_item_id as string | null,
    crWarehouseId: e.cr_warehouse_id as string | null,
  }
}

/** Строка книги с кодами счетов вместо id: вход для пересчёта хеша. */
function toStored(e: CrmGlEntryRow, codeById: ReadonlyMap<string, string>): StoredGlEntry {
  return {
    recorderId: e.recorderId,
    lineNo: e.lineNo,
    ruleId: e.ruleId,
    sourceLineNo: e.sourceLineNo,
    drCode: codeById.get(e.accountDrId) ?? '',
    crCode: codeById.get(e.accountCrId) ?? '',
    amount: e.amount,
    qty: e.qty,
    drCounterpartyId: e.drCounterpartyId,
    drItemId: e.drItemId,
    drWarehouseId: e.drWarehouseId,
    crCounterpartyId: e.crCounterpartyId,
    crItemId: e.crItemId,
    crWarehouseId: e.crWarehouseId,
  }
}

/** Движения проведённого документа, как они записаны в книге. */
export async function fetchDocumentMovements(
  orgId: string,
  docId: string,
  accounts: readonly CrmAccount[],
): Promise<Movement[]> {
  const rows = await listAll<Raw>('crm_gl_entries', orgId, GL_COLUMNS, (q) =>
    q.eq('recorder_id', docId).order('line_no'),
  )
  const codeById = new Map(accounts.map((a) => [a.id, a.code]))
  return movementsFromStored(rows.map((r) => toStored(toGlEntry(r), codeById)))
}

/** Проводки счёта расчётов (1210, 3310) по дату to включительно: вход для долгов по контрагентам. */
export async function fetchCounterpartyEntries(
  orgId: string,
  accountId: string,
  to: string,
): Promise<CounterpartyEntry[]> {
  const rows = await listAll<Raw>(
    'crm_gl_entries',
    orgId,
    'id, period, amount::text, account_dr_id, account_cr_id, dr_counterparty_id, cr_counterparty_id',
    (q) => q.or(`account_dr_id.eq.${accountId},account_cr_id.eq.${accountId}`).lte('period', to),
  )
  return rows.map((r) => ({
    period: r.period as string,
    amount: r.amount as string,
    accountDrId: r.account_dr_id as string,
    accountCrId: r.account_cr_id as string,
    drCounterpartyId: r.dr_counterparty_id as string | null,
    crCounterpartyId: r.cr_counterparty_id as string | null,
  }))
}

export interface StockBalance {
  accountCode: string
  itemId: string
  warehouseId: string
  qty: string
  amount: string
}

/** Остатки склада на сейчас по позициям (все склады). */
export async function fetchStockNow(orgId: string, itemIds: readonly string[]): Promise<StockBalance[]> {
  const out: StockBalance[] = []
  for (const ids of chunk([...new Set(itemIds)], IDS_PER_REQUEST)) {
    const rows = await fetchAllPages<Raw>(
      (from, to) =>
        supabase
          .rpc('crm_stock_balances', { p_org: orgId, p_item_ids: ids, p_exclude_recorder: null })
          .range(from, to) as unknown as PromiseLike<PageResult<Raw>>,
    )
    for (const b of rows) {
      out.push({
        accountCode: b.account_code as string,
        itemId: b.item_id as string,
        warehouseId: b.warehouse_id as string,
        qty: b.qty as string,
        amount: b.amount as string,
      })
    }
  }
  return out
}

/**
 * Записи книги по позициям документа от документов, проведённых раньше него: из них складывается
 * остаток «было» на момент проведения (lib/crm/docStock).
 */
export async function fetchStockBefore(
  orgId: string,
  itemIds: readonly string[],
  docId: string,
  postedAt: string,
): Promise<ItemEntry[]> {
  const byId = new Map<string, Raw>()
  for (const ids of chunk([...new Set(itemIds)], IDS_PER_REQUEST / 2)) {
    const list = ids.join(',')
    const rows = await listAll<Raw>(
      'crm_gl_entries',
      orgId,
      'id, recorder_id, qty::text, amount::text, dr_item_id, dr_warehouse_id, cr_item_id, cr_warehouse_id',
      (q) => q.or(`dr_item_id.in.(${list}),cr_item_id.in.(${list})`),
    )
    for (const r of rows) byId.set(r.id as string, r)
  }
  const wanted = new Set(itemIds)
  const entries: ItemEntry[] = [...byId.values()].map((r) => ({
    recorderId: r.recorder_id as string,
    qty: r.qty as string | null,
    amount: r.amount as string,
    // Сторона другой позиции этого документа не нужна: считаем только позиции документа
    drItemId: wanted.has(r.dr_item_id as string) ? (r.dr_item_id as string) : null,
    drWarehouseId: r.dr_warehouse_id as string | null,
    crItemId: wanted.has(r.cr_item_id as string) ? (r.cr_item_id as string) : null,
    crWarehouseId: r.cr_warehouse_id as string | null,
  }))
  const postedAtById = new Map<string, string>()
  const recorders = [...new Set(entries.map((e) => e.recorderId))].filter((id) => id !== docId)
  for (const ids of chunk(recorders, IDS_PER_REQUEST)) {
    const { data, error } = await crmFrom('crm_documents', orgId, 'id, posted_at').in('id', ids).eq('status', 'posted')
    if (error) fail(error)
    for (const d of (data ?? []) as unknown as Raw[]) {
      if (d.posted_at) postedAtById.set(d.id as string, d.posted_at as string)
    }
  }
  return entriesBefore(entries, postedAtById, docId, postedAt)
}

export interface PeriodLock {
  /** по эту дату включительно документы не проводятся и не меняются */
  lockDate: string
  setAt: string
  reason: string
}

export async function fetchPeriodLock(orgId: string): Promise<PeriodLock | null> {
  const { data, error } = await crmFrom('crm_period_locks', orgId, 'lock_date, set_at, reason').maybeSingle()
  if (error) fail(error)
  if (!data) return null
  const r = data as unknown as Raw
  return { lockDate: r.lock_date as string, setAt: r.set_at as string, reason: r.reason as string }
}

/** Блокировка до последнего изменения: «открыть месяц» возвращает ровно её. */
export async function fetchPreviousLock(orgId: string): Promise<{ current: string | null; previous: string | null } | null> {
  const { data, error } = await crmFrom('crm_period_lock_log', orgId, 'lock_date, previous_lock_date')
    .order('set_at', { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error) fail(error)
  if (!data) return null
  const r = data as unknown as Raw
  return { current: r.lock_date as string | null, previous: r.previous_lock_date as string | null }
}

/** Закрыть или открыть период (только владелец; права проверяет база). null снимает блокировку. */
export async function setPeriodLock(orgId: string, lockDate: string | null, reason: string): Promise<void> {
  const { error } = await supabase.rpc('crm_set_period_lock', { p_org: orgId, p_lock_date: lockDate, p_reason: reason })
  if (error) fail(error)
}

/** Движения счёта за период вместе с шапками документов. */
export async function fetchAccountEntries(
  orgId: string,
  accountId: string,
  from: string,
  to: string,
): Promise<{ entries: CrmGlEntryRow[]; docs: Map<string, CrmDocument> }> {
  const rows = await listAll<Raw>('crm_gl_entries', orgId, GL_COLUMNS, (q) =>
    q
      .or(`account_dr_id.eq.${accountId},account_cr_id.eq.${accountId}`)
      .gte('period', from)
      .lte('period', to)
      .order('period')
      .order('recorder_id')
      .order('line_no'),
  )
  const entries = rows.map(toGlEntry)
  const docs = new Map<string, CrmDocument>()
  for (const ids of chunk([...new Set(entries.map((e) => e.recorderId))], IDS_PER_REQUEST)) {
    const { data, error } = await crmFrom('crm_documents', orgId, DOC_COLUMNS).in('id', ids)
    if (error) fail(error)
    for (const d of (data ?? []) as unknown as Raw[]) docs.set(d.id as string, toDocument(d))
  }
  return { entries, docs }
}

const HASH_CHECK_DOCS = 200
const RECORDERS_PER_REQUEST = 50

/**
 * Восемь проверок «Книги сходятся». Хеши сверяются у последних 200 проведённых документов:
 * пересчитать всё в браузере на большой базе долго, остальное проверяет база.
 */
export async function fetchBooks(orgId: string, accounts: readonly CrmAccount[]): Promise<BooksCheckResult[]> {
  const { data, error } = await supabase.rpc('crm_books_check', { p_org: orgId })
  if (error) fail(error)
  const sql = fromSqlRows((data ?? []) as Parameters<typeof fromSqlRows>[0])

  const { data: docs, error: docsError } = await crmFrom('crm_documents', orgId, 'id, movements_hash')
    .eq('status', 'posted')
    .order('posted_at', { ascending: false })
    .order('id')
    .limit(HASH_CHECK_DOCS)
  if (docsError) fail(docsError)
  const posted = ((docs ?? []) as unknown as Raw[]).map((d) => ({
    id: d.id as string,
    movementsHash: d.movements_hash as string | null,
  }))

  const codeById = new Map(accounts.map((a) => [a.id, a.code]))
  const stored: StoredGlEntry[] = []
  for (const ids of chunk(posted.map((d) => d.id), RECORDERS_PER_REQUEST)) {
    const rows = await listAll<Raw>('crm_gl_entries', orgId, GL_COLUMNS, (q) => q.in('recorder_id', ids))
    stored.push(...rows.map((r) => toStored(toGlEntry(r), codeById)))
  }
  return [...sql, await verifyStoredHashes(posted, stored)]
}
