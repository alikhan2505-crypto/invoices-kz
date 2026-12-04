import { beforeEach, describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { PAGE_SIZE, fetchAllPages } from '../paging'
import { GOLDEN_ACCOUNTS, GOLDEN_HASHES, GOLDEN_IDS as G, GOLDEN_MOVEMENTS } from '../posting/golden1a'
import { toRpcMovements } from '../posting/buildPostings'
import { runPost, runUnpost } from './postDocument'

type Row = Record<string, unknown>

/** Поддельный служебный клиент: таблицы в памяти с eq/in/order/range, RPC по имени. */
function fakeAdmin(tables: Record<string, Row[]>, rpc: Record<string, (args: Row) => { data?: unknown; error?: { message: string } }>) {
  const calls: { name: string; args: Row }[] = []
  const query = (rows: Row[]) => {
    let out = [...rows]
    const api = {
      select: () => api,
      eq: (c: string, v: unknown) => { out = out.filter((r) => r[c] === v); return api },
      in: (c: string, v: unknown[]) => { out = out.filter((r) => v.includes(r[c])); return api },
      order: () => api,
      range: (a: number, b: number) => Promise.resolve({ data: out.slice(a, b + 1), error: null }),
      maybeSingle: () => Promise.resolve({ data: out[0] ?? null, error: null }),
      single: () => Promise.resolve({ data: out[0] ?? null, error: out[0] ? null : { message: 'no rows' } }),
      then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: out, error: null }).then(ok),
    }
    return api
  }
  const client = {
    from: (t: string) => {
      if (!tables[t]) throw new Error(`unexpected table ${t}`)
      return query(tables[t])
    },
    rpc: (name: string, args: Row) => {
      calls.push({ name, args })
      const r = rpc[name]?.(args) ?? { error: { message: `unexpected rpc ${name}` } }
      const res = { data: r.data ?? null, error: r.error ?? null }
      return {
        range: (a: number, b: number) =>
          Promise.resolve({ data: Array.isArray(res.data) ? res.data.slice(a, b + 1) : res.data, error: res.error }),
        then: (ok: (v: unknown) => unknown) => Promise.resolve(res).then(ok),
      }
    },
  }
  return { admin: client as unknown as SupabaseClient, calls }
}

const OWNER = 'user-owner'
const VIEWER = 'user-viewer'
const STRANGER = 'user-stranger'
const SALE_HASH = GOLDEN_HASHES[G.DOC_SALE]

let tables: Record<string, Row[]>
let posting: { data?: unknown; error?: { message: string } }
let stock: { qty: string; amount: string }

beforeEach(() => {
  posting = { data: { result: 'posted', version: 6, status: 'posted', movements_hash: SALE_HASH } }
  stock = { qty: '150.000', amount: '5583900.00' }
  tables = {
    crm_organizations: [{ id: G.ORG, vat_payer: true }],
    crm_documents: [{
      id: G.DOC_SALE, org_id: G.ORG, doc_type: 'sale', counterparty_id: G.CP_ALATAU, warehouse_id: G.WH,
      vat_mode: 'excl', status: 'draft', version: 5, movements_hash: null,
    }],
    crm_document_lines: [{
      org_id: G.ORG, document_id: G.DOC_SALE, line_no: 1, item_id: G.ITEM_M300, account_id: null, side: null,
      counterparty_id: null, qty: '120.000', price: '46500.0000', amount: '5580000.00', vat_rate_code: 'vat16',
      vat_amount: '892800.00',
    }],
    crm_items: [{ id: G.ITEM_M300, org_id: G.ORG, kind: 'product', stock_account_code: '1320' }],
    crm_accounts: Object.values(GOLDEN_ACCOUNTS).map((a) => ({
      id: `acc-${a.code}`, org_id: G.ORG, code: a.code, is_quantitative: a.isQuantitative, is_technical: a.isTechnical,
    })),
    crm_account_subconto: Object.values(GOLDEN_ACCOUNTS).flatMap((a) =>
      a.subconto.map((kind) => ({ org_id: G.ORG, account_id: `acc-${a.code}`, kind })),
    ),
    crm_org_members: [
      { org_id: G.ORG, user_id: OWNER, status: 'active', roles: ['owner'] },
      { org_id: G.ORG, user_id: VIEWER, status: 'active', roles: ['viewer', 'admin'] },
      { org_id: G.ORG, user_id: 'user-disabled', status: 'disabled', roles: ['owner'] },
    ],
  }
})

function setup(onApply: () => { data: unknown } | undefined = () => undefined) {
  return fakeAdmin(tables, {
    crm_stock_balances: () => ({
      data: [{ account_code: '1320', item_id: G.ITEM_M300, warehouse_id: G.WH, ...stock }],
    }),
    crm_apply_posting: () => onApply() ?? posting,
    crm_unpost: () => posting,
  })
}

