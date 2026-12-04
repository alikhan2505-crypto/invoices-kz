// Сквозной эталон этапа 1а: те же шаги, что делает человек и сервер, на настоящем Postgres.
// Строки формы → crm_save_draft от имени владельца (RLS) → движок → crm_apply_posting служебной
// ролью → чтение книги владельцем → хеш, ОСВ и «Книги сходятся». Здесь же ловится расхождение
// двух копий эталона (posting/golden1a.ts и db/fixtures.ts) и плана счетов в SQL с движком.

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { booksVerdict, fromSqlRows, verifyStoredHashes } from './booksCheck'
import { buildDraftLines, rowsFromLines } from './client/draft'
import type { CrmAccount, CrmDocumentLine, CrmItem } from './client/types'
import { accountInfoMap } from './client/useCrm'
import { GOLDEN, applyPosting, goldenMovementsSql, seedOrg } from './db/fixtures'
import { asService, asUser, createCrmTestDb, seedUser } from './db/pgliteHarness'
import { buildOsv, deskKpis, type OsvRawRow } from './osv'
import { buildPostings, toRpcMovements, valuationFromBalances } from './posting/buildPostings'
import {
  GOLDEN_ACCOUNTS, GOLDEN_BALANCES_AFTER, GOLDEN_COUNTERPARTIES, GOLDEN_DOCS, GOLDEN_HASHES,
  GOLDEN_IDS as G, GOLDEN_ITEMS, GOLDEN_MOVEMENTS, GOLDEN_OSV_NOV_2026,
} from './posting/golden1a'
import { movementsFromStored, movementsHash, type StoredGlEntry } from './posting/hash'
import type { PostingLine, StockBalance } from './types'

const OWNER = GOLDEN.OWNER

let db: PGlite
let accounts: CrmAccount[]
let items: Map<string, CrmItem>
/** id эталонного документа → id и период документа, созданного через crm_save_draft */
const created = new Map<string, { id: string; period: string; status: string; hash: string | null }>()

async function readStored(): Promise<StoredGlEntry[]> {
  const r = await asUser(db, OWNER, (tx) => tx.query<Record<string, string | number | null>>(
    `select e.recorder_id, e.line_no, e.template_rule_id, e.source_line_no, d.code as dr, c.code as cr,
            e.amount::text as amount, e.qty::text as qty,
            e.dr_counterparty_id, e.dr_item_id, e.dr_warehouse_id,
            e.cr_counterparty_id, e.cr_item_id, e.cr_warehouse_id
     from public.crm_gl_entries e
     join public.crm_accounts d on d.id = e.account_dr_id
     join public.crm_accounts c on c.id = e.account_cr_id
     where e.org_id = $1`,
    [G.ORG],
  ))
  const text = (v: string | number | null) => (v === null ? null : String(v))
  return r.rows.map((e) => ({
    recorderId: String(e.recorder_id),
    lineNo: Number(e.line_no),
    ruleId: String(e.template_rule_id),
    sourceLineNo: e.source_line_no === null ? null : Number(e.source_line_no),
    drCode: String(e.dr),
    crCode: String(e.cr),
    amount: String(e.amount),
    qty: text(e.qty),
    drCounterpartyId: text(e.dr_counterparty_id),
    drItemId: text(e.dr_item_id),
    drWarehouseId: text(e.dr_warehouse_id),
    crCounterpartyId: text(e.cr_counterparty_id),
    crItemId: text(e.cr_item_id),
    crWarehouseId: text(e.cr_warehouse_id),
  }))
}

