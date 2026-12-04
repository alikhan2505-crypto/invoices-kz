// Приёмка этапа 1а, пункты 4 - 8: эталон, закрытый период, неизменность, идемпотентность, день по Алматы.
// У каждого блока своя организация, чтобы блокировки периода и остатки не мешали друг другу.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import {
  GOLDEN,
  HASH_A,
  HASH_B,
  HASH_C,
  accountId,
  addMember,
  applyPosting,
  applyPostingTx,
  docVersion,
  goldenMovementsSql,
  mv,
  seedGolden,
  seedOrg,
  stockSnapshot,
  unpost,
} from './fixtures'
import { asService, asUser, createCrmTestDb, expectCrmError, expectPgCode, seedUser, tid } from './pgliteHarness'

let db: PGlite

beforeAll(async () => {
  db = await createCrmTestDb()
}, 60_000)

afterAll(async () => {
  await db?.close()
})

interface W {
  org: string
  owner: string
  wh: string
  item: string
  cp: string
}

/** Организация с товаром на 1330 и контрагентом. */
async function world(base: number): Promise<W> {
  const w: W = { org: tid(base), owner: tid(base + 1), wh: tid(base + 2), item: tid(base + 3), cp: tid(base + 4) }
  await seedUser(db, { id: w.owner })
  await seedOrg(db, { id: w.org, name: `ТОО «Мир ${base}»`, ownerId: w.owner, warehouseId: w.wh })
  await db.query(`insert into public.crm_items (id, org_id, name) values ($1, $2, 'Товар')`, [w.item, w.org])
  await db.query(`insert into public.crm_counterparties (id, org_id, name) values ($1, $2, 'Контрагент')`, [
    w.cp,
    w.org,
  ])
  return w
}

async function newDoc(
  w: W,
  type: string,
  date = '2026-11-15T12:00:00+05:00',
  as: string | null = null,
): Promise<string> {
  const sql = `insert into public.crm_documents (org_id, doc_type, doc_date, counterparty_id, warehouse_id, vat_mode)
     values ($1, $2, $3, $4, $5, 'none') returning id`
  const args = [w.org, type, date, w.cp, w.wh]
  const r = as
    ? await asUser(db, as, (tx) => tx.query<{ id: string }>(sql, args))
    : await db.query<{ id: string }>(sql, args)
  return r.rows[0].id
}

function receiptMv(w: W, qty: string, amount: string) {
  return [
    mv({
      line_no: 1, rule_id: 'receipt.v1.goods_net', source_line_no: 1, dr: '1330', cr: '3310', amount, qty,
      dr_item_id: w.item, dr_warehouse_id: w.wh, cr_counterparty_id: w.cp,
    }),
  ]
}

function cogsMv(w: W, qty: string, amount: string) {
  return [
    mv({
      line_no: 1, rule_id: 'sale.v1.cogs', source_line_no: 1, dr: '7010', cr: '1330', amount, qty,
      cr_item_id: w.item, cr_warehouse_id: w.wh,
    }),
  ]
}

async function entries(docId: string) {
  const r = await db.query(
    `select line_no, amount::text as amount, qty::text as qty from public.crm_gl_entries
     where recorder_id = $1 order by line_no`,
    [docId],
  )
  return r.rows
}

async function doc(id: string) {
  const r = await db.query<{
    number: string
    period: string
    status: string
    version: number
    amount: string
    vat_amount: string
    created_by: string | null
    movements_hash: string | null
  }>(
    `select number, period::text as period, status, version, amount::text as amount, vat_amount::text as vat_amount,
            created_by, movements_hash
     from public.crm_documents where id = $1`,
    [id],
  )
  return r.rows[0]
}

async function lock(w: { org: string; owner: string }, date: string | null, reason: string) {
  await asUser(db, w.owner, (tx) => tx.query('select public.crm_set_period_lock($1, $2, $3)', [w.org, date, reason]))
}

describe('document numbers', () => {
  let w: W
  beforeAll(async () => {
    w = await world(10_100)
  })

  it('counts per document type and year of the period', async () => {
    expect((await doc(await newDoc(w, 'receipt'))).number).toBe('ПТ-00001')
    expect((await doc(await newDoc(w, 'receipt'))).number).toBe('ПТ-00002')
    expect((await doc(await newDoc(w, 'opening_balance'))).number).toBe('ВО-00001')
    expect((await doc(await newDoc(w, 'sale'))).number).toBe('РТ-00001')
    expect((await doc(await newDoc(w, 'transfer'))).number).toBe('ДОК-00001')
    expect((await doc(await newDoc(w, 'receipt', '2027-01-05T10:00:00+05:00'))).number).toBe('ПТ-00001')
  })

  it('two claims in one transaction do not collide, and long numbers are not truncated', async () => {
    await asUser(db, w.owner, async (tx) => {
      const a = await tx.query<{ n: string }>(`select public.crm_claim_number($1, 'writeoff', '2031-05-01') as n`, [w.org])
      const b = await tx.query<{ n: string }>(`select public.crm_claim_number($1, 'writeoff', '2031-05-01') as n`, [w.org])
      expect([a.rows[0].n, b.rows[0].n]).toEqual(['ДОК-00001', 'ДОК-00002'])
    })
    await db.query(
      `update public.crm_doc_sequences set next_no = 123456 where org_id = $1 and doc_type = 'writeoff' and year = 2031`,
      [w.org],
    )
    const r = await asUser(db, w.owner, (tx) =>
      tx.query<{ n: string }>(`select public.crm_claim_number($1, 'writeoff', '2031-05-01') as n`, [w.org]),
    )
    expect(r.rows[0].n).toBe('ДОК-123456')
  })

  it('ignores a client number and forbids changing it', async () => {
    const r = await asUser(db, w.owner, (tx) =>
      tx.query<{ id: string; number: string }>(
        `insert into public.crm_documents (org_id, doc_type, doc_date, number)
         values ($1, 'receipt', '2026-11-20T10:00:00+05:00', 'ПТ-99999') returning id, number`,
        [w.org],
      ),
    )
    expect(r.rows[0].number).toBe('ПТ-00003')
    await expectCrmError(
      asUser(db, w.owner, (tx) =>
        tx.query(`update public.crm_documents set number = 'X' where id = $1`, [r.rows[0].id]),
      ),
      'CRM_FORBIDDEN',
    )
  })

  it('gets a new number when the date moves to another year', async () => {
    const id = await newDoc(w, 'sale', '2026-12-31T10:00:00+05:00', w.owner)
    expect((await doc(id)).number).toBe('РТ-00002')
    await asUser(db, w.owner, (tx) =>
      tx.query(`update public.crm_documents set doc_date = '2027-01-01T10:00:00+05:00' where id = $1`, [id]),
    )
    expect((await doc(id)).number).toBe('РТ-00001')
  })

  it('viewer cannot claim a number', async () => {
    const viewer = tid(10_190)
    await seedUser(db, { id: viewer })
    await addMember(db, w.org, viewer, ['viewer'])
    await expectCrmError(
      asUser(db, viewer, (tx) => tx.query(`select public.crm_claim_number($1, 'receipt')`, [w.org])),
      'CRM_FORBIDDEN',
    )
  })
})