const post = (admin: SupabaseClient, over: Partial<Parameters<typeof runPost>[1]> = {}) =>
  runPost({ admin }, { docId: G.DOC_SALE, userId: OWNER, expectedVersion: 5, clientHash: SALE_HASH, ...over })

describe('runPost', () => {
  it('posts what the engine builds from the database, not from the client', async () => {
    const { admin, calls } = setup()
    expect(await post(admin)).toEqual({
      status: 200,
      body: {
        result: 'posted', version: 6, movementsHash: SALE_HASH, matchesClient: true,
        movements: GOLDEN_MOVEMENTS[G.DOC_SALE],
      },
    })
    expect(calls.find((c) => c.name === 'crm_stock_balances')?.args).toEqual({
      p_org: G.ORG, p_item_ids: [G.ITEM_M300], p_exclude_recorder: G.DOC_SALE,
    })
    expect(calls.find((c) => c.name === 'crm_apply_posting')?.args).toEqual({
      p_doc_id: G.DOC_SALE, p_expected_version: 5,
      p_movements: toRpcMovements(GOLDEN_MOVEMENTS[G.DOC_SALE]),
      p_movements_hash: SALE_HASH, p_actor_user_id: OWNER, p_template_version: 'crm-v1-2026-11',
      p_stock: [{
        account_code: '1320', item_id: G.ITEM_M300, warehouse_id: G.WH, qty: '150.000', amount: '5583900.00',
      }],
    })
  })

  const staleStock = { data: { result: 'stale_stock', version: 5, status: 'draft', movements_hash: null } }

  it('recomputes the cost when the stock changed before the lock', async () => {
    let calls = 0
    const { admin, calls: rpc } = setup(() => {
      calls++
      if (calls > 1) return undefined
      // пока мы считали, кто-то провёл поступление: те же 150 м³, но дороже
      stock = { qty: '150.000', amount: '6000000.00' }
      return staleStock
    })
    const res = await post(admin)
    expect(res.status).toBe(200)
    // себестоимость 120 из 150 от 6 000 000, и хеш уже не тот, что видел человек
    const sent = rpc.filter((c) => c.name === 'crm_apply_posting').map((c) => c.args)
    expect(sent).toHaveLength(2)
    expect((sent[1].p_movements as { amount: string }[])[2].amount).toBe('4800000.00')
    expect(sent[1].p_stock).toEqual([
      { account_code: '1320', item_id: G.ITEM_M300, warehouse_id: G.WH, qty: '150.000', amount: '6000000.00' },
    ])
    expect(sent[1].p_movements_hash).not.toBe(SALE_HASH)
    expect(res.body.matchesClient).toBe(false)
  })

  it('gives up after three attempts instead of looping or posting an old cost', async () => {
    const { admin, calls: rpc } = setup(() => staleStock)
    expect(await post(admin)).toEqual({ status: 409, body: { error: 'stock_changed' } })
    expect(rpc.filter((c) => c.name === 'crm_apply_posting')).toHaveLength(3)
  })

  it('sends no balances for a receipt and refuses VAT in an organization that does not pay it', async () => {
    tables.crm_documents[0] = { ...tables.crm_documents[0], doc_type: 'receipt' }
    const receipt = setup()
    await post(receipt.admin)
    expect(receipt.calls.find((c) => c.name === 'crm_apply_posting')?.args.p_stock).toBeNull()

    tables.crm_organizations = [{ id: G.ORG, vat_payer: false }]
    const { admin, calls } = setup()
    expect(await post(admin)).toMatchObject({
      status: 422, body: { error: 'invalid_document', issues: [{ code: 'org_not_vat_payer', lineNo: null }] },
    })
    expect(calls.some((c) => c.name === 'crm_apply_posting')).toBe(false)
  })

  it('tells whether the client saw the same hash', async () => {
    expect((await post(setup().admin, { clientHash: 'f'.repeat(64) })).body.matchesClient).toBe(false)
    expect((await post(setup().admin, { clientHash: null })).body.matchesClient).toBeNull()
  })

  it('hides the document from strangers and disabled members, forbids other roles', async () => {
    for (const userId of [STRANGER, 'user-disabled']) {
      const { admin, calls } = setup()
      expect(await post(admin, { userId })).toEqual({ status: 404, body: { error: 'not_found' } })
      expect(calls.some((c) => c.name === 'crm_apply_posting')).toBe(false)
    }
    const { admin, calls } = setup()
    expect(await post(admin, { userId: VIEWER })).toEqual({ status: 403, body: { error: 'forbidden' } })
    expect(calls.some((c) => c.name === 'crm_apply_posting')).toBe(false)
    expect(await post(setup().admin, { docId: 'missing' })).toEqual({ status: 404, body: { error: 'not_found' } })
  })

  it('refuses a stale version before building postings', async () => {
    const { admin, calls } = setup()
    expect(await post(admin, { expectedVersion: 4 })).toEqual({
      status: 409, body: { error: 'stale', version: 5, status: 'draft', movementsHash: null },
    })
    expect(calls.some((c) => c.name === 'crm_apply_posting')).toBe(false)
  })

  it('a double click on an already posted document is unchanged; another hash is stale', async () => {
    tables.crm_documents[0] = { ...tables.crm_documents[0], status: 'posted', version: 6, movements_hash: SALE_HASH }
    expect(await post(setup().admin)).toMatchObject({ status: 200, body: { result: 'unchanged', version: 6, matchesClient: true } })
    expect((await post(setup().admin, { clientHash: 'f'.repeat(64) })).status).toBe(409)
    expect((await post(setup().admin, { clientHash: null })).status).toBe(409)
  })

  it('returns document issues as 422 and does not call the RPC', async () => {
    tables.crm_document_lines[0] = { ...tables.crm_document_lines[0], amount: '1.00' }
    const { admin, calls } = setup()
    expect(await post(admin)).toMatchObject({
      status: 422,
      body: { error: 'invalid_document', issues: [{ code: 'amount_mismatch', lineNo: 1 }, { code: 'vat_mismatch', lineNo: 1 }] },
    })
    expect(calls.some((c) => c.name === 'crm_apply_posting')).toBe(false)
  })

  it('maps RPC answers and errors', async () => {
    posting = { data: { result: 'stale', version: 9, status: 'posted', movements_hash: 'x' } }
    expect(await post(setup().admin)).toEqual({
      status: 409, body: { error: 'stale', version: 9, status: 'posted', movementsHash: 'x' },
    })
    posting = { error: { message: 'CRM_PERIOD_LOCKED: period is closed through 2026-11-30' } }
    expect(await post(setup().admin)).toEqual({ status: 423, body: { error: 'period_locked' } })
    posting = { error: { message: 'CRM_NEGATIVE_STOCK: account 1320' } }
    expect((await post(setup().admin)).status).toBe(422)
  })
})

