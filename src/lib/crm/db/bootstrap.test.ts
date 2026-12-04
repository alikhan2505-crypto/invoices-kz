// Приёмка этапа 1а, пункты 1 и 2: бутстрап организации и неприкосновенность состава участников.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { PGlite, Transaction } from '@electric-sql/pglite'
import { addMember, seedOrg } from './fixtures'
import {
  asAnon,
  asAuthNoSub,
  asUser,
  createCrmTestDb,
  expectCrmError,
  expectPgCode,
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

async function bootstrap(tx: Transaction): Promise<string> {
  const r = await tx.query<{ id: string }>('select public.crm_bootstrap() as id')
  return r.rows[0].id
}

function setRoles(org: string, user: string, roles: string[]) {
  return (tx: Transaction) => tx.query('select public.crm_set_member_roles($1, $2, $3)', [org, user, roles])
}

function disable(org: string, user: string) {
  return (tx: Transaction) => tx.query('select public.crm_disable_member($1, $2)', [org, user])
}

describe('crm_bootstrap', () => {
  it('creates one organization from the profile requisites and is idempotent', async () => {
    const admin = tid(101)
    await seedUser(db, {
      id: admin,
      isAdmin: true,
      companyName: '  ТОО «Сарыарқа Бетон» ',
      binIin: '271140001018',
      vatType: 'vat_16',
    })

    const org = await asUser(db, admin, bootstrap)
    const row = await db.query<Record<string, unknown>>(
      'select name, bin, kind, vat_payer, legacy_owner_user_id, created_by from public.crm_organizations where id = $1',
      [org],
    )
    expect(row.rows[0]).toEqual({
      name: 'ТОО «Сарыарқа Бетон»',
      bin: '271140001018',
      kind: 'TOO',
      vat_payer: true,
      legacy_owner_user_id: admin,
      created_by: admin,
    })

    const members = await db.query('select user_id, roles, status from public.crm_org_members where org_id = $1', [org])
    expect(members.rows).toEqual([{ user_id: admin, roles: ['owner'], status: 'active' }])

    const counts = await db.query<Record<string, number>>(
      `select (select count(*)::int from public.crm_accounts where org_id = $1) as accounts,
              (select count(*)::int from public.crm_warehouses where org_id = $1 and is_default) as warehouses,
              (select count(*)::int from public.crm_units where org_id = $1) as units`,
      [org],
    )
    expect(counts.rows[0]).toEqual({ accounts: 32, warehouses: 1, units: 8 })

    const sub = await db.query<{ code: string; kinds: string[] }>(
      `select a.code, array_agg(s.kind order by s.sort) as kinds
       from public.crm_account_subconto s join public.crm_accounts a on a.id = s.account_id
       where s.org_id = $1 group by a.code order by a.code`,
      [org],
    )
    expect(sub.rows).toEqual([
      { code: '1210', kinds: ['counterparty'] },
      { code: '1310', kinds: ['item', 'warehouse'] },
      { code: '1320', kinds: ['item', 'warehouse'] },
      { code: '1330', kinds: ['item', 'warehouse'] },
      { code: '1610', kinds: ['counterparty'] },
      { code: '3310', kinds: ['counterparty'] },
      { code: '3510', kinds: ['counterparty'] },
    ])

    expect(await asUser(db, admin, bootstrap)).toBe(org)
    const n = await db.query<{ n: number }>(
      'select count(*)::int as n from public.crm_organizations where legacy_owner_user_id = $1',
      [admin],
    )
    expect(n.rows[0].n).toBe(1)
  })

  it('falls back for an empty profile and drops an invalid BIN', async () => {
    const admin = tid(102)
    await seedUser(db, { id: admin, isAdmin: true, companyName: '   ', binIin: '12345', vatType: null })
    const org = await asUser(db, admin, bootstrap)
    const row = await db.query('select name, bin, kind, vat_payer from public.crm_organizations where id = $1', [org])
    expect(row.rows[0]).toEqual({ name: 'Моя организация', bin: null, kind: 'IP', vat_payer: false })
  })

  it('is closed for non-admins, anon and sessions without sub', async () => {
    const user = tid(103)
    await seedUser(db, { id: user, isAdmin: false, companyName: 'Обычный клиент' })
    await expectCrmError(asUser(db, user, bootstrap), 'CRM_ADMIN_ONLY')
    await expectCrmError(asAuthNoSub(db, bootstrap), 'CRM_NOT_AUTHENTICATED')
    await expectPgCode(asAnon(db, bootstrap), '42501')
    const n = await db.query<{ n: number }>(
      'select count(*)::int as n from public.crm_organizations where legacy_owner_user_id = $1',
      [user],
    )
    expect(n.rows[0].n).toBe(0)
  })

  it('does not reactivate a disabled legacy owner', async () => {
    const admin = tid(104)
    await seedUser(db, { id: admin, isAdmin: true, companyName: 'ТОО «Бывший владелец»' })
    const org = await asUser(db, admin, bootstrap)
    await db.query(`update public.crm_org_members set status = 'disabled' where org_id = $1`, [org])

    expect(await asUser(db, admin, bootstrap)).toBe(org)
    const m = await db.query('select status from public.crm_org_members where org_id = $1', [org])
    expect(m.rows).toEqual([{ status: 'disabled' }])
    const mine = await asUser(db, admin, (tx) => tx.query('select public.crm_my_org_ids() as id'))
    expect(mine.rows).toEqual([])
  })
})

describe('crm_org_members is writable only through RPC', () => {
  const ownerA = tid(201)
  const adminB = tid(202)
  const orgA = tid(210)
  let orgB = ''

  beforeAll(async () => {
    await seedUser(db, { id: ownerA })
    await seedUser(db, { id: adminB, isAdmin: true, companyName: 'ТОО «Б»' })
    await seedOrg(db, { id: orgA, name: 'ТОО «А»', ownerId: ownerA })
    orgB = await asUser(db, adminB, bootstrap)
  })

  it('a user cannot add themselves to a foreign organization or edit their own row', async () => {
    await expectPgCode(
      asUser(db, adminB, (tx) =>
        tx.query(`insert into public.crm_org_members (org_id, user_id, roles) values ($1, $2, array['owner'])`, [
          orgA,
          adminB,
        ]),
      ),
      '42501',
    )
    await expectPgCode(
      asUser(db, adminB, (tx) =>
        tx.query(`update public.crm_org_members set roles = array['owner'] where user_id = $1`, [adminB]),
      ),
      '42501',
    )
    await expectPgCode(
      asUser(db, adminB, (tx) => tx.query('delete from public.crm_org_members where user_id = $1', [adminB])),
      '42501',
    )
    const m = await db.query('select user_id from public.crm_org_members where org_id = $1', [orgA])
    expect(m.rows).toEqual([{ user_id: ownerA }])
  })

  it('a user cannot manage members of a foreign organization through RPC', async () => {
    await expectCrmError(asUser(db, adminB, setRoles(orgA, adminB, ['owner'])), 'CRM_FORBIDDEN')
    await expectCrmError(asUser(db, adminB, setRoles(orgA, ownerA, ['viewer'])), 'CRM_FORBIDDEN')
    await expectCrmError(asUser(db, adminB, disable(orgA, ownerA)), 'CRM_FORBIDDEN')
  })

  it('a temporary table cannot shadow crm_org_members inside the helpers', async () => {
    const ids = await asUser(db, adminB, async (tx) => {
      await tx.exec('create temp table crm_org_members (org_id uuid, user_id uuid, roles text[], status text)')
      await tx.query(`insert into pg_temp.crm_org_members values ($1, $2, array['owner'], 'active')`, [orgA, adminB])
      const r = await tx.query<{ id: string }>(`select public.crm_org_ids_with_role(array['owner']) as id`)
      return r.rows.map((x) => x.id)
    })
    expect(ids).toEqual([orgB])
  })

  it('protects the privileged organization columns but lets an owner edit requisites', async () => {
    await expectCrmError(
      asUser(db, ownerA, (tx) =>
        tx.query('update public.crm_organizations set legacy_owner_user_id = $1 where id = $2', [ownerA, orgA]),
      ),
      'CRM_FORBIDDEN',
    )
    await expectCrmError(
      asUser(db, ownerA, (tx) =>
        tx.query(`update public.crm_organizations set created_at = now() - interval '1 year' where id = $1`, [orgA]),
      ),
      'CRM_FORBIDDEN',
    )
    await asUser(db, ownerA, (tx) =>
      tx.query(`update public.crm_organizations set name = 'ТОО «А плюс»' where id = $1`, [orgA]),
    )
    // чужая организация под RLS не видна: обновляется ноль строк
    await asUser(db, adminB, (tx) =>
      tx.query(`update public.crm_organizations set name = 'захват' where id = $1`, [orgA]),
    )
    const r = await db.query('select name from public.crm_organizations where id = $1', [orgA])
    expect(r.rows).toEqual([{ name: 'ТОО «А плюс»' }])
  })
})

describe('member role rules', () => {
  const O1 = tid(301)
  const O2 = tid(302)
  const A = tid(303)
  const V = tid(304)
  const ORG = tid(310)

  beforeAll(async () => {
    for (const id of [O1, O2, A, V]) await seedUser(db, { id })
    await seedOrg(db, { id: ORG, name: 'ТОО «Роли»', ownerId: O1 })
    await addMember(db, ORG, O2, ['owner'])
    await addMember(db, ORG, A, ['admin'])
    await addMember(db, ORG, V, ['viewer'])
  })

  it('validates the role list and the target', async () => {
    await expectCrmError(asUser(db, O1, setRoles(ORG, V, [])), 'CRM_BAD_ROLES')
    await expectCrmError(asUser(db, O1, setRoles(ORG, V, ['king'])), 'CRM_BAD_ROLES')
    await expectCrmError(asUser(db, O1, setRoles(ORG, tid(399), ['viewer'])), 'CRM_FORBIDDEN')
    await expectCrmError(asAuthNoSub(db, setRoles(ORG, V, ['viewer'])), 'CRM_NOT_AUTHENTICATED')
  })

  it('an admin manages others but never owners, owner grants or their own roles', async () => {
    await expectCrmError(asUser(db, A, setRoles(ORG, O2, ['viewer'])), 'CRM_FORBIDDEN')
    await expectCrmError(asUser(db, A, disable(ORG, O2)), 'CRM_FORBIDDEN')
    await expectCrmError(asUser(db, A, setRoles(ORG, A, ['admin', 'accountant'])), 'CRM_FORBIDDEN')
    await expectCrmError(asUser(db, A, disable(ORG, A)), 'CRM_FORBIDDEN')
    await expectCrmError(asUser(db, A, setRoles(ORG, V, ['owner'])), 'CRM_FORBIDDEN')

    await asUser(db, A, setRoles(ORG, V, ['accountant']))
    const v = await db.query('select roles from public.crm_org_members where org_id = $1 and user_id = $2', [ORG, V])
    expect(v.rows).toEqual([{ roles: ['accountant'] }])
    // получивший роль accountant составом не управляет
    await expectCrmError(asUser(db, V, setRoles(ORG, A, ['viewer'])), 'CRM_FORBIDDEN')
  })

  it('keeps at least one active owner', async () => {
    await asUser(db, O1, setRoles(ORG, O2, ['viewer']))
    await expectCrmError(asUser(db, O1, setRoles(ORG, O1, ['admin'])), 'CRM_LAST_OWNER')
    await expectCrmError(asUser(db, O1, disable(ORG, O1)), 'CRM_LAST_OWNER')
    const o = await db.query('select roles, status from public.crm_org_members where org_id = $1 and user_id = $2', [
      ORG,
      O1,
    ])
    expect(o.rows).toEqual([{ roles: ['owner'], status: 'active' }])
  })

  it('a disabled member loses access at once', async () => {
    const before = await asUser(db, V, (tx) => tx.query('select id from public.crm_organizations'))
    expect(before.rows).toEqual([{ id: ORG }])
    await asUser(db, O1, disable(ORG, V))
    const after = await asUser(db, V, (tx) => tx.query('select id from public.crm_organizations'))
    expect(after.rows).toEqual([])
  })
})