describe('period is always the Almaty day of doc_date (item 8)', () => {
  let w: W
  beforeAll(async () => {
    w = await world(10_200)
  })

  it('01:30 on 1 December in Almaty belongs to December', async () => {
    expect((await doc(await newDoc(w, 'receipt', '2026-11-30T20:30:00Z'))).period).toBe('2026-12-01')
    expect((await doc(await newDoc(w, 'receipt', '2026-11-30T18:59:59Z'))).period).toBe('2026-11-30')
    expect((await doc(await newDoc(w, 'receipt', '2026-11-01T00:00:00+05:00'))).period).toBe('2026-11-01')
  })

  it('a client period is ignored on insert and on update', async () => {
    const r = await asUser(db, w.owner, (tx) =>
      tx.query<{ id: string; period: string }>(
        `insert into public.crm_documents (org_id, doc_type, doc_date, period)
         values ($1, 'receipt', '2026-11-15T12:00:00+05:00', '2020-01-01') returning id, period::text as period`,
        [w.org],
      ),
    )
    expect(r.rows[0].period).toBe('2026-11-15')
    await asUser(db, w.owner, (tx) =>
      tx.query(`update public.crm_documents set period = '2026-12-05' where id = $1`, [r.rows[0].id]),
    )
    expect((await doc(r.rows[0].id)).period).toBe('2026-11-15')
  })
})

describe('forged header fields', () => {
  let w: W
  beforeAll(async () => {
    w = await world(10_300)
  })

  it('created_by, version and totals come from the database', async () => {
    const other = tid(10_390)
    await seedUser(db, { id: other })
    const r = await asUser(db, w.owner, (tx) =>
      tx.query<{ id: string }>(
        `insert into public.crm_documents (org_id, doc_type, created_by, amount, vat_amount, version)
         values ($1, 'receipt', $2, 999, 99, 77) returning id`,
        [w.org, other],
      ),
    )
    const id = r.rows[0].id
    expect(await doc(id)).toMatchObject({ created_by: w.owner, amount: '0.00', vat_amount: '0.00', version: 1 })

    await asUser(db, w.owner, (tx) =>
      tx.query('update public.crm_documents set amount = 999, version = 999 where id = $1', [id]),
    )
    expect(await doc(id)).toMatchObject({ amount: '0.00', version: 2 })

    await asUser(db, w.owner, (tx) =>
      tx.query(
        `insert into public.crm_document_lines (org_id, document_id, line_no, item_id, qty, price, amount, vat_rate_code, vat_amount)
         values ($1, $2, 1, $3, 2, 50, 100, 'vat16', 16)`,
        [w.org, id, w.item],
      ),
    )
    expect(await doc(id)).toMatchObject({ amount: '100.00', vat_amount: '16.00', version: 3 })
  })

  it('a user cannot insert a posted document even after setting the flag', async () => {
    await expectCrmError(
      asUser(db, w.owner, async (tx) => {
        await tx.query(`select set_config('crm.posting', 'on', true)`)
        await tx.query(`insert into public.crm_documents (org_id, doc_type, status) values ($1, 'receipt', 'posted')`, [
          w.org,
        ])
      }),
      'CRM_STATUS_PROTECTED',
    )
  })
})

