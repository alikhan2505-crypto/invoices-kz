// PGlite-стенд для тестов БД CRM (план 2026-11-29-crm-stage-1a, A1).
// Поднимает Postgres в памяти, исполняет supabaseStub.sql (роли и дефолтные гранты Supabase,
// auth.uid(), profiles, salon_sites) и миграции crm_* по порядку. Помощники asUser/asService/
// asAnon/asAuthNoSub открывают транзакцию с нужной ролью и JWT-claims, как это делает PostgREST.
// Только для тестов: в рантайм приложения не импортируется.

import fs from 'node:fs'
import path from 'node:path'
import { PGlite, type Transaction } from '@electric-sql/pglite'

export const CRM_MIGRATIONS = ['crm_01_core.sql', 'crm_02_refs.sql', 'crm_03_ledger.sql'] as const
export const CRM_ROLLBACKS = [
  'crm_03_ledger_rollback.sql',
  'crm_02_refs_rollback.sql',
  'crm_01_core_rollback.sql',
] as const

const STUB_PATH = ['src', 'lib', 'crm', 'db', 'supabaseStub.sql'] as const

export function migrationsDir(): string {
  const dir = path.join(process.cwd(), 'supabase', 'migrations')
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    throw new Error(
      `CRM test DB: migrations directory not found at ${dir}. Run the tests from the repository root.`,
    )
  }
  return dir
}

export function readMigration(name: string): string {
  const file = path.join(migrationsDir(), name)
  if (!fs.existsSync(file)) {
    throw new Error(`CRM test DB: migration file not found: ${file}`)
  }
  return fs.readFileSync(file, 'utf8')
}

function readStub(): string {
  const file = path.join(process.cwd(), ...STUB_PATH)
  if (!fs.existsSync(file)) {
    throw new Error(`CRM test DB: Supabase stub not found at ${file}. Run the tests from the repository root.`)
  }
  return fs.readFileSync(file, 'utf8')
}

/** Чистый стенд: заглушка Supabase и миграции по порядку (по умолчанию все три crm_*). */
export async function createCrmTestDb(opts?: { migrations?: readonly string[] }): Promise<PGlite> {
  const db = await PGlite.create()
  await db.exec(readStub())
  for (const name of opts?.migrations ?? CRM_MIGRATIONS) {
    try {
      await db.exec(readMigration(name))
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      throw new Error(`CRM test DB: migration ${name} failed: ${msg}`)
    }
  }
  return db
}

/** Пользователь в auth.users и строка profiles (суперпользователем). */
export async function seedUser(
  db: PGlite,
  u: {
    id: string
    email?: string
    isAdmin?: boolean
    companyName?: string | null
    binIin?: string | null
    vatType?: string | null
  },
): Promise<void> {
  const email = u.email ?? `${u.id}@test.invalid`
  await db.query('insert into auth.users (id, email) values ($1, $2)', [u.id, email])
  await db.query(
    `insert into public.profiles (id, email, company_name, bin_iin, vat_type, is_admin)
     values ($1, $2, $3, $4, $5, $6)`,
    [u.id, email, u.companyName ?? null, u.binIin ?? null, u.vatType ?? null, u.isAdmin ?? false],
  )
}

async function withRole<T>(
  db: PGlite,
  role: 'authenticated' | 'service_role' | 'anon',
  claims: Record<string, string>,
  fn: (tx: Transaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)])
    await tx.exec(`set local role ${role}`)
    return fn(tx)
  })
}

/** Транзакция от имени пользователя: роль authenticated, claims с sub. */
export async function asUser<T>(db: PGlite, userId: string, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withRole(db, 'authenticated', { sub: userId, role: 'authenticated' }, fn)
}

/** Транзакция служебного ключа: роль service_role (обходит RLS), claims без sub. */
export async function asService<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withRole(db, 'service_role', { role: 'service_role' }, fn)
}

/** Транзакция анонима: роль anon. */
export async function asAnon<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withRole(db, 'anon', { role: 'anon' }, fn)
}

/** Роль authenticated без sub в claims (auth.uid() пуст). */
export async function asAuthNoSub<T>(db: PGlite, fn: (tx: Transaction) => Promise<T>): Promise<T> {
  return withRole(db, 'authenticated', { role: 'authenticated' }, fn)
}

function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message
  return String(e)
}

/** Ждёт ошибку, сообщение которой начинается с кода (строка) или подходит под RegExp. */
export async function expectCrmError(p: Promise<unknown>, code: string | RegExp): Promise<void> {
  let resolved = false
  try {
    await p
    resolved = true
  } catch (e) {
    const msg = errorMessage(e)
    const ok = typeof code === 'string' ? msg.startsWith(code) : code.test(msg)
    if (!ok) {
      throw new Error(`Expected error ${String(code)}, got: ${msg}`)
    }
  }
  if (resolved) {
    throw new Error(`Expected error ${String(code)}, but the call succeeded`)
  }
}

/** Ждёт ошибку Postgres с данным SQLSTATE (например '42501' для permission denied). */
export async function expectPgCode(p: Promise<unknown>, sqlstate: string): Promise<void> {
  let resolved = false
  try {
    await p
    resolved = true
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code
    if (code !== sqlstate) {
      throw new Error(`Expected SQLSTATE ${sqlstate}, got ${String(code)}: ${errorMessage(e)}`)
    }
  }
  if (resolved) {
    throw new Error(`Expected SQLSTATE ${sqlstate}, but the call succeeded`)
  }
}

/** Детерминированный uuid для тестов: tid(7) = '00000000-0000-4000-8000-000000000007'. */
export function tid(n: number): string {
  return '00000000-0000-4000-8000-' + n.toString().padStart(12, '0')
}
