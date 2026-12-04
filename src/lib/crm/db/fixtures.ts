// Данные для тестов БД CRM (план 2026-11-29-crm-stage-1a, раздел 2.7 и A1).
// Значения эталона повторены здесь намеренно (а не импортированы из posting/golden1a.ts):
// тесты базы проверяют SQL независимо от TS-движка. Совпадение двух копий ловит
// integration.golden.test.ts. Только для тестов.

import type { PGlite, Transaction } from '@electric-sql/pglite'
import type { RpcMovement } from '../types'
import { asService, seedUser } from './pgliteHarness'

export const GOLDEN = {
  OWNER: '10000000-0000-4000-8000-0000000000f1',
  ORG: '10000000-0000-4000-8000-000000000001',
  WH: '10000000-0000-4000-8000-000000000101',
  ITEM_M300: '10000000-0000-4000-8000-000000000201',
  ITEM_CEMENT: '10000000-0000-4000-8000-000000000202',
  CP_ALATAU: '10000000-0000-4000-8000-000000000301',
  CP_CEMENT: '10000000-0000-4000-8000-000000000302',
  DOC_OB: '10000000-0000-4000-8000-000000000401',
  DOC_RECEIPT: '10000000-0000-4000-8000-000000000402',
  DOC_SALE: '10000000-0000-4000-8000-000000000403',
} as const

export const TEMPLATE_VERSION = 'crm-v1-2026-11'

export const HASH_A = 'a'.repeat(64)
export const HASH_B = 'b'.repeat(64)
export const HASH_C = 'c'.repeat(64)

/** Движение с пустыми аналитиками: тест указывает только то, что ему важно. */
export function mv(
  m: Pick<RpcMovement, 'line_no' | 'rule_id' | 'dr' | 'cr' | 'amount'> & Partial<RpcMovement>,
): RpcMovement {
  return {
    source_line_no: null,
    qty: null,
    dr_counterparty_id: null,
    dr_item_id: null,
    dr_warehouse_id: null,
    cr_counterparty_id: null,
    cr_item_id: null,
    cr_warehouse_id: null,
    content: '',
    ...m,
  }
}

/** Движения трёх документов эталона (таблица раздела 2.7). */
export function goldenMovementsSql(): { ob: RpcMovement[]; receipt: RpcMovement[]; sale: RpcMovement[] } {
  const g = GOLDEN
  return {
    ob: [
      mv({
        line_no: 1, rule_id: 'opening_balance.v1.stock', source_line_no: 1, dr: '1320', cr: '0000',
        amount: '5583900.00', qty: '150.000', dr_item_id: g.ITEM_M300, dr_warehouse_id: g.WH,
      }),
      mv({ line_no: 2, rule_id: 'opening_balance.v1.account_dr', source_line_no: 2, dr: '1030', cr: '0000', amount: '20000000.00' }),
      mv({ line_no: 3, rule_id: 'opening_balance.v1.account_cr', source_line_no: 3, dr: '0000', cr: '5010', amount: '500000.00' }),
      mv({ line_no: 4, rule_id: 'opening_balance.v1.account_cr', source_line_no: 4, dr: '0000', cr: '5610', amount: '25083900.00' }),
    ],
    receipt: [
      mv({
        line_no: 1, rule_id: 'receipt.v1.goods_net', source_line_no: 1, dr: '1310', cr: '3310',
        amount: '2880000.00', qty: '60.000', dr_item_id: g.ITEM_CEMENT, dr_warehouse_id: g.WH,
        cr_counterparty_id: g.CP_CEMENT,
      }),
      mv({
        line_no: 2, rule_id: 'receipt.v1.goods_vat', source_line_no: 1, dr: '1420', cr: '3310',
        amount: '460800.00', cr_counterparty_id: g.CP_CEMENT,
      }),
    ],
    sale: [
      mv({
        line_no: 1, rule_id: 'sale.v1.revenue_net', source_line_no: 1, dr: '1210', cr: '6010',
        amount: '5580000.00', dr_counterparty_id: g.CP_ALATAU,
      }),
      mv({
        line_no: 2, rule_id: 'sale.v1.output_vat', source_line_no: 1, dr: '1210', cr: '3130',
        amount: '892800.00', dr_counterparty_id: g.CP_ALATAU,
      }),
      mv({
        line_no: 3, rule_id: 'sale.v1.cogs', source_line_no: 1, dr: '7010', cr: '1320',
        amount: '4467120.00', qty: '120.000', cr_item_id: g.ITEM_M300, cr_warehouse_id: g.WH,
      }),
    ],
  }
}