describe('crm_save_draft', () => {
  let w: W
  let id = ''
  let version = 0

  beforeAll(async () => {
    w = await world(10_400)
  })

  function save(docId: string | null, expected: number | null, header: unknown, lines: unknown) {
    return asUser(db, w.owner, async (tx: Transaction) => {
      const r = await tx.query<{ r: { result: string; id: string; version: number } }>(
        'select public.crm_save_draft($1, $2, $3::jsonb, $4::jsonb) as r',
        [docId, expected, JSON.stringify(header), JSON.stringify(lines)],
      )
      return r.rows[0].r
    })
  }

  const line = (no: number, over: Record<string, unknown> = {}) => ({
    line_no: no, tab: 'goods', item_id: w.item, qty: '2.000', price: '50.0000', amount: '100.00',
    vat_rate_code: 'vat16', vat_amount: '16.00', ...over,
  })

  it('creates a document with lines and totals', async () => {
    const r = await save(
      null,
      null,
      { org_id: w.org, doc_type: 'receipt', doc_date: '2026-11-10T10:00:00+05:00', counterparty_id: w.cp, warehouse_id: w.wh, vat_mode: 'excl', status: 'posted', number: 'ХАК-1' },
      [line(1), line(2)],
    )
    expect(r.result).toBe('saved')
    id = r.id
    version = r.version
    expect(await doc(id)).toMatchObject({
      status: 'draft', amount: '200.00', vat_amount: '32.00', period: '2026-11-10', version, number: 'ПТ-00001',
    })
  })

  it('replaces lines and returns the final version', async () => {
    const r = await save(id, version, { comment: 'правка' }, [line(1, { amount: '70.00', vat_amount: '11.20' })])
    expect(r.result).toBe('saved')
    expect(r.version).toBeGreaterThan(version)
    version = r.version
    expect(await doc(id)).toMatchObject({ amount: '70.00', vat_amount: '11.20', version })
  })

  it('reports a stale version without changes', async () => {
    const r = await save(id, version - 1, { comment: 'поздно' }, [])
    expect(r).toMatchObject({ result: 'stale', id, version })
    expect(await doc(id)).toMatchObject({ amount: '70.00', version })
  })

  it('a bad line rolls everything back', async () => {
    await expectCrmError(save(id, version, { comment: 'x' }, [line(1), line(2, { qty: '0' })]), 'CRM_BAD_LINE: line 2')
    await expectCrmError(save(id, version, {}, [line(1, { qty: 'abc' })]), 'CRM_BAD_LINE')
    await expectCrmError(save(id, version, {}, [line(1), line(1)]), 'CRM_BAD_LINE: line 1')
    await expectCrmError(save(id, version, {}, [line(1, { item_id: null })]), 'CRM_BAD_LINE: line 1')
    await expectCrmError(save(id, version, {}, [line(1, { item_id: tid(1) })]), 'CRM_BAD_LINE: line 1')
    await expectCrmError(save(id, version, {}, [line(1, { amount: '1e20' })]), 'CRM_BAD_LINE: line 1')
    expect(await doc(id)).toMatchObject({ amount: '70.00', version })
    const n = await db.query('select line_no from public.crm_document_lines where document_id = $1', [id])
    expect(n.rows).toEqual([{ line_no: 1 }])
  })

  it('a repeated first save with the same id never creates a second document', async () => {
    const newId = tid(10_477)
    const header = {
      org_id: w.org, doc_type: 'receipt', doc_date: '2026-11-11T10:00:00+05:00', counterparty_id: w.cp,
      warehouse_id: w.wh, vat_mode: 'excl',
    }
    const count = async () =>
      (await db.query<{ n: number }>('select count(*)::int as n from public.crm_documents where org_id = $1', [w.org])).rows[0].n
    const before = await count()

    const first = await save(newId, null, header, [line(1), line(2)])
    expect(first).toMatchObject({ result: 'saved', id: newId })
    const { number } = await doc(newId)

    // ответ потерялся, форма повторяет: другой состав строк ничего не перезаписывает
    const again = await save(newId, null, header, [line(1, { amount: '1.00', vat_amount: '0.16' })])
    expect(again).toEqual({ result: 'exists', id: newId, version: first.version, pristine: true })
    expect(await count()).toBe(before + 1)
    expect(await doc(newId)).toMatchObject({ amount: '200.00', version: first.version, number })

    // форма продолжает с этой версии обычным сохранением, и документ уже не «нетронутый»
    const next = await save(newId, again.version, {}, [line(1)])
    expect(next.result).toBe('saved')
    expect(await save(newId, null, header, [])).toMatchObject({ result: 'exists', version: next.version, pristine: false })

    // следующий документ получает следующий номер: повторы номеров не тратят
    const after = await save(null, null, header, [])
    const tail = (n: string) => Number(n.split('-')[1])
    expect(tail((await doc(after.id)).number as string)).toBe(tail(number as string) + 1)
  })

  it('an id taken by another organization is neither opened nor revealed', async () => {
    const other = await world(10_450)
    const takenId = tid(10_478)
    await db.query(`insert into public.crm_documents (id, org_id, doc_type) values ($1, $2, 'receipt')`, [takenId, other.org])
    await expectPgCode(save(takenId, null, { org_id: w.org, doc_type: 'receipt' }, []), '23505')
  })

  it('refuses a posted document', async () => {
    const posted = await applyPosting(db, {
      docId: id, hash: HASH_A, actor: w.owner, movements: receiptMv(w, '2.000', '70.00'),
    })
    expect(posted.result).toBe('posted')
    await expectCrmError(save(id, posted.version, {}, []), 'CRM_DOC_IMMUTABLE')
  })
})

