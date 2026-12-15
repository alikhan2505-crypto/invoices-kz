// Салон → CRM на настоящем Postgres: визит → черновик реализации услуги → проведение движком →
// «Книги сходятся». Плюс сама миграция salon_crm_link.sql (колонки и уникальности).

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import { booksVerdict, fromSqlRows, verifyStoredHashes } from '../../crm/booksCheck'
import { applyPosting, seedOrg } from '../../crm/db/fixtures'
import { asService, asUser, createCrmTestDb, readMigration, seedUser } from '../../crm/db/pgliteHarness'
import { buildPostings, toRpcMovements } from '../../crm/posting/buildPostings'
import { movementsFromStored, movementsHash, type StoredGlEntry } from '../../crm/posting/hash'
import type { AccountInfoMap, PostingLine } from '../../crm/types'
import { buildSaleDraft } from '../saleDraft'

const OWNER = '20000000-0000-4000-8000-0000000000f1'
const ORG = '20000000-0000-4000-8000-000000000001'
const CP = '20000000-0000-4000-8000-000000000301'
const ITEM = '20000000-0000-4000-8000-000000000201'
const BOOKING = '20000000-0000-4000-8000-000000000501'

let db: PGlite
let docId = ''

beforeAll(async () => {
  db = await createCrmTestDb()
  // salon_bookings живёт вне CRM-миграций: для связки хватает её id, сайта и статуса.
  await db.exec(`create table public.salon_bookings (
    id uuid primary key default gen_random_uuid(), site_id uuid references public.salon_sites(id), status text)`)
  await db.exec(readMigration('salon_crm_link.sql'))

  await seedUser(db, { id: OWNER, isAdmin: true, companyName: 'ИП Жемчужина' })
  await seedOrg(db, { id: ORG, name: 'ИП Жемчужина', ownerId: OWNER })
  await db.query('update public.crm_organizations set vat_payer = false where id = $1', [ORG])

  await asUser(db, OWNER, async (tx) => {
    await tx.query(
      `insert into public.crm_counterparties (id, org_id, kind, name, phone) values ($1, $2, 'person', 'Айгуль', '77011234567')`,
      [CP, ORG],
    )
    await tx.query(
      `insert into public.crm_items (id, org_id, kind, name, sale_price, vat_rate_code) values ($1, $2, 'service', 'Маникюр', 5000, 'novat')`,
      [ITEM, ORG],
    )
  })
})

afterAll(async () => {
  await db?.close()
})

describe('migration salon_crm_link', () => {
  it('a client is unique by phone inside one organization', async () => {
    await expect(
      asUser(db, OWNER, (tx) =>
        tx.query(`insert into public.crm_counterparties (org_id, kind, name, phone) values ($1, 'person', 'Другая Айгуль', '77011234567')`, [ORG])),
    ).rejects.toThrow(/duplicate key|unique/i)
  })

  it('rejects a malformed phone', async () => {
    await expect(
      asUser(db, OWNER, (tx) =>
        tx.query(`insert into public.crm_counterparties (org_id, kind, name, phone) values ($1, 'person', 'X', '+7 701')`, [ORG])),
    ).rejects.toThrow(/check/i)
  })

  it('a document can be linked to only one booking', async () => {
    const site = await db.query<{ id: string }>(`insert into public.salon_sites (slug) values ('zhemchuzhina') returning id`)
    await db.query(`insert into public.salon_bookings (id, site_id, status) values ($1, $2, 'completed')`, [BOOKING, site.rows[0].id])
    await db.query(`insert into public.salon_bookings (site_id, status) values ($1, 'completed')`, [site.rows[0].id])
    // Документ реализации появится в следующем тесте; здесь проверяем только форму уникальности
    const idx = await db.query<{ indexdef: string }>(
      `select indexdef from pg_indexes where indexname = 'salon_bookings_crm_document_uidx'`)
    expect(idx.rows[0].indexdef).toMatch(/UNIQUE/i)
  })
})