describe('runUnpost', () => {
  const unpost = (admin: SupabaseClient, over: Partial<Parameters<typeof runUnpost>[1]> = {}) =>
    runUnpost({ admin }, { docId: G.DOC_SALE, userId: OWNER, expectedVersion: 5, ...over })

  it('unposts for owner and accountant only', async () => {
    posting = { data: { result: 'unposted', version: 6, status: 'draft', movements_hash: null } }
    const { admin, calls } = setup()
    expect(await unpost(admin)).toEqual({ status: 200, body: { result: 'unposted', version: 6, status: 'draft' } })
    expect(calls).toEqual([
      { name: 'crm_unpost', args: { p_doc_id: G.DOC_SALE, p_expected_version: 5, p_actor_user_id: OWNER } },
    ])
    expect((await unpost(setup().admin, { userId: VIEWER })).status).toBe(403)
    expect((await unpost(setup().admin, { userId: STRANGER })).status).toBe(404)
    expect((await unpost(setup().admin, { docId: 'missing' })).status).toBe(404)
  })

  it('maps stale and locked', async () => {
    posting = { data: { result: 'stale', version: 7, status: 'posted', movements_hash: 'x' } }
    expect((await unpost(setup().admin)).status).toBe(409)
    posting = { error: { message: 'CRM_PERIOD_LOCKED: closed' } }
    expect((await unpost(setup().admin)).status).toBe(423)
  })
})

describe('long documents', () => {
  it('reads every line, not only the first thousand', async () => {
    const line = tables.crm_document_lines[0]
    tables.crm_document_lines = Array.from({ length: PAGE_SIZE + 1 }, (_, i) => ({
      ...line, line_no: i + 1, qty: '0.001', price: '1000.0000', amount: '1.00', vat_amount: '0.16',
    }))
    const { admin, calls } = setup()
    await post(admin)
    const sent = calls.find((c) => c.name === 'crm_apply_posting')?.args.p_movements as unknown[]
    expect(sent).toHaveLength((PAGE_SIZE + 1) * 3)
  })

  it('fetchAllPages stops on a short page and throws on an error', async () => {
    const rows = [1, 2, 3, 4]
    const seen: number[][] = []
    const all = await fetchAllPages((from, to) => {
      seen.push([from, to])
      return Promise.resolve({ data: rows.slice(from, to + 1), error: null })
    }, 2)
    expect(all).toEqual(rows)
    expect(seen).toEqual([[0, 1], [2, 3], [4, 5]])
    await expect(fetchAllPages(() => Promise.resolve({ data: null, error: { message: 'boom' } }))).rejects.toThrow('boom')
  })
})