beforeAll(async () => {
  db = await createCrmTestDb()
  await seedUser(db, { id: OWNER, isAdmin: true, companyName: 'Сарыарқа Бетон' })
  await seedOrg(db, { id: G.ORG, name: 'ТОО «Сарыарқа Бетон»', ownerId: OWNER, warehouseId: G.WH })

  // Справочники заводит сам владелец: те же права, что у экранов
  await asUser(db, OWNER, async (tx) => {
    for (const c of GOLDEN_COUNTERPARTIES) {
      await tx.query(
        `insert into public.crm_counterparties (id, org_id, kind, name, bin_iin) values ($1, $2, 'legal', $3, $4)`,
        [c.id, G.ORG, c.name, c.binIin],
      )
    }
    for (const i of GOLDEN_ITEMS) {
      await tx.query(
        `insert into public.crm_items (id, org_id, kind, name, unit_id, stock_account_code, vat_rate_code)
         select $1, $2, $3, $4, u.id, $5, $6 from public.crm_units u where u.org_id = $2 and u.code = $7`,
        [i.id, G.ORG, i.kind, i.name, i.stockAccountCode, i.vatRateCode, i.unitCode],
      )
    }
  })

  const rows = await asUser(db, OWNER, (tx) => tx.query<{
    id: string; code: string; name_ru: string; name_kk: string; name_en: string; kind: CrmAccount['kind']
    is_quantitative: boolean; is_technical: boolean; subconto: CrmAccount['subconto']
  }>(
    `select a.id, a.code, a.name_ru, a.name_kk, a.name_en, a.kind, a.is_quantitative, a.is_technical,
            coalesce(array_agg(s.kind order by s.sort) filter (where s.kind is not null), '{}') as subconto
     from public.crm_accounts a
     left join public.crm_account_subconto s on s.account_id = a.id
     where a.org_id = $1 group by a.id`,
    [G.ORG],
  ))
  accounts = rows.rows.map((a) => ({
    id: a.id, code: a.code, nameRu: a.name_ru, nameKk: a.name_kk, nameEn: a.name_en, kind: a.kind,
    isQuantitative: a.is_quantitative, isTechnical: a.is_technical, subconto: a.subconto,
  }))
  const itemRows = await asUser(db, OWNER, (tx) => tx.query<{ id: string; unit_id: string }>(
    'select id, unit_id from public.crm_items where org_id = $1', [G.ORG],
  ))
  items = new Map(GOLDEN_ITEMS.map((i) => [i.id, {
    id: i.id, kind: i.kind, name: i.name, sku: null,
    unitId: itemRows.rows.find((r) => r.id === i.id)!.unit_id,
    stockAccountCode: i.stockAccountCode, vatRateCode: i.vatRateCode,
  }]))
})

afterAll(async () => {
  await db?.close()
})