describe('visit → draft sale of a service → posted', () => {
  it('creates the draft through crm_save_draft with no warehouse, and a retry finds the same document', async () => {
    const draft = buildSaleDraft(
      'Жемчужина',
      { startsAt: '2026-12-15T10:00:00.000Z', serviceName: 'Маникюр', clientName: 'Айгуль', clientPhone: '+7 701 123 45 67', amount: '5000', source: 'ai_draft', masterName: null },
      { counterpartyId: CP, itemId: ITEM },
    )
    const save = () => asUser(db, OWNER, async (tx) => {
      const r = await tx.query<{ r: { result: string; id: string; version: number } }>(
        'select public.crm_save_draft($1, null, $2::jsonb, $3::jsonb) as r',
        [BOOKING, JSON.stringify({ org_id: ORG, ...draft.header }), JSON.stringify(draft.lines)],
      )
      return r.rows[0].r
    })
    const first = await save()
    expect(first.result).toBe('saved')
    docId = first.id
    expect(docId).toBe(BOOKING)

    const again = await save()
    expect(again.result).toBe('exists')
    expect(again.id).toBe(docId)

    const doc = await asUser(db, OWNER, (tx) =>
      tx.query<{ status: string; amount: string; number: string | null }>(
        'select status, amount::text as amount, number from public.crm_documents where id = $1', [docId]))
    expect(doc.rows[0]).toMatchObject({ status: 'draft' })
  })

  it('the engine posts it: Dr 1210 / Cr 6010, no cost, books agree', async () => {
    const accounts = await asUser(db, OWNER, (tx) => tx.query<{ code: string; is_quantitative: boolean; is_technical: boolean; subconto: string[] }>(
      `select a.code, a.is_quantitative, a.is_technical,
              coalesce(array_agg(s.kind order by s.sort) filter (where s.kind is not null), '{}') as subconto
       from public.crm_accounts a left join public.crm_account_subconto s on s.account_id = a.id
       where a.org_id = $1 group by a.id`, [ORG]))
    const info: AccountInfoMap = {}
    for (const a of accounts.rows) {
      info[a.code] = { code: a.code, subconto: a.subconto as never, isQuantitative: a.is_quantitative, isTechnical: a.is_technical }
    }

    const rows = await asService(db, (tx) => tx.query<Record<string, string | number | null>>(
      `select line_no, item_id, qty::text as qty, price::text as price, amount::text as amount, vat_rate_code, vat_amount::text as vat_amount
       from public.crm_document_lines where document_id = $1 order by line_no`, [docId]))
    const lines = rows.rows.map((l): PostingLine => ({
      lineNo: Number(l.line_no), itemId: String(l.item_id), itemKind: 'service', stockAccountCode: '1330',
      accountCode: null, side: null, counterpartyId: null, qty: String(l.qty), price: String(l.price),
      amount: String(l.amount), vatRateCode: l.vat_rate_code as PostingLine['vatRateCode'], vatAmount: String(l.vat_amount),
    }))
    const doc = { id: docId, docType: 'sale' as const, counterpartyId: CP, warehouseId: null, vatMode: 'none' as const }
    const result = buildPostings(doc, lines, { accounts: info, valuation: {} })
    if (!result.ok) throw new Error(JSON.stringify(result.issues))
    expect(result.movements.map((m) => [m.ruleId, m.dr, m.cr, m.amount])).toEqual([['sale.v1.revenue_net', '1210', '6010', '5000.00']])

    const hash = await movementsHash(result.movements)
    const posted = await applyPosting(db, { docId, movements: toRpcMovements(result.movements), hash, actor: OWNER })
    expect(posted).toMatchObject({ result: 'posted', status: 'posted', movements_hash: hash })

    const gl = await asUser(db, OWNER, (tx) => tx.query<Record<string, string | number | null>>(
      `select e.recorder_id, e.line_no, e.template_rule_id, e.source_line_no, d.code as dr, c.code as cr,
              e.amount::text as amount, e.qty::text as qty,
              e.dr_counterparty_id, e.dr_item_id, e.dr_warehouse_id, e.cr_counterparty_id, e.cr_item_id, e.cr_warehouse_id
       from public.crm_gl_entries e
       join public.crm_accounts d on d.id = e.account_dr_id
       join public.crm_accounts c on c.id = e.account_cr_id
       where e.org_id = $1`, [ORG]))
    const text = (v: string | number | null) => (v === null ? null : String(v))
    const stored: StoredGlEntry[] = gl.rows.map((e) => ({
      recorderId: String(e.recorder_id), lineNo: Number(e.line_no), ruleId: String(e.template_rule_id),
      sourceLineNo: e.source_line_no === null ? null : Number(e.source_line_no), drCode: String(e.dr), crCode: String(e.cr),
      amount: String(e.amount), qty: text(e.qty),
      drCounterpartyId: text(e.dr_counterparty_id), drItemId: text(e.dr_item_id), drWarehouseId: text(e.dr_warehouse_id),
      crCounterpartyId: text(e.cr_counterparty_id), crItemId: text(e.cr_item_id), crWarehouseId: text(e.cr_warehouse_id),
    }))
    expect(stored).toHaveLength(1)
    expect(movementsFromStored(stored)).toBeTruthy()

    const sql = await asUser(db, OWNER, (tx) => tx.query<{ check_id: string; ok: boolean; problem_count: number; sample: unknown }>(
      'select * from public.crm_books_check($1)', [ORG]))
    const verdict = booksVerdict([...fromSqlRows(sql.rows), await verifyStoredHashes([{ id: docId, movementsHash: hash }], stored)])
    expect(verdict).toEqual({ ok: true, failed: [] })
  })

  it('a booking can be linked to the posted document, and only one booking per document', async () => {
    await db.query('update public.salon_bookings set crm_document_id = $1 where id = $2', [docId, BOOKING])
    await expect(
      db.query(`update public.salon_bookings set crm_document_id = $1 where id <> $2`, [docId, BOOKING]),
    ).rejects.toThrow(/duplicate key|unique/i)
  })
})