export async function accountId(q: PGlite | Transaction, orgId: string, code: string): Promise<string> {
  const r = await q.query<{ id: string }>(
    'select id from public.crm_accounts where org_id = $1 and code = $2',
    [orgId, code],
  )
  if (!r.rows[0]) throw new Error(`fixtures: account ${code} not found in org ${orgId}`)
  return r.rows[0].id
}

/**
 * Организация со справочниками (суперпользователем): счета, единицы, склад по умолчанию.
 * Нужна там, где тесту важен известный id организации, а не бутстрап.
 */
export async function seedOrg(
  db: PGlite,
  o: { id: string; name: string; ownerId: string; warehouseId?: string },
): Promise<void> {
  await db.query(
    `insert into public.crm_organizations (id, name, kind, vat_payer, created_by)
     values ($1, $2, 'TOO', true, $3)`,
    [o.id, o.name, o.ownerId],
  )
  await db.query(
    `insert into public.crm_org_members (org_id, user_id, roles, status)
     values ($1, $2, array['owner'], 'active')`,
    [o.id, o.ownerId],
  )
  await db.query('select public.crm__seed_org_refs($1)', [o.id])
  if (o.warehouseId) {
    // Посев создаёт склад со случайным id; тесту нужен известный.
    await db.query('delete from public.crm_warehouses where org_id = $1', [o.id])
    await db.query(
      `insert into public.crm_warehouses (id, org_id, name, is_default)
       values ($1, $2, 'Основной склад', true)`,
      [o.warehouseId, o.id],
    )
  }
}

export async function addMember(
  db: PGlite,
  orgId: string,
  userId: string,
  roles: string[],
  status: 'active' | 'invited' | 'disabled' = 'active',
): Promise<void> {
  await db.query(
    `insert into public.crm_org_members (org_id, user_id, roles, status) values ($1, $2, $3, $4)`,
    [orgId, userId, roles, status],
  )
}

/** Организация эталона, справочники и три черновика со строками. */
export async function seedGolden(db: PGlite): Promise<void> {
  const g = GOLDEN
  await seedUser(db, { id: g.OWNER, isAdmin: true, companyName: 'Сарыарқа Бетон' })
  await seedOrg(db, { id: g.ORG, name: 'ТОО «Сарыарқа Бетон»', ownerId: g.OWNER, warehouseId: g.WH })
  await db.query(`update public.crm_organizations set bin = '271140001018' where id = $1`, [g.ORG])

  await db.query(
    `insert into public.crm_items (id, org_id, kind, name, unit_id, stock_account_code, vat_rate_code)
     select v.id::uuid, $1::uuid, v.kind, v.name, u.id, v.acc, 'vat16'
     from (values
       ($2::text, 'product', 'Бетон М300', 'm3', '1320'),
       ($3::text, 'material', 'Цемент М400', 't', '1310')
     ) as v(id, kind, name, unit, acc)
     join public.crm_units u on u.org_id = $1::uuid and u.code = v.unit`,
    [g.ORG, g.ITEM_M300, g.ITEM_CEMENT],
  )
  await db.query(
    `insert into public.crm_counterparties (id, org_id, kind, name, bin_iin, vat_payer) values
       ($2, $1, 'legal', 'ТОО «Алатау Строй Инвест»', '271140002135', true),
       ($3, $1, 'legal', 'ТОО «Цемент Орталық»', '271140003252', true)`,
    [g.ORG, g.CP_ALATAU, g.CP_CEMENT],
  )
  await db.query(
    `insert into public.crm_documents (id, org_id, doc_type, doc_date, counterparty_id, warehouse_id, vat_mode) values
       ($2, $1, 'opening_balance', '2026-11-01T00:00:00+05:00', null, $5, 'none'),
       ($3, $1, 'receipt', '2026-11-10T10:00:00+05:00', $6, $5, 'excl'),
       ($4, $1, 'sale', '2026-11-27T12:00:00+05:00', $7, $5, 'excl')`,
    [g.ORG, g.DOC_OB, g.DOC_RECEIPT, g.DOC_SALE, g.WH, g.CP_CEMENT, g.CP_ALATAU],
  )

  const a1030 = await accountId(db, g.ORG, '1030')
  const a5010 = await accountId(db, g.ORG, '5010')
  const a5610 = await accountId(db, g.ORG, '5610')
  await db.query(
    `insert into public.crm_document_lines
       (org_id, document_id, line_no, tab, item_id, qty, price, amount, vat_rate_code, vat_amount) values
       ($1, $2, 1, 'goods', $5, 150, 37226, 5583900, 'novat', 0),
       ($1, $3, 1, 'goods', $6, 60, 48000, 2880000, 'vat16', 460800),
       ($1, $4, 1, 'goods', $5, 120, 46500, 5580000, 'vat16', 892800)`,
    [g.ORG, g.DOC_OB, g.DOC_RECEIPT, g.DOC_SALE, g.ITEM_M300, g.ITEM_CEMENT],
  )
  await db.query(
    `insert into public.crm_document_lines
       (org_id, document_id, line_no, tab, account_id, side, amount) values
       ($1, $2, 2, 'accounts', $3, 'dr', 20000000),
       ($1, $2, 3, 'accounts', $4, 'cr', 500000),
       ($1, $2, 4, 'accounts', $5, 'cr', 25083900)`,
    [g.ORG, g.DOC_OB, a1030, a5010, a5610],
  )
}