describe('golden flow: form, draft, engine, ledger', () => {
  it('the two copies of the golden data agree', () => {
    for (const key of ['ORG', 'WH', 'ITEM_M300', 'ITEM_CEMENT', 'CP_ALATAU', 'CP_CEMENT', 'DOC_OB', 'DOC_RECEIPT', 'DOC_SALE'] as const) {
      expect(GOLDEN[key]).toBe(G[key])
    }
    const sql = goldenMovementsSql()
    const strip = (m: readonly { content: string }[]) => m.map((x) => ({ ...x, content: '' }))
    expect(strip(toRpcMovements(GOLDEN_MOVEMENTS[G.DOC_OB]))).toEqual(sql.ob)
    expect(strip(toRpcMovements(GOLDEN_MOVEMENTS[G.DOC_RECEIPT]))).toEqual(sql.receipt)
    expect(strip(toRpcMovements(GOLDEN_MOVEMENTS[G.DOC_SALE]))).toEqual(sql.sale)
  })

  it('the chart of accounts seeded by SQL is the one the engine was tested with', () => {
    const fromDb = accountInfoMap(accounts)
    expect(Object.keys(fromDb).sort()).toEqual(Object.keys(GOLDEN_ACCOUNTS).sort())
    for (const [code, info] of Object.entries(GOLDEN_ACCOUNTS)) expect(fromDb[code], code).toEqual(info)
  })

  it('every document goes from the form to the ledger with the golden hash', async () => {
    const idByCode = new Map(accounts.map((a) => [a.code, a.id]))
    const codeById = new Map(accounts.map((a) => [a.id, a.code]))

    for (const golden of GOLDEN_DOCS) {
      // 1. То, что набрано в форме
      const typed: CrmDocumentLine[] = golden.lines.map((l) => ({
        lineNo: l.lineNo, itemId: l.itemId, unitId: null,
        accountId: l.accountCode ? idByCode.get(l.accountCode)! : null,
        side: l.side, counterpartyId: l.counterpartyId, qty: l.qty, price: l.price,
        amount: l.amount, vatRateCode: l.vatRateCode, vatAmount: l.vatAmount,
      }))
      const form = rowsFromLines(typed, 'ru')
      const draft = buildDraftLines(golden.doc.docType, golden.doc.vatMode, form.itemRows, form.accountRows, {
        items, accounts: new Map(accounts.map((a) => [a.id, a])),
      }, 'ru')
      expect(draft.problems.size).toBe(0)

      // 2. Черновик сохраняет владелец одной транзакцией
      const saved = await asUser(db, OWNER, async (tx) => {
        const r = await tx.query<{ r: { result: string; id: string; version: number } }>(
          'select public.crm_save_draft(null, null, $1::jsonb, $2::jsonb) as r',
          [
            JSON.stringify({
              org_id: G.ORG, doc_type: golden.doc.docType, doc_date: golden.docDate,
              counterparty_id: golden.doc.counterpartyId, warehouse_id: golden.doc.warehouseId,
              vat_mode: golden.doc.vatMode, comment: null,
            }),
            JSON.stringify(draft.lines.map((l) => ({
              line_no: l.lineNo, tab: l.itemId === null ? 'accounts' : 'goods', item_id: l.itemId,
              unit_id: l.unitId, account_id: l.accountId, side: l.side, counterparty_id: l.counterpartyId,
              qty: l.qty, price: l.price, amount: l.amount, vat_rate_code: l.vatRateCode, vat_amount: l.vatAmount,
            }))),
          ],
        )
        return r.rows[0].r
      })
      expect(saved.result).toBe('saved')

      // 3. Сервер читает документ из базы и собирает проводки сам
      const { lines, balances } = await asService(db, async (tx) => {
        const l = await tx.query<Record<string, string | number | null>>(
          `select line_no, item_id, account_id, side, counterparty_id, qty::text as qty, price::text as price,
                  amount::text as amount, vat_rate_code, vat_amount::text as vat_amount
           from public.crm_document_lines where document_id = $1 order by line_no`,
          [saved.id],
        )
        const ids = [...new Set(l.rows.flatMap((x) => (x.item_id ? [String(x.item_id)] : [])))]
        const b = await tx.query<{ account_code: string; item_id: string; warehouse_id: string; qty: string; amount: string }>(
          'select * from public.crm_stock_balances($1, $2::uuid[], $3)', [G.ORG, ids, saved.id],
        )
        return { lines: l.rows, balances: b.rows }
      })
      const postingLines = lines.map((l): PostingLine => {
        const item = l.item_id ? items.get(String(l.item_id))! : null
        return {
          lineNo: Number(l.line_no), itemId: item ? item.id : null, itemKind: item ? item.kind : null,
          stockAccountCode: item ? item.stockAccountCode : null,
          accountCode: l.account_id ? codeById.get(String(l.account_id))! : null,
          side: l.side as PostingLine['side'],
          counterpartyId: l.counterparty_id === null ? null : String(l.counterparty_id),
          qty: l.qty === null ? null : String(l.qty), price: l.price === null ? null : String(l.price),
          amount: String(l.amount), vatRateCode: l.vat_rate_code as PostingLine['vatRateCode'],
          vatAmount: String(l.vat_amount),
        }
      })
      // Что браузер показал в панели, то сервер и прочитал
      expect(postingLines).toEqual(draft.posting)

      const result = buildPostings({ ...golden.doc, id: saved.id }, postingLines, {
        accounts: accountInfoMap(accounts),
        valuation: valuationFromBalances(balances.map((b): StockBalance => ({
          accountCode: b.account_code, itemId: b.item_id, warehouseId: b.warehouse_id, qty: b.qty, amount: b.amount,
        }))),
      })
      if (!result.ok) throw new Error(JSON.stringify(result.issues))
      expect(result.movements).toEqual(GOLDEN_MOVEMENTS[golden.doc.id])

      // 4. Проведение
      const hash = await movementsHash(result.movements)
      expect(hash).toBe(GOLDEN_HASHES[golden.doc.id])
      const posted = await applyPosting(db, {
        docId: saved.id, version: saved.version, movements: toRpcMovements(result.movements), hash, actor: OWNER,
      })
      expect(posted).toMatchObject({ result: 'posted', status: 'posted', movements_hash: hash })

      const doc = await asUser(db, OWNER, (tx) => tx.query<{ period: string; status: string; movements_hash: string | null }>(
        'select period::text as period, status, movements_hash from public.crm_documents where id = $1', [saved.id],
      ))
      created.set(golden.doc.id, {
        id: saved.id, period: doc.rows[0].period, status: doc.rows[0].status, hash: doc.rows[0].movements_hash,
      })
      expect(doc.rows[0].period).toBe(golden.period)
    }
  })

  it('hashes recomputed from the stored ledger equal the document hashes', async () => {
    const stored = await readStored()
    expect(stored).toHaveLength(9)
    for (const [goldenId, doc] of created) {
      const mine = stored.filter((e) => e.recorderId === doc.id)
      expect(await movementsHash(movementsFromStored(mine))).toBe(GOLDEN_HASHES[goldenId])
      expect(doc.hash).toBe(GOLDEN_HASHES[goldenId])
    }
  })

  it('the trial balance, the desk tiles and the stock are the golden ones', async () => {
    const { raw, balances } = await asUser(db, OWNER, async (tx) => ({
      raw: await tx.query<Record<string, string>>(
        `select * from public.crm_osv_raw($1, '2026-11-01', '2026-11-30')`, [G.ORG],
      ),
      balances: await tx.query<Record<string, string>>('select * from public.crm_stock_balances($1, null, null)', [G.ORG]),
    }))
    const osv = buildOsv(raw.rows.map((r): OsvRawRow => ({
      accountId: r.account_id, code: r.code, openingDr: r.opening_dr, openingCr: r.opening_cr,
      turnoverDr: r.turnover_dr, turnoverCr: r.turnover_cr,
    })))
    expect(osv.balanced).toBe(true)
    expect(osv.rows.map((r) => ({
      code: r.code, openingDr: r.openingDr, openingCr: r.openingCr, turnoverDr: r.turnoverDr,
      turnoverCr: r.turnoverCr, closingDr: r.closingDr, closingCr: r.closingCr,
    }))).toEqual(GOLDEN_OSV_NOV_2026.rows)
    expect(osv.totals).toEqual(GOLDEN_OSV_NOV_2026.totals)
    expect(deskKpis(osv)).toEqual({
      cash: '20000000.00', receivables: '6472800.00', payables: '3340800.00', inventory: '3996780.00',
      revenue: '5580000.00', cogs: '4467120.00', grossProfit: '1112880.00',
    })
    expect(valuationFromBalances(balances.rows.map((b) => ({
      accountCode: b.account_code, itemId: b.item_id, warehouseId: b.warehouse_id, qty: b.qty, amount: b.amount,
    })))).toEqual(GOLDEN_BALANCES_AFTER)
  })

  it('all eight checks pass, and a forged ledger row is caught', async () => {
    const verdict = async () => {
      const sql = await asUser(db, OWNER, (tx) => tx.query<{ check_id: string; ok: boolean; problem_count: number; sample: unknown }>(
        'select * from public.crm_books_check($1)', [G.ORG],
      ))
      const docs = [...created.values()].map((d) => ({ id: d.id, movementsHash: d.hash }))
      const results = [...fromSqlRows(sql.rows), await verifyStoredHashes(docs, await readStored())]
      expect(results).toHaveLength(8)
      return booksVerdict(results)
    }
    expect(await verdict()).toEqual({ ok: true, failed: [] })

    // Подмена суммы мимо всех защит: суперпользователь с выключенными триггерами. Обе стороны
    // проводки меняются вместе, поэтому баланс сходится, и выдаёт её только хеш.
    await db.exec(`
      begin;
      set local session_replication_role = replica;
      update public.crm_gl_entries set amount = amount + 1 where template_rule_id = 'sale.v1.revenue_net';
      commit;
    `)
    expect(await verdict()).toEqual({ ok: false, failed: ['hash_matches'] })
  })
})