describe('golden example (item 4) and what protects it (items 5 - 7)', () => {
  const g = GOLDEN
  const m = goldenMovementsSql()

  beforeAll(async () => {
    await seedGolden(db)
  })

  it('posts three documents with exactly nine entries', async () => {
    for (const [docId, movements, hash] of [
      [g.DOC_OB, m.ob, HASH_A],
      [g.DOC_RECEIPT, m.receipt, HASH_B],
      [g.DOC_SALE, m.sale, HASH_C],
    ] as const) {
      const r = await applyPosting(db, { docId, movements, hash, actor: g.OWNER })
      expect(r).toMatchObject({ result: 'posted', status: 'posted', movements_hash: hash })
    }

    const r = await db.query(
      `select e.recorder_id, e.line_no, e.template_rule_id as rule_id, e.source_line_no, d.code as dr, c.code as cr,
              e.amount::text as amount, e.qty::text as qty, e.period::text as period,
              e.dr_counterparty_id, e.dr_item_id, e.dr_warehouse_id,
              e.cr_counterparty_id, e.cr_item_id, e.cr_warehouse_id
       from public.crm_gl_entries e
       join public.crm_accounts d on d.id = e.account_dr_id
       join public.crm_accounts c on c.id = e.account_cr_id
       where e.org_id = $1 order by e.recorder_id, e.line_no`,
      [g.ORG],
    )
    const expected = [
      ...m.ob.map((x) => ({ ...x, recorder_id: g.DOC_OB, period: '2026-11-01' })),
      ...m.receipt.map((x) => ({ ...x, recorder_id: g.DOC_RECEIPT, period: '2026-11-10' })),
      ...m.sale.map((x) => ({ ...x, recorder_id: g.DOC_SALE, period: '2026-11-27' })),
    ].map(({ content: _content, ...rest }) => rest)
    expect(r.rows).toEqual(expected)
  })

  it('gives the expected gross turnovers, zero 0000 and stock balances', async () => {
    await asUser(db, g.OWNER, async (tx) => {
      const osv = await tx.query<Record<string, string>>(
        `select code, opening_dr, opening_cr, turnover_dr, turnover_cr
         from public.crm_osv_raw($1, '2026-11-01', '2026-11-30')`,
        [g.ORG],
      )
      const row = (code: string, dr: string, cr: string) => ({
        code, opening_dr: '0.00', opening_cr: '0.00', turnover_dr: dr, turnover_cr: cr,
      })
      expect(osv.rows).toEqual([
        row('0000', '25583900.00', '25583900.00'),
        row('1030', '20000000.00', '0.00'),
        row('1210', '6472800.00', '0.00'),
        row('1310', '2880000.00', '0.00'),
        row('1320', '5583900.00', '4467120.00'),
        row('1420', '460800.00', '0.00'),
        row('3130', '0.00', '892800.00'),
        row('3310', '0.00', '3340800.00'),
        row('5010', '0.00', '500000.00'),
        row('5610', '0.00', '25083900.00'),
        row('6010', '0.00', '5580000.00'),
        row('7010', '4467120.00', '0.00'),
      ])

      const dec = await tx.query<Record<string, string>>(
        `select code, opening_dr, opening_cr, turnover_dr, turnover_cr
         from public.crm_osv_raw($1, '2026-12-01', '2026-12-31') where code = '1320'`,
        [g.ORG],
      )
      expect(dec.rows).toEqual([
        { code: '1320', opening_dr: '5583900.00', opening_cr: '4467120.00', turnover_dr: '0.00', turnover_cr: '0.00' },
      ])

      const stock = await tx.query('select * from public.crm_stock_balances($1)', [g.ORG])
      expect(stock.rows).toEqual([
        { account_code: '1310', item_id: g.ITEM_CEMENT, warehouse_id: g.WH, qty: '60.000', amount: '2880000.00' },
        { account_code: '1320', item_id: g.ITEM_M300, warehouse_id: g.WH, qty: '30.000', amount: '1116780.00' },
      ])
      const excl = await tx.query('select qty, amount from public.crm_stock_balances($1, $2, $3)', [
        g.ORG,
        [g.ITEM_M300],
        g.DOC_SALE,
      ])
      expect(excl.rows).toEqual([{ qty: '150.000', amount: '5583900.00' }])

      const books = await tx.query<{ check_id: string; ok: boolean; problem_count: number }>(
        'select check_id, ok, problem_count from public.crm_books_check($1)',
        [g.ORG],
      )
      expect(books.rows).toEqual(
        [
          'posted_have_entries', 'entries_belong_to_posted', 'entry_period_matches_doc', 'no_negative_stock',
          'subconto_filled', 'technical_0000_zero', 'posted_have_hash',
        ].map((check_id) => ({ check_id, ok: true, problem_count: 0 })),
      )
    })
  })

  it('item 7: same hash is unchanged, stale version with another hash is refused, fresh version reposts', async () => {
    const v = await docVersion(db, g.DOC_SALE)
    const before = await db.query('select id from public.crm_gl_entries where recorder_id = $1 order by line_no', [g.DOC_SALE])

    const again = await applyPosting(db, { docId: g.DOC_SALE, version: 1, movements: m.sale, hash: HASH_C, actor: g.OWNER })
    expect(again).toMatchObject({ result: 'unchanged', version: v })
    const after = await db.query('select id from public.crm_gl_entries where recorder_id = $1 order by line_no', [g.DOC_SALE])
    expect(after.rows).toEqual(before.rows)

    const stale = await applyPosting(db, { docId: g.DOC_SALE, version: v - 1, movements: m.sale, hash: 'e'.repeat(64), actor: g.OWNER })
    expect(stale).toMatchObject({ result: 'stale', version: v, movements_hash: HASH_C })

    const re = await applyPosting(db, { docId: g.DOC_SALE, movements: m.sale, hash: 'e'.repeat(64), actor: g.OWNER })
    expect(re).toMatchObject({ result: 'posted', version: v + 1, movements_hash: 'e'.repeat(64) })
    const back = await applyPosting(db, { docId: g.DOC_SALE, movements: m.sale, hash: HASH_C, actor: g.OWNER })
    expect(back.result).toBe('posted')
  })

  it('item 6: posted documents and posting fields are protected from users', async () => {
    const asOwner = (sql: string, args: unknown[]) => asUser(db, g.OWNER, (tx) => tx.query(sql, args))
    const draft = (
      await db.query<{ id: string }>(
        `insert into public.crm_documents (org_id, doc_type, doc_date, warehouse_id)
         values ($1, 'receipt', '2026-11-28T10:00:00+05:00', $2) returning id`,
        [g.ORG, g.WH],
      )
    ).rows[0].id
    await db.query(
      `insert into public.crm_document_lines (org_id, document_id, line_no, item_id, qty, price, amount)
       values ($1, $2, 1, $3, 1, 1, 1)`,
      [g.ORG, draft, g.ITEM_CEMENT],
    )

    await expectCrmError(asOwner(`update public.crm_documents set status = 'posted' where id = $1`, [draft]), 'CRM_STATUS_PROTECTED')
    await expectCrmError(
      asOwner('update public.crm_documents set movements_hash = $2 where id = $1', [draft, HASH_A]),
      'CRM_STATUS_PROTECTED',
    )
    await expectCrmError(
      asUser(db, g.OWNER, async (tx) => {
        await tx.query(`select set_config('crm.posting', 'on', true)`)
        await tx.query(`update public.crm_documents set status = 'posted' where id = $1`, [draft])
      }),
      'CRM_STATUS_PROTECTED',
    )
    await expectCrmError(asOwner(`update public.crm_documents set comment = 'x' where id = $1`, [g.DOC_SALE]), 'CRM_DOC_IMMUTABLE')
    await expectCrmError(asOwner(`update public.crm_documents set status = 'draft' where id = $1`, [g.DOC_SALE]), 'CRM_DOC_IMMUTABLE')
    await expectCrmError(asOwner('update public.crm_document_lines set amount = 1 where document_id = $1', [g.DOC_SALE]), 'CRM_DOC_IMMUTABLE')
    await expectCrmError(asOwner('delete from public.crm_document_lines where document_id = $1', [g.DOC_SALE]), 'CRM_DOC_IMMUTABLE')
    await expectCrmError(
      asOwner(
        `insert into public.crm_document_lines (org_id, document_id, line_no, item_id, qty, price, amount)
         values ($1, $2, 9, $3, 1, 1, 1)`,
        [g.ORG, g.DOC_SALE, g.ITEM_M300],
      ),
      'CRM_DOC_IMMUTABLE',
    )
    await expectCrmError(
      asOwner('update public.crm_document_lines set document_id = $2, line_no = 8 where document_id = $1', [g.DOC_SALE, draft]),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(
      asOwner('update public.crm_document_lines set document_id = $2, line_no = 8 where document_id = $1', [draft, g.DOC_SALE]),
      'CRM_FORBIDDEN',
    )
    await expectPgCode(asOwner('delete from public.crm_documents where id = $1', [draft]), '42501')
  })

  it('the posting flag does not leak out of the RPC', async () => {
    await expectCrmError(
      asService(db, async (tx) => {
        const v = await docVersion(tx, g.DOC_SALE)
        const r = await applyPostingTx(tx, { docId: g.DOC_SALE, version: v, movements: m.sale, hash: 'f'.repeat(64), actor: g.OWNER })
        expect(r.result).toBe('posted')
        await tx.query(`update public.crm_documents set status = 'draft' where id = $1`, [g.DOC_SALE])
      }),
      'CRM_DOC_IMMUTABLE',
    )
    // то же для раннего возврата «unchanged»
    await expectCrmError(
      asService(db, async (tx) => {
        const r = await applyPostingTx(tx, { docId: g.DOC_SALE, version: 1, movements: m.sale, hash: HASH_C, actor: g.OWNER })
        expect(r.result).toBe('unchanged')
        await tx.query(`update public.crm_documents set status = 'draft' where id = $1`, [g.DOC_SALE])
      }),
      'CRM_DOC_IMMUTABLE',
    )
  })

  it('entries cannot be updated even by a superuser, and a missing 0000 pair is reported', async () => {
    await expectCrmError(
      db.query('update public.crm_gl_entries set amount = 1 where recorder_id = $1', [g.DOC_SALE]),
      'CRM_GL_IMMUTABLE',
    )
    const draft = (
      await db.query<{ id: string }>(
        `insert into public.crm_documents (org_id, doc_type, doc_date) values ($1, 'manual_op', '2026-11-28T10:00:00+05:00') returning id`,
        [g.ORG],
      )
    ).rows[0].id
    const dr = await accountId(db, g.ORG, '1030')
    const cr = await accountId(db, g.ORG, '0000')
    await db.query(
      `insert into public.crm_gl_entries
         (org_id, recorder_id, line_no, period, account_dr_id, account_cr_id, amount, template_rule_id)
       values ($1, $2, 1, '2026-11-27', $3, $4, 5, 'orphan')`,
      [g.ORG, draft, dr, cr],
    )
    const books = await asUser(db, g.OWNER, (tx) =>
      tx.query<{ check_id: string }>('select check_id from public.crm_books_check($1) where not ok', [g.ORG]),
    )
    expect(books.rows.map((r) => r.check_id)).toEqual([
      'entries_belong_to_posted',
      'entry_period_matches_doc',
      'technical_0000_zero',
    ])
    await db.query('delete from public.crm_gl_entries where recorder_id = $1', [draft])
  })

  it('item 5: a closed period rejects every way around, even for a superuser', async () => {
    const before = await newDoc({ org: g.ORG, owner: g.OWNER, wh: g.WH, item: g.ITEM_M300, cp: g.CP_ALATAU }, 'receipt')
    const accountant = tid(10_590)
    await seedUser(db, { id: accountant })
    await addMember(db, g.ORG, accountant, ['accountant'])

    await expectCrmError(
      asUser(db, accountant, (tx) =>
        tx.query(`select public.crm_set_period_lock($1, '2026-11-30', 'закрыт ноябрь')`, [g.ORG]),
      ),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(lock({ org: g.ORG, owner: g.OWNER }, '2026-11-30', ' x '), 'CRM_LOCK_REASON_REQUIRED')
    await lock({ org: g.ORG, owner: g.OWNER }, '2026-11-30', 'закрыт ноябрь')

    await expectCrmError(unpost(db, { docId: g.DOC_SALE, actor: g.OWNER }), 'CRM_PERIOD_LOCKED')
    await expectCrmError(
      applyPosting(db, { docId: g.DOC_SALE, movements: m.sale, hash: 'e'.repeat(64), actor: g.OWNER }),
      'CRM_PERIOD_LOCKED',
    )
    await expectCrmError(
      asUser(db, g.OWNER, (tx) =>
        tx.query(
          `insert into public.crm_documents (org_id, doc_type, doc_date) values ($1, 'receipt', '2026-11-30T23:59:00+05:00')`,
          [g.ORG],
        ),
      ),
      'CRM_PERIOD_LOCKED',
    )
    await expectCrmError(
      asUser(db, g.OWNER, (tx) =>
        tx.query(`update public.crm_documents set doc_date = '2026-12-05T10:00:00+05:00' where id = $1`, [before]),
      ),
      'CRM_PERIOD_LOCKED',
    )
    await asUser(db, g.OWNER, (tx) =>
      tx.query(`update public.crm_documents set period = '2026-12-05' where id = $1`, [before]),
    )
    expect((await doc(before)).period).toBe('2026-11-15')
    await expectCrmError(
      applyPosting(db, { docId: before, movements: m.receipt, hash: HASH_A, actor: g.OWNER }),
      'CRM_PERIOD_LOCKED',
    )

    const count = async () =>
      (await db.query<{ n: number }>('select count(*)::int as n from public.crm_gl_entries where org_id = $1', [g.ORG])).rows[0].n
    expect(await count()).toBe(9)
    const del = (q: PGlite | Transaction) => q.query('delete from public.crm_gl_entries where recorder_id = $1', [g.DOC_OB])
    await expectCrmError(asService(db, del), 'CRM_PERIOD_LOCKED')
    await expectCrmError(del(db), 'CRM_PERIOD_LOCKED')
    const dr = await accountId(db, g.ORG, '1030')
    const cr = await accountId(db, g.ORG, '6010')
    await expectCrmError(
      db.query(
        `insert into public.crm_gl_entries
           (org_id, recorder_id, line_no, period, account_dr_id, account_cr_id, amount, template_rule_id)
         values ($1, $2, 50, '2026-11-30', $3, $4, 1, 'late')`,
        [g.ORG, g.DOC_SALE, dr, cr],
      ),
      'CRM_PERIOD_LOCKED',
    )
    await expectPgCode(asUser(db, g.OWNER, (tx) => tx.query('truncate public.crm_gl_entries')), '42501')
    await expectPgCode(asService(db, (tx) => tx.query('truncate public.crm_gl_entries')), '42501')
    await expectCrmError(db.query('truncate public.crm_gl_entries'), 'CRM_GL_IMMUTABLE')
    await expectCrmError(db.query('truncate public.crm_documents cascade'), 'CRM_FORBIDDEN')
    await expectCrmError(db.query('truncate public.crm_period_locks'), 'CRM_FORBIDDEN')
    expect(await count()).toBe(9)

    // декабрь открыт
    const dec = await newDoc({ org: g.ORG, owner: g.OWNER, wh: g.WH, item: g.ITEM_CEMENT, cp: g.CP_CEMENT }, 'receipt', '2026-12-01T00:00:00+05:00')
    expect((await doc(dec)).period).toBe('2026-12-01')

    // журнал блокировок только добавляется
    await expectCrmError(
      db.query(`update public.crm_period_lock_log set reason = 'x' where org_id = $1`, [g.ORG]),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(db.query('delete from public.crm_period_lock_log where org_id = $1', [g.ORG]), 'CRM_FORBIDDEN')

    await lock({ org: g.ORG, owner: g.OWNER }, null, 'ошибка в накладной')
    const log = await db.query(
      `select previous_lock_date::text as prev, lock_date::text as lock, reason, set_by
       from public.crm_period_lock_log where org_id = $1 order by set_at`,
      [g.ORG],
    )
    expect(log.rows).toEqual([
      { prev: null, lock: '2026-11-30', reason: 'закрыт ноябрь', set_by: g.OWNER },
      { prev: '2026-11-30', lock: null, reason: 'ошибка в накладной', set_by: g.OWNER },
    ])
    const un = await unpost(db, { docId: g.DOC_SALE, actor: g.OWNER })
    expect(un).toMatchObject({ result: 'unposted', status: 'draft', movements_hash: null })
    expect(await entries(g.DOC_SALE)).toEqual([])
  })
})

describe('stock protection', () => {
  let w: W
  beforeAll(async () => {
    w = await world(10_600)
  })

  it('rejects overselling, unposting and reposting that would break the balance', async () => {
    const receipt = await newDoc(w, 'receipt')
    const sale = await newDoc(w, 'sale')
    await applyPosting(db, { docId: receipt, movements: receiptMv(w, '10.000', '1000.00'), hash: HASH_A, actor: w.owner })

    await expectCrmError(
      applyPosting(db, { docId: sale, movements: cogsMv(w, '11.000', '1000.00'), hash: HASH_B, actor: w.owner }),
      'CRM_NEGATIVE_STOCK',
    )
    expect(await entries(sale)).toEqual([])
    expect((await doc(sale)).status).toBe('draft')

    // всё количество ушло, а сумма осталась
    await expectCrmError(
      applyPosting(db, { docId: sale, movements: cogsMv(w, '10.000', '999.99'), hash: HASH_B, actor: w.owner }),
      'CRM_NEGATIVE_STOCK',
    )
    await applyPosting(db, { docId: sale, movements: cogsMv(w, '6.000', '600.00'), hash: HASH_B, actor: w.owner })

    await expectCrmError(unpost(db, { docId: receipt, actor: w.owner }), 'CRM_NEGATIVE_STOCK')
    expect(await entries(receipt)).toEqual([{ line_no: 1, amount: '1000.00', qty: '10.000' }])

    // перепроведение поступления без проданной позиции
    await expectCrmError(
      applyPosting(db, {
        docId: receipt,
        hash: HASH_C,
        actor: w.owner,
        movements: [mv({ line_no: 1, rule_id: 'x', dr: '7210', cr: '3310', amount: '5.00', cr_counterparty_id: w.cp })],
      }),
      'CRM_NEGATIVE_STOCK',
    )
    // перепроведение дешевле себестоимости продажи: количество есть, сумма ушла бы в минус
    await expectCrmError(
      applyPosting(db, { docId: receipt, movements: receiptMv(w, '10.000', '100.00'), hash: HASH_C, actor: w.owner }),
      'CRM_NEGATIVE_STOCK',
    )
    expect(await entries(receipt)).toEqual([{ line_no: 1, amount: '1000.00', qty: '10.000' }])

    // в правильном порядке отмена проходит
    expect((await unpost(db, { docId: sale, actor: w.owner })).result).toBe('unposted')
    expect((await unpost(db, { docId: receipt, actor: w.owner })).result).toBe('unposted')
  })
})

describe('crm_apply_posting input checks', () => {
  let w: W
  let other: W
  let id = ''

  beforeAll(async () => {
    w = await world(10_700)
    other = await world(10_800)
    id = await newDoc(w, 'receipt')
    await applyPosting(db, { docId: id, movements: receiptMv(w, '10.000', '1000.00'), hash: HASH_A, actor: w.owner })
  })

  const base = () => receiptMv(w, '5.000', '500.00')[0]
  const post = (movements: unknown, hash: string = HASH_B) =>
    applyPosting(db, { docId: id, movements, hash, actor: w.owner })

  const cases: [string, () => unknown, string][] = [
    ['unknown account', () => [{ ...base(), dr: '9999' }], 'CRM_BAD_MOVEMENT'],
    ['three decimals in amount', () => [{ ...base(), amount: '1.005' }], 'CRM_BAD_MOVEMENT'],
    ['four decimals in qty', () => [{ ...base(), qty: '1.0005' }], 'CRM_BAD_MOVEMENT'],
    ['negative amount', () => [{ ...base(), amount: '-1.00' }], 'CRM_BAD_MOVEMENT'],
    ['overflowing amount', () => [{ ...base(), amount: '1e20' }], 'CRM_BAD_MOVEMENT'],
    ['NaN amount', () => [{ ...base(), amount: 'NaN' }], 'CRM_BAD_MOVEMENT'],
    ['infinite amount', () => [{ ...base(), amount: 'Infinity' }], 'CRM_BAD_MOVEMENT'],
    ['text amount', () => [{ ...base(), amount: 'abc' }], 'CRM_BAD_MOVEMENT'],
    ['missing line_no', () => [{ ...base(), line_no: null }], 'CRM_BAD_MOVEMENT'],
    ['duplicate line_no', () => [base(), base()], 'CRM_BAD_MOVEMENT'],
    ['missing rule', () => [{ ...base(), rule_id: ' ' }], 'CRM_BAD_MOVEMENT'],
    ['not objects', () => [1, 2], 'CRM_BAD_MOVEMENT'],
    ['malformed uuid', () => [{ ...base(), dr_item_id: 'nope' }], 'CRM_BAD_MOVEMENT'],
    ['foreign item', () => [{ ...base(), dr_item_id: other.item }], 'CRM_BAD_MOVEMENT'],
    ['foreign counterparty', () => [{ ...base(), cr_counterparty_id: other.cp }], 'CRM_BAD_MOVEMENT'],
    ['foreign warehouse', () => [{ ...base(), dr_warehouse_id: other.wh }], 'CRM_BAD_MOVEMENT'],
    ['zero quantity', () => [{ ...base(), qty: '0.000' }], 'CRM_QTY'],
    ['no quantity on a quantitative account', () => [{ ...base(), qty: null }], 'CRM_QTY'],
    [
      'quantity where it is not allowed',
      () => [mv({ line_no: 1, rule_id: 'x', dr: '7210', cr: '1030', amount: '1.00', qty: '1.000' })],
      'CRM_QTY',
    ],
    ['missing counterparty on 3310', () => [{ ...base(), cr_counterparty_id: null }], 'CRM_SUBCONTO'],
    ['missing warehouse on 1330', () => [{ ...base(), dr_warehouse_id: null }], 'CRM_SUBCONTO'],
    [
      'extra counterparty on 1030',
      () => [mv({ line_no: 1, rule_id: 'x', dr: '1030', cr: '6010', amount: '1.00', dr_counterparty_id: w.cp })],
      'CRM_SUBCONTO',
    ],
    ['empty array', () => [], 'CRM_EMPTY_MOVEMENTS'],
    ['not an array', () => ({}), 'CRM_EMPTY_MOVEMENTS'],
  ]

  it.each(cases)('%s', async (_name, movements, code) => {
    await expectCrmError(post(movements()), code)
    // транзакция откатилась: прежние движения и версия на месте
    expect(await entries(id)).toEqual([{ line_no: 1, amount: '1000.00', qty: '10.000' }])
    expect((await doc(id)).movements_hash).toBe(HASH_A)
  })

  it('rejects a malformed hash', async () => {
    await expectCrmError(post([base()], 'xyz'), 'CRM_BAD_HASH')
    await expectCrmError(post([base()], 'A'.repeat(64)), 'CRM_BAD_HASH')
  })

  it('checks the actor, the document and the deletion mark', async () => {
    const viewer = tid(10_790)
    await seedUser(db, { id: viewer })
    await addMember(db, w.org, viewer, ['viewer', 'admin'])
    await expectCrmError(
      applyPosting(db, { docId: id, movements: [base()], hash: HASH_B, actor: viewer }),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(unpost(db, { docId: id, actor: viewer }), 'CRM_FORBIDDEN')
    await expectCrmError(
      applyPosting(db, { docId: id, movements: [base()], hash: HASH_B, actor: other.owner }),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(
      applyPosting(db, { docId: tid(1), version: 1, movements: [base()], hash: HASH_B, actor: w.owner }),
      'CRM_DOC_NOT_FOUND',
    )

    const marked = await newDoc(w, 'receipt')
    await asUser(db, w.owner, (tx) =>
      tx.query(`update public.crm_documents set status = 'marked_deleted' where id = $1`, [marked]),
    )
    await expectCrmError(
      applyPosting(db, { docId: marked, movements: [base()], hash: HASH_B, actor: w.owner }),
      'CRM_DOC_DELETED',
    )
    await expectCrmError(
      asUser(db, w.owner, (tx) => tx.query(`update public.crm_documents set comment = 'x' where id = $1`, [marked])),
      'CRM_DOC_IMMUTABLE',
    )
    await expectCrmError(
      asUser(db, w.owner, (tx) =>
        tx.query(`update public.crm_documents set status = 'draft', comment = 'x' where id = $1`, [marked]),
      ),
      'CRM_DOC_IMMUTABLE',
    )
    await asUser(db, w.owner, (tx) =>
      tx.query(`update public.crm_documents set status = 'draft' where id = $1`, [marked]),
    )
    expect((await doc(marked)).status).toBe('draft')
  })
})

describe('crm_unpost', () => {
  it('is a no-op for a draft and returns a posted document to draft', async () => {
    const w = await world(10_900)
    const id = await newDoc(w, 'receipt')
    expect(await unpost(db, { docId: id, actor: w.owner })).toMatchObject({ result: 'unchanged', status: 'draft' })

    const posted = await applyPosting(db, {
      docId: id, movements: receiptMv(w, '1.000', '10.00'), hash: HASH_A, actor: w.owner,
    })
    expect(await unpost(db, { docId: id, version: posted.version - 1, actor: w.owner })).toMatchObject({
      result: 'stale',
      version: posted.version,
    })
    expect(await unpost(db, { docId: id, actor: w.owner })).toMatchObject({
      result: 'unposted', status: 'draft', version: posted.version + 1, movements_hash: null,
    })
    expect(await entries(id)).toEqual([])
  })
})

// Себестоимость считает сервер по остаткам, прочитанным до блокировки. Проведение под блокировкой
// обязано заметить, что остатки уже другие, иначе в книгу попадёт устаревшая средняя.
describe('stock balances used for the cost are compared under the lock', () => {
  let w: W
  let sale = ''

  beforeAll(async () => {
    w = await world(11_900)
    const r1 = await newDoc(w, 'receipt')
    await applyPosting(db, { docId: r1, hash: HASH_A, actor: w.owner, movements: receiptMv(w, '10.000', '1000.00') })
    sale = await newDoc(w, 'sale')
  })

  it('a receipt posted in between makes the sale stale_stock and changes nothing', async () => {
    const movements = cogsMv(w, '5.000', '500.00')
    const seen = await asService(db, (tx) => stockSnapshot(tx, sale, movements))
    expect(seen).toEqual([
      { account_code: '1330', item_id: w.item, warehouse_id: w.wh, qty: '10.000', amount: '1000.00' },
    ])

    const r2 = await newDoc(w, 'receipt')
    await applyPosting(db, { docId: r2, hash: HASH_A, actor: w.owner, movements: receiptMv(w, '10.000', '3000.00') })

    const before = await doc(sale)
    const r = await applyPosting(db, { docId: sale, hash: HASH_B, actor: w.owner, movements, stock: seen })
    expect(r).toMatchObject({ result: 'stale_stock', version: before.version, status: 'draft', movements_hash: null })
    expect(await doc(sale)).toEqual(before)
    expect(await entries(sale)).toEqual([])

    // пересчитали по новым остаткам: 20 шт на 4000, пять штук стоят 1000
    const ok = await applyPosting(db, { docId: sale, hash: HASH_B, actor: w.owner, movements: cogsMv(w, '5.000', '1000.00') })
    expect(ok.result).toBe('posted')
  })

  it('the posting flag is off after stale_stock', async () => {
    const other = await newDoc(w, 'sale')
    await asService(db, async (tx) => {
      const r = await applyPostingTx(tx, {
        docId: other, version: 1, movements: cogsMv(w, '1.000', '200.00'), hash: HASH_C, actor: w.owner, stock: [],
      })
      expect(r.result).toBe('stale_stock')
      const flag = await tx.query<{ f: string }>(`select current_setting('crm.posting', true) as f`)
      expect(flag.rows[0].f).toBe('off')
    })
  })

  it('a sale without balances, or with malformed ones, is refused', async () => {
    const other = await newDoc(w, 'sale')
    const post = (stock: unknown[] | null) =>
      applyPosting(db, { docId: other, hash: HASH_C, actor: w.owner, movements: cogsMv(w, '1.000', '200.00'), stock })
    await expectCrmError(post(null), 'CRM_BAD_MOVEMENT: a sale needs the stock balances')
    await expectCrmError(post([{ account_code: '1330', item_id: 'abc', qty: '1', amount: '1' }]), 'CRM_BAD_MOVEMENT')
    await expectCrmError(post([{ account_code: '1330', item_id: w.item, qty: 'x', amount: '1' }]), 'CRM_BAD_MOVEMENT')
    expect(await entries(other)).toEqual([])
  })

  it('JSON null means "no balances", exactly like SQL NULL', async () => {
    const post = (docId: string, movements: unknown) =>
      asService(db, (tx) =>
        tx.query<{ r: { result: string } }>(
          `select public.crm_apply_posting($1, 1, $2::jsonb, $3, $4, 'x', 'null'::jsonb) as r`,
          [docId, JSON.stringify(movements), HASH_A, w.owner],
        ),
      )
    const receipt = await newDoc(w, 'receipt')
    expect((await post(receipt, receiptMv(w, '1.000', '10.00'))).rows[0].r.result).toBe('posted')
    const other = await newDoc(w, 'sale')
    await expectCrmError(post(other, cogsMv(w, '1.000', '200.00')), 'CRM_BAD_MOVEMENT: a sale needs the stock balances')
    await expectCrmError(
      applyPosting(db, {
        docId: other, hash: HASH_A, actor: w.owner, movements: cogsMv(w, '1.000', '200.00'),
        stock: { not: 'an array' } as unknown as unknown[],
      }),
      'CRM_BAD_MOVEMENT: stock balances are malformed',
    )
  })

  it('a zero row and a missing row are the same balance; a receipt does not need balances', async () => {
    const item = tid(11_950)
    await db.query(`insert into public.crm_items (id, org_id, name) values ($1, $2, 'Новый')`, [item, w.org])
    const movements = receiptMv({ ...w, item }, '1.000', '10.00')
    const zero = [{ account_code: '1330', item_id: item, warehouse_id: w.wh, qty: '0.000', amount: '0.00' }]
    const withZero = await newDoc(w, 'receipt')
    expect((await applyPosting(db, { docId: withZero, hash: HASH_A, actor: w.owner, movements, stock: zero })).result).toBe('posted')
    const without = await newDoc(w, 'receipt')
    expect((await applyPosting(db, { docId: without, hash: HASH_A, actor: w.owner, movements, stock: null })).result).toBe('posted')
  })
})
