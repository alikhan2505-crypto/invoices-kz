// Приёмка этапа 1а, пункт 3: изоляция организаций и ролей, в том числе один человек в двух организациях.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import { HASH_A, accountId, addMember, applyPosting, mv, seedOrg } from './fixtures'
import { asUser, createCrmTestDb, expectCrmError, expectPgCode, seedUser, tid } from './pgliteHarness'

interface World {
  org: string
  owner: string
  wh: string
  item: string
  cp: string
  doc: string
}

const A: World = { org: tid(1001), owner: tid(1002), wh: tid(1003), item: tid(1004), cp: tid(1005), doc: tid(1006) }
const B: World = { org: tid(2001), owner: tid(2002), wh: tid(2003), item: tid(2004), cp: tid(2005), doc: tid(2006) }
/** accountant в A и viewer в B */
const U = tid(3001)
/** sales в A и B */
const S = tid(3002)
/** viewer в A */
const V = tid(3003)

let db: PGlite

async function seedWorld(w: World, label: string) {
  await seedUser(db, { id: w.owner })
  await seedOrg(db, { id: w.org, name: `ТОО «${label}»`, ownerId: w.owner, warehouseId: w.wh })
  await db.query(
    `insert into public.crm_items (id, org_id, kind, name, stock_account_code) values ($1, $2, 'goods', $3, '1330')`,
    [w.item, w.org, `Товар ${label}`],
  )
  await db.query(`insert into public.crm_counterparties (id, org_id, name) values ($1, $2, $3)`, [
    w.cp,
    w.org,
    `Контрагент ${label}`,
  ])
  await db.query(
    `insert into public.crm_documents (id, org_id, doc_type, doc_date, counterparty_id, warehouse_id, vat_mode)
     values ($1, $2, 'receipt', '2026-11-10T10:00:00+05:00', $3, $4, 'none')`,
    [w.doc, w.org, w.cp, w.wh],
  )
  await db.query(
    `insert into public.crm_document_lines (org_id, document_id, line_no, item_id, qty, price, amount)
     values ($1, $2, 1, $3, 10, 100, 1000)`,
    [w.org, w.doc, w.item],
  )
  await applyPosting(db, {
    docId: w.doc,
    hash: HASH_A,
    actor: w.owner,
    movements: [
      mv({
        line_no: 1, rule_id: 'receipt.v1.goods_net', source_line_no: 1, dr: '1330', cr: '3310',
        amount: '1000.00', qty: '10.000', dr_item_id: w.item, dr_warehouse_id: w.wh, cr_counterparty_id: w.cp,
      }),
    ],
  })
  await db.query(
    `insert into public.crm_org_invitations (org_id, email, token_sha256, roles, expires_at)
     values ($1, 'x@test.invalid', $2, array['viewer'], now() + interval '1 day')`,
    [w.org, `sha-${w.org}`],
  )
  await asUser(db, w.owner, (tx) =>
    tx.query(`select public.crm_set_period_lock($1, '2026-10-31', 'закрыт октябрь')`, [w.org]),
  )
}

const DATA_TABLES = [
  'crm_accounts',
  'crm_account_subconto',
  'crm_units',
  'crm_warehouses',
  'crm_counterparties',
  'crm_items',
  'crm_documents',
  'crm_document_lines',
  'crm_gl_entries',
  'crm_period_locks',
  'crm_period_lock_log',
  'crm_org_members',
  'crm_org_invitations',
  'crm_doc_sequences',
] as const

async function countRows(q: PGlite | Transaction, table: string, org: string): Promise<number> {
  const r = await q.query<{ n: number }>(`select count(*)::int as n from public.${table} where org_id = $1`, [org])
  return r.rows[0].n
}

beforeAll(async () => {
  db = await createCrmTestDb()
  await seedWorld(A, 'А')
  await seedWorld(B, 'Б')
  for (const id of [U, S, V]) await seedUser(db, { id })
  await addMember(db, A.org, U, ['accountant'])
  await addMember(db, B.org, U, ['viewer'])
  await addMember(db, A.org, S, ['sales'])
  await addMember(db, B.org, S, ['sales'])
  await addMember(db, A.org, V, ['viewer'])
}, 60_000)

