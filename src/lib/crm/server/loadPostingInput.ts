// src/lib/crm/server/loadPostingInput.ts
// Всё, что нужно движку проводок, из базы: сервер считает проводки по своим данным, а не по
// присланным клиентом. Суммы читаются текстом (::text), чтобы numeric не превратился в float.

import type { SupabaseClient } from '@supabase/supabase-js'
import { chunk, fetchAllPages, type PageResult } from '../paging'
import { valuationFromBalances } from '../posting/buildPostings'
import type {
  AccountInfoMap,
  CrmDocType,
  ItemKind,
  PostingContext,
  PostingDoc,
  PostingLine,
  StockAccountCode,
  StockBalance,
  SubcontoKind,
  VatMode,
  VatRateCode,
} from '../types'

export interface PostingInput {
  orgId: string
  status: 'draft' | 'posted' | 'marked_deleted'
  version: number
  movementsHash: string | null
  doc: PostingDoc
  lines: PostingLine[]
  ctx: PostingContext
  /** Остатки, по которым считается себестоимость; null у документов без неё. */
  stock: StockBalance[] | null
}

interface LineRow {
  line_no: number
  item_id: string | null
  account_id: string | null
  side: 'dr' | 'cr' | null
  counterparty_id: string | null
  qty: string | null
  price: string | null
  amount: string
  vat_rate_code: VatRateCode
  vat_amount: string
}

const ITEMS_PER_REQUEST = 100

export async function loadPostingInput(admin: SupabaseClient, docId: string): Promise<PostingInput | null> {
  const { data: d, error } = await admin
    .from('crm_documents')
    .select('id, org_id, doc_type, counterparty_id, warehouse_id, vat_mode, status, version, movements_hash')
    .eq('id', docId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  if (!d) return null
  const orgId = d.org_id as string

  const rows = await fetchAllPages<LineRow>(
    (from, to) =>
      admin
        .from('crm_document_lines')
        .select('line_no, item_id, account_id, side, counterparty_id, qty::text, price::text, amount::text, vat_rate_code, vat_amount::text')
        .eq('org_id', orgId)
        .eq('document_id', docId)
        .order('line_no')
        .range(from, to) as unknown as PromiseLike<PageResult<LineRow>>,
  )

  const itemIds = [...new Set(rows.map((r) => r.item_id).filter((x): x is string => x !== null))]
  const items = new Map<string, { kind: ItemKind; stock: StockAccountCode }>()
  for (const ids of chunk(itemIds, ITEMS_PER_REQUEST)) {
    const { data, error: e } = await admin
      .from('crm_items')
      .select('id, kind, stock_account_code')
      .eq('org_id', orgId)
      .in('id', ids)
    if (e) throw new Error(e.message)
    for (const i of data ?? []) {
      items.set(i.id as string, { kind: i.kind as ItemKind, stock: i.stock_account_code as StockAccountCode })
    }
  }

  const { accounts, codeById } = await loadAccounts(admin, orgId)
  const { data: org, error: orgError } = await admin
    .from('crm_organizations')
    .select('vat_payer')
    .eq('id', orgId)
    .single()
  if (orgError) throw new Error(orgError.message)

  const balances: StockBalance[] = []
  for (const ids of chunk(itemIds, ITEMS_PER_REQUEST)) {
    const part = await fetchAllPages<{
      account_code: string
      item_id: string
      warehouse_id: string
      qty: string
      amount: string
    }>(
      (from, to) =>
        admin
          .rpc('crm_stock_balances', { p_org: orgId, p_item_ids: ids, p_exclude_recorder: docId })
          .range(from, to) as unknown as PromiseLike<
          PageResult<{ account_code: string; item_id: string; warehouse_id: string; qty: string; amount: string }>
        >,
    )
    for (const b of part) {
      balances.push({
        accountCode: b.account_code,
        itemId: b.item_id,
        warehouseId: b.warehouse_id,
        qty: b.qty,
        amount: b.amount,
      })
    }
  }

  return {
    orgId,
    status: d.status,
    version: d.version,
    movementsHash: d.movements_hash,
    doc: {
      id: d.id,
      docType: d.doc_type as CrmDocType,
      counterpartyId: d.counterparty_id,
      warehouseId: d.warehouse_id,
      vatMode: d.vat_mode as VatMode,
    },
    lines: rows.map((r) => {
      const item = r.item_id ? items.get(r.item_id) : undefined
      return {
        lineNo: r.line_no,
        itemId: r.item_id,
        itemKind: item?.kind ?? null,
        stockAccountCode: item?.stock ?? null,
        accountCode: r.account_id ? codeById.get(r.account_id) ?? null : null,
        side: r.side,
        counterpartyId: r.counterparty_id,
        qty: r.qty,
        price: r.price,
        amount: r.amount,
        vatRateCode: r.vat_rate_code,
        vatAmount: r.vat_amount,
      }
    }),
    ctx: { accounts, valuation: valuationFromBalances(balances), orgVatPayer: org.vat_payer === true },
    stock: d.doc_type === 'sale' ? balances : null,
  }
}

async function loadAccounts(
  admin: SupabaseClient,
  orgId: string,
): Promise<{ accounts: AccountInfoMap; codeById: Map<string, string> }> {
  const accountRows = await fetchAllPages<{ id: string; code: string; is_quantitative: boolean; is_technical: boolean }>(
    (from, to) =>
      admin
        .from('crm_accounts')
        .select('id, code, is_quantitative, is_technical')
        .eq('org_id', orgId)
        .order('id')
        .range(from, to),
  )
  const subconto = await fetchAllPages<{ account_id: string; kind: SubcontoKind }>(
    (from, to) =>
      admin
        .from('crm_account_subconto')
        .select('account_id, kind')
        .eq('org_id', orgId)
        .order('account_id')
        .order('kind')
        .range(from, to),
  )
  const kinds = new Map<string, SubcontoKind[]>()
  for (const s of subconto) kinds.set(s.account_id, [...(kinds.get(s.account_id) ?? []), s.kind])

  const accounts: AccountInfoMap = {}
  const codeById = new Map<string, string>()
  for (const a of accountRows) {
    codeById.set(a.id, a.code)
    accounts[a.code] = {
      code: a.code,
      subconto: kinds.get(a.id) ?? [],
      isQuantitative: a.is_quantitative,
      isTechnical: a.is_technical,
    }
  }
  return { accounts, codeById }
}
