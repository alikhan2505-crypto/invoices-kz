// Миграции CRM: применяются, откатываются, права и search_path такие, как требует план (A5).
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite } from '@electric-sql/pglite'
import {
  CRM_MIGRATIONS,
  CRM_ROLLBACKS,
  asAuthNoSub,
  asService,
  asUser,
  createCrmTestDb,
  readMigration,
  seedUser,
  tid,
} from './pgliteHarness'

let db: PGlite

beforeAll(async () => {
  db = await createCrmTestDb()
}, 60_000)

afterAll(async () => {
  await db?.close()
})

async function names(sql: string): Promise<string[]> {
  const r = await db.query<{ name: string }>(sql)
  return r.rows.map((x) => x.name)
}

const TABLES_SQL = `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'crm\\_%' order by 1`

describe('crm migrations', () => {
  it('create all expected tables with RLS enabled', async () => {
    expect(await names(TABLES_SQL)).toEqual([
      'crm_account_subconto',
      'crm_accounts',
      'crm_counterparties',
      'crm_doc_sequences',
      'crm_document_lines',
      'crm_documents',
      'crm_gl_entries',
      'crm_items',
      'crm_org_invitations',
      'crm_org_members',
      'crm_organizations',
      'crm_period_lock_log',
      'crm_period_locks',
      'crm_ref_coa_template',
      'crm_units',
      'crm_warehouses',
    ])
    const noRls = await names(`select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'crm\\_%' and not c.relrowsecurity`)
    expect(noRls).toEqual([])
  })

  it('every policy is for authenticated only and has no EXISTS', async () => {
    const r = await db.query<{ policyname: string; roles: string[]; qual: string | null; with_check: string | null }>(
      `select policyname, roles::text[] as roles, qual, with_check from pg_policies
       where schemaname = 'public' and tablename like 'crm\\_%'`,
    )
    expect(r.rows.length).toBeGreaterThan(20)
    for (const p of r.rows) {
      expect(p.roles, p.policyname).toEqual(['authenticated'])
      expect(`${p.qual ?? ''} ${p.with_check ?? ''}`, p.policyname).not.toMatch(/exists/i)
    }
  })

  it('anon cannot execute any crm function, authenticated only the public ones', async () => {
    const r = await db.query<{ sig: string; name: string; anon: boolean; auth: boolean; svc: boolean }>(
      `select p.oid::regprocedure::text as sig, p.proname as name,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as auth,
              has_function_privilege('service_role', p.oid, 'execute') as svc
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'crm\\_%'`,
    )
    expect(r.rows.length).toBeGreaterThan(20)
    expect(r.rows.filter((f) => f.anon).map((f) => f.sig)).toEqual([])
    expect(r.rows.filter((f) => f.auth).map((f) => f.name).sort()).toEqual([
      'crm__existing_draft',
      'crm__require_ledger_read',
      'crm_books_check',
      'crm_bootstrap',
      'crm_claim_number',
      'crm_disable_member',
      'crm_my_org_ids',
      'crm_org_ids_with_role',
      'crm_osv_raw',
      'crm_save_draft',
      'crm_set_member_roles',
      'crm_set_period_lock',
      'crm_stock_balances',
    ])
    const svc = new Set(r.rows.filter((f) => f.svc).map((f) => f.name))
    expect(svc.has('crm_apply_posting')).toBe(true)
    expect(svc.has('crm_unpost')).toBe(true)
    expect(svc.has('crm__claim_number_unchecked')).toBe(false)
    expect(svc.has('crm__seed_org_refs')).toBe(false)
  })

  it('every crm function pins an empty search_path; role checks live in SECURITY INVOKER only', async () => {
    const r = await db.query<{ name: string; secdef: boolean; config: string[] | null; src: string }>(
      `select p.proname as name, p.prosecdef as secdef, p.proconfig as config, p.prosrc as src
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname like 'crm\\_%'`,
    )
    for (const f of r.rows) {
      expect(f.config ?? [], f.name).toContain('search_path=""')
      if (/current_user/.test(f.src)) expect(f.secdef, f.name).toBe(false)
    }
    const byName = new Map(r.rows.map((f) => [f.name, f.secdef]))
    for (const n of [
      'crm_protect_org_privileged',
      'crm_guard_row_identity',
      'crm_documents_a_guard',
      'crm_b_lines_parent',
      'crm_apply_posting',
      'crm_unpost',
      'crm_save_draft',
      'crm_stock_balances',
      'crm_osv_raw',
      'crm_books_check',
      'crm__require_ledger_read',
      'crm__existing_draft',
    ]) {
      expect(byName.get(n), n).toBe(false)
    }
  })

  // PGlite однопоточный, настоящую гонку здесь не устроить. Тест хотя бы не даёт убрать блокировку
  // незаметно: без неё два проведения одной организации спишут один и тот же остаток.
  it('posting, unposting and period locking take the organization lock before reading anything else', async () => {
    const r = await db.query<{ name: string; src: string }>(
      `select p.proname as name, p.prosrc as src
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.proname in ('crm_apply_posting', 'crm_unpost', 'crm_set_period_lock')`,
    )
    expect(r.rows).toHaveLength(3)
    for (const f of r.rows) {
      const lock = f.src.search(/pg_advisory_xact_lock\(hashtextextended\((v_org|p_org)::text, 0\)\)/)
      expect(lock, f.name).toBeGreaterThan(0)
      const reads = ['crm_period_locks', 'crm_gl_entries', 'crm_stock_balances', 'for update']
        .map((x) => f.src.indexOf(x)).filter((i) => i >= 0)
      expect(Math.min(...reads), f.name).toBeGreaterThan(lock)
    }
  })

  it('no TRUNCATE, TRIGGER, REFERENCES or MAINTAIN for anon and authenticated', async () => {
    const r = await db.query<{ t: string; role: string; priv: string }>(
      `select c.relname as t, r.role, p.priv
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join (values ('anon'), ('authenticated')) as r(role)
       cross join (values ('TRUNCATE'), ('TRIGGER'), ('REFERENCES'), ('MAINTAIN')) as p(priv)
       where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'crm\\_%'
         and has_table_privilege(r.role, c.oid, p.priv)`,
    )
    expect(r.rows).toEqual([])

    const svc = await db.query<{ t: string }>(
      `select t from unnest(array['crm_gl_entries','crm_documents','crm_document_lines',
         'crm_period_locks','crm_period_lock_log','crm_org_members']) as t
       where has_table_privilege('service_role', 'public.' || t, 'TRUNCATE')`,
    )
    expect(svc.rows).toEqual([])
  })

  it('anon has no privileges at all on crm tables', async () => {
    const r = await db.query<{ t: string; priv: string }>(
      `select c.relname as t, p.priv
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
       where n.nspname = 'public' and c.relkind = 'r' and c.relname like 'crm\\_%'
         and has_table_privilege('anon', c.oid, p.priv)`,
    )
    expect(r.rows).toEqual([])
  })

  it('seeds 32 template accounts with the technical 0000', async () => {
    const r = await db.query<{ n: number; tech: string[] }>(
      `select count(*)::int as n, array_agg(code) filter (where is_technical) as tech
       from public.crm_ref_coa_template where plan_version = 'mf185-2007'`,
    )
    expect(r.rows[0]).toEqual({ n: 32, tech: ['0000'] })
  })

  it('the stub survives the empty jwt claims after a user transaction', async () => {
    const uid = tid(9001)
    await seedUser(db, { id: uid })
    await asUser(db, uid, async (tx) => {
      const r = await tx.query<{ uid: string }>('select auth.uid() as uid')
      expect(r.rows[0].uid).toBe(uid)
    })
    const su = await db.query<{ uid: string | null }>('select auth.uid() as uid')
    expect(su.rows[0].uid).toBeNull()
    await asService(db, async (tx) => {
      const r = await tx.query<{ uid: string | null; role: string }>('select auth.uid() as uid, auth.role() as role')
      expect(r.rows[0]).toEqual({ uid: null, role: 'service_role' })
    })
    await asAuthNoSub(db, async (tx) => {
      const r = await tx.query<{ uid: string | null }>('select auth.uid() as uid')
      expect(r.rows[0].uid).toBeNull()
    })
  })
})

describe('crm rollbacks', () => {
  it('03, 02, 01 remove every crm object and the migrations apply again', async () => {
    const fresh = await createCrmTestDb()
    try {
      for (const name of CRM_ROLLBACKS) await fresh.exec(readMigration(name))
      const left = await fresh.query<{ name: string }>(
        `select c.relname as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relname like 'crm\\_%'
         union all
         select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname like 'crm\\_%'`,
      )
      expect(left.rows).toEqual([])
      for (const name of CRM_MIGRATIONS) await fresh.exec(readMigration(name))
    } finally {
      await fresh.close()
    }
  }, 60_000)
})