afterAll(async () => {
  await db?.close()
})

describe('two organizations do not see each other', () => {
  it('control: organization A really has rows in every table', async () => {
    for (const t of DATA_TABLES) {
      expect(await countRows(db, t, A.org), t).toBeGreaterThan(0)
    }
  })

  it('the owner of B gets zero rows of A from every table', async () => {
    for (const t of DATA_TABLES) {
      if (t === 'crm_doc_sequences') continue
      const n = await asUser(db, B.owner, (tx) => countRows(tx, t, A.org))
      expect(n, t).toBe(0)
    }
    // счётчики номеров закрыты целиком
    await expectPgCode(
      asUser(db, B.owner, (tx) => tx.query('select * from public.crm_doc_sequences')),
      '42501',
    )
    const orgs = await asUser(db, B.owner, (tx) => tx.query('select id from public.crm_organizations'))
    expect(orgs.rows).toEqual([{ id: B.org }])
  })

  // Пустой ответ был бы опаснее отказа: потеряв доступ, человек увидел бы «Книги сходятся».
  it('report functions refuse anyone without access to the ledger', async () => {
    const reports = [
      `select * from public.crm_osv_raw($1, '2026-11-01', '2026-11-30')`,
      'select * from public.crm_stock_balances($1)',
      'select * from public.crm_books_check($1)',
    ]
    // контроль: у владельца отчёты работают
    for (const q of reports) await asUser(db, A.owner, (tx) => tx.query(q, [A.org]))

    const outsider = tid(8801)
    const viewer = tid(8802)
    const disabled = tid(8803)
    for (const id of [outsider, viewer, disabled]) await seedUser(db, { id })
    await addMember(db, A.org, viewer, ['viewer', 'sales'])
    await addMember(db, A.org, disabled, ['owner'], 'disabled')
    for (const user of [B.owner, outsider, viewer, disabled]) {
      for (const q of reports) {
        await expectCrmError(asUser(db, user, (tx) => tx.query(q, [A.org])), 'CRM_FORBIDDEN')
      }
    }
    await expectCrmError(asUser(db, A.owner, (tx) => tx.query(reports[2], [null])), 'CRM_FORBIDDEN')
  })

  // BEFORE-триггеры срабатывают раньше WITH CHECK: без стража посторонний узнал бы дату закрытия.
  it('a stranger cannot learn the closed-period date by inserting old documents', async () => {
    const insert = (user: string, date: string) =>
      asUser(db, user, (tx) =>
        tx.query(`insert into public.crm_documents (org_id, doc_type, doc_date) values ($1, 'receipt', $2)`, [A.org, date]),
      )
    // октябрь закрыт (см. подготовку); контроль: своему бухгалтеру база так и отвечает
    const lastClosed = '2026-10-31T10:00:00+05:00'
    const firstOpen = '2026-11-01T10:00:00+05:00'
    await expectCrmError(insert(A.owner, lastClosed), 'CRM_PERIOD_LOCKED: period is closed through 2026-10-31')

    const errors: string[] = []
    for (const date of [lastClosed, firstOpen]) {
      await insert(B.owner, date).then(
        () => errors.push('inserted'),
        (e: Error & { code?: string }) => errors.push(`${e.code} ${e.message}`),
      )
    }
    // один и тот же отказ до и после границы: по ошибкам дату не подобрать
    const refusal = '42501 CRM_FORBIDDEN: no right to create documents in this organization'
    expect(errors).toEqual([refusal, refusal])
  })

  it('definer functions refuse a foreign organization', async () => {
    await expectCrmError(
      asUser(db, B.owner, (tx) => tx.query(`select public.crm_claim_number($1, 'receipt')`, [A.org])),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(
      asUser(db, B.owner, (tx) =>
        tx.query(`select public.crm_set_period_lock($1, '2026-12-31', 'чужой период')`, [A.org]),
      ),
      'CRM_FORBIDDEN',
    )
  })

  it('inserting rows into a foreign organization is rejected', async () => {
    await expectPgCode(
      asUser(db, B.owner, (tx) =>
        tx.query(`insert into public.crm_counterparties (org_id, name) values ($1, 'подброшенный')`, [A.org]),
      ),
      '42501',
    )
    await expectPgCode(
      asUser(db, B.owner, (tx) =>
        tx.query(`insert into public.crm_documents (org_id, doc_type) values ($1, 'receipt')`, [A.org]),
      ),
      '42501',
    )
    await expectPgCode(
      asUser(db, B.owner, (tx) =>
        tx.query(`select public.crm_save_draft(null, null, $1::jsonb, '[]'::jsonb)`, [
          JSON.stringify({ org_id: A.org, doc_type: 'receipt' }),
        ]),
      ),
      '42501',
    )
  })

  it('a reference to a foreign counterparty is rejected by the composite key', async () => {
    await expectPgCode(
      asUser(db, B.owner, (tx) =>
        tx.query(`insert into public.crm_documents (org_id, doc_type, counterparty_id) values ($1, 'receipt', $2)`, [
          B.org,
          A.cp,
        ]),
      ),
      '23503',
    )
  })
})

describe('one person in two organizations', () => {
  it('sees both, and the org filter separates them', async () => {
    await asUser(db, U, async (tx) => {
      const all = await tx.query<{ org_id: string }>('select distinct org_id from public.crm_counterparties order by 1')
      expect(all.rows.map((r) => r.org_id)).toEqual([A.org, B.org])
      const onlyA = await tx.query<{ id: string }>('select id from public.crm_counterparties where org_id = $1', [A.org])
      expect(onlyA.rows).toEqual([{ id: A.cp }])
    })
  })

  it('accountant in A, viewer in B: the role does not leak across', async () => {
    await asUser(db, U, async (tx) => {
      expect(await countRows(tx, 'crm_documents', A.org)).toBe(1)
      expect(await countRows(tx, 'crm_documents', B.org)).toBe(0)
      expect(await countRows(tx, 'crm_gl_entries', B.org)).toBe(0)
    })
    await expectCrmError(
      applyPosting(db, { docId: B.doc, hash: 'd'.repeat(64), actor: U, movements: [] }),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(
      asUser(db, U, (tx) => tx.query(`select public.crm_save_draft($1, 1, '{}'::jsonb, '[]'::jsonb)`, [B.doc])),
      'CRM_DOC_NOT_FOUND',
    )
  })

  it('rows cannot be moved between organizations', async () => {
    await expectCrmError(
      asUser(db, S, (tx) => tx.query('update public.crm_counterparties set org_id = $1 where id = $2', [B.org, A.cp])),
      'CRM_FORBIDDEN',
    )
    await addMember(db, B.org, A.owner, ['owner'])
    await expectCrmError(
      asUser(db, A.owner, (tx) => tx.query('update public.crm_items set org_id = $1 where id = $2', [B.org, A.item])),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(
      asUser(db, A.owner, (tx) =>
        tx.query('update public.crm_warehouses set org_id = $1, is_default = false where id = $2', [B.org, A.wh]),
      ),
      'CRM_FORBIDDEN',
    )
    await db.query('delete from public.crm_org_members where org_id = $1 and user_id = $2', [B.org, A.owner])
  })

  it('a forged created_by is replaced with the caller', async () => {
    const r = await asUser(db, S, (tx) =>
      tx.query<{ created_by: string }>(
        `insert into public.crm_counterparties (org_id, name, created_by) values ($1, 'Новый', $2) returning created_by`,
        [A.org, A.owner],
      ),
    )
    expect(r.rows).toEqual([{ created_by: S }])
  })
})

describe('roles inside one organization', () => {
  it('viewer reads reference data but not the ledger, and cannot write', async () => {
    await asUser(db, V, async (tx) => {
      expect(await countRows(tx, 'crm_counterparties', A.org)).toBeGreaterThan(0)
      expect(await countRows(tx, 'crm_items', A.org)).toBe(1)
      for (const t of ['crm_documents', 'crm_document_lines', 'crm_gl_entries', 'crm_period_locks', 'crm_period_lock_log', 'crm_org_invitations']) {
        expect(await countRows(tx, t, A.org), t).toBe(0)
      }
      // своё членство видно, чужие нет
      expect(await countRows(tx, 'crm_org_members', A.org)).toBe(1)
    })
    await expectPgCode(
      asUser(db, V, (tx) => tx.query(`insert into public.crm_counterparties (org_id, name) values ($1, 'x')`, [A.org])),
      '42501',
    )
    await expectPgCode(
      asUser(db, V, (tx) => tx.query(`insert into public.crm_items (org_id, name) values ($1, 'x')`, [A.org])),
      '42501',
    )
  })

  it('sales writes counterparties but never sees the ledger, stock cost or items write', async () => {
    await asUser(db, S, async (tx) => {
      await tx.query(`insert into public.crm_counterparties (org_id, name) values ($1, 'Клиент продаж')`, [A.org])
      expect(await countRows(tx, 'crm_documents', A.org)).toBe(0)
      expect(await countRows(tx, 'crm_gl_entries', A.org)).toBe(0)
    })
    for (const q of [
      `select * from public.crm_osv_raw($1, '2026-11-01', '2026-11-30')`,
      'select * from public.crm_stock_balances($1)',
    ]) {
      await expectCrmError(asUser(db, S, (tx) => tx.query(q, [A.org])), 'CRM_FORBIDDEN')
    }
    await expectPgCode(
      asUser(db, S, (tx) => tx.query(`insert into public.crm_items (org_id, name) values ($1, 'x')`, [A.org])),
      '42501',
    )
  })

  it('nobody but the service role writes the ledger', async () => {
    const dr = await accountId(db, A.org, '1030')
    const cr = await accountId(db, A.org, '6010')
    await expectPgCode(
      asUser(db, A.owner, (tx) =>
        tx.query(
          `insert into public.crm_gl_entries
             (org_id, recorder_id, line_no, period, account_dr_id, account_cr_id, amount, template_rule_id)
           values ($1, $2, 99, '2026-11-10', $3, $4, 1, 'forged')`,
          [A.org, A.doc, dr, cr],
        ),
      ),
      '42501',
    )
    await expectPgCode(
      asUser(db, A.owner, (tx) => tx.query('delete from public.crm_gl_entries where org_id = $1', [A.org])),
      '42501',
    )
    await expectPgCode(
      asUser(db, A.owner, (tx) =>
        tx.query(`select public.crm_apply_posting($1, 1, '[]'::jsonb, $2, $3, 'x')`, [A.doc, HASH_A, A.owner]),
      ),
      '42501',
    )
    await expectPgCode(
      asUser(db, A.owner, (tx) => tx.query('select public.crm_unpost($1, 1, $2)', [A.doc, A.owner])),
      '42501',
    )
    await expectPgCode(
      asUser(db, A.owner, (tx) => tx.query('delete from public.crm_period_locks where org_id = $1', [A.org])),
      '42501',
    )
  })

  it('the chart of accounts template is readable and read-only', async () => {
    const r = await asUser(db, V, (tx) =>
      tx.query<{ n: number }>('select count(*)::int as n from public.crm_ref_coa_template'),
    )
    expect(r.rows[0].n).toBe(32)
    await expectPgCode(
      asUser(db, A.owner, (tx) => tx.query(`update public.crm_ref_coa_template set name_ru = 'x'`)),
      '42501',
    )
    await expectPgCode(
      asUser(db, A.owner, (tx) => tx.query(`update public.crm_accounts set name_ru = 'x' where org_id = $1`, [A.org])),
      '42501',
    )
  })
})