export interface RpcPostingResult {
  result: 'posted' | 'unchanged' | 'stale' | 'stale_stock' | 'unposted'
  version: number
  status: string
  movements_hash: string | null
}

export async function docVersion(q: PGlite | Transaction, docId: string): Promise<number> {
  const r = await q.query<{ version: number }>('select version from public.crm_documents where id = $1', [docId])
  if (!r.rows[0]) throw new Error(`fixtures: document ${docId} not found`)
  return r.rows[0].version
}

/** Остатки по позициям движений без самого документа: то, что сервер читает перед расчётом себестоимости. */
export async function stockSnapshot(
  q: PGlite | Transaction,
  docId: string,
  movements: unknown,
): Promise<unknown[]> {
  const ids = new Set<string>()
  // Часть тестов нарочно передаёт кривые движения: снимок берётся только по похожим на id.
  for (const m of Array.isArray(movements) ? (movements as Partial<RpcMovement>[]) : []) {
    for (const id of [m?.dr_item_id, m?.cr_item_id]) if (typeof id === 'string' && id.length === 36) ids.add(id)
  }
  const r = await q.query<{ j: unknown[] }>(
    `select coalesce(jsonb_agg(to_jsonb(b)), '[]'::jsonb) as j
     from public.crm_documents d
     cross join lateral public.crm_stock_balances(d.org_id, $2::uuid[], d.id) b
     where d.id = $1`,
    [docId, [...ids]],
  )
  return r.rows[0].j
}

/**
 * Вызов crm_apply_posting внутри уже открытой служебной транзакции. stock не задан: берутся текущие
 * остатки (как у сервера без гонки); null уходит как есть.
 */
export async function applyPostingTx(
  tx: Transaction,
  a: { docId: string; version: number; movements: unknown; hash: string; actor: string; stock?: unknown[] | null },
): Promise<RpcPostingResult> {
  const stock = a.stock === undefined ? await stockSnapshot(tx, a.docId, a.movements) : a.stock
  const r = await tx.query<{ r: RpcPostingResult }>(
    'select public.crm_apply_posting($1, $2, $3::jsonb, $4, $5, $6, $7::jsonb) as r',
    [
      a.docId, a.version, JSON.stringify(a.movements), a.hash, a.actor, TEMPLATE_VERSION,
      stock === null ? null : JSON.stringify(stock),
    ],
  )
  return r.rows[0].r
}

/** Проведение служебной сессией; версия по умолчанию текущая. */
export async function applyPosting(
  db: PGlite,
  a: {
    docId: string; version?: number; movements: unknown; hash: string; actor: string; stock?: unknown[] | null
  },
): Promise<RpcPostingResult> {
  const version = a.version ?? (await docVersion(db, a.docId))
  return asService(db, (tx) => applyPostingTx(tx, { ...a, version }))
}

export async function unpost(
  db: PGlite,
  a: { docId: string; version?: number; actor: string },
): Promise<RpcPostingResult> {
  const version = a.version ?? (await docVersion(db, a.docId))
  return asService(db, async (tx) => {
    const r = await tx.query<{ r: RpcPostingResult }>('select public.crm_unpost($1, $2, $3) as r', [
      a.docId,
      version,
      a.actor,
    ])
    return r.rows[0].r
  })
}
