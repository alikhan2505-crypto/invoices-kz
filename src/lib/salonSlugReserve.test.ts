import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'

// Резерв поддомена crm. для CRM (этап 1а, 29.11.2026). Самостоятельный тест без
// стенда CRM: только таблица salon_sites со старым CHECK из salon_slug_reserve_cfo.sql
// и файл salon_slug_reserve_crm.sql поверх. Плюс паритет: список в SQL совпадает с
// PLATFORM_SUBDOMAINS в src/proxy.ts (оба места решают, что занято платформой).

const root = join(__dirname, '../..')
const read = (rel: string) => readFileSync(join(root, rel), 'utf8')
const cfoSql = read('supabase/migrations/salon_slug_reserve_cfo.sql')
const crmSql = read('supabase/migrations/salon_slug_reserve_crm.sql')
const proxySrc = read('src/proxy.ts')

function quoted(list: string): string[] {
  return [...list.matchAll(/'([^']*)'/g)].map((m) => m[1])
}

function reservedFromSql(sql: string): string[] {
  const m = sql.match(/add\s+constraint\s+salon_sites_slug_reserved\s+check\s*\(\s*slug\s+not\s+in\s*\(([^)]*)\)\s*\)/i)
  if (!m) throw new Error('add constraint salon_sites_slug_reserved не найден')
  return quoted(m[1])
}

function platformSubdomainsFromProxy(src: string): string[] {
  const m = src.match(/PLATFORM_SUBDOMAINS\s*=\s*new Set\(\s*\[([^\]]*)\]\s*\)/)
  if (!m) throw new Error('PLATFORM_SUBDOMAINS не найден в src/proxy.ts')
  return quoted(m[1])
}

async function dbWithOldCheck(): Promise<PGlite> {
  const db = await PGlite.create()
  const old = reservedFromSql(cfoSql).map((s) => `'${s}'`).join(', ')
  await db.exec(`
    create table public.salon_sites (
      id uuid primary key default gen_random_uuid(),
      slug text not null unique,
      constraint salon_sites_slug_reserved check (slug not in (${old}))
    );
  `)
  return db
}

const insertSlug = (db: PGlite, slug: string) => db.query('insert into public.salon_sites (slug) values ($1)', [slug])

describe('salon_slug_reserve_crm.sql', () => {
  it('до миграции crm свободен, после миграции crm и cfo заняты, обычный slug проходит', async () => {
    const db = await dbWithOldCheck()
    try {
      await insertSlug(db, 'crm')
      await db.query(`delete from public.salon_sites where slug = 'crm'`)

      await db.exec(crmSql)

      await expect(insertSlug(db, 'crm')).rejects.toThrow(/salon_sites_slug_reserved/)
      await expect(insertSlug(db, 'cfo')).rejects.toThrow(/salon_sites_slug_reserved/)
      await insertSlug(db, 'mysalon')
      const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.salon_sites where slug = 'mysalon'`)
      expect(rows[0].n).toBe(1)
    } finally {
      await db.close()
    }
  })

  it('не применяется, если салон уже занял slug crm (поэтому сначала проверочный select)', async () => {
    const db = await dbWithOldCheck()
    try {
      await insertSlug(db, 'crm')
      await expect(db.exec(crmSql)).rejects.toThrow()
    } finally {
      await db.close()
    }
  })

  it('шапка файла содержит проверочный запрос до применения', () => {
    expect(crmSql).toContain("select id from salon_sites where slug='crm'")
  })

  it('новый список = список cfo-файла плюс crm', () => {
    expect(reservedFromSql(crmSql)).toEqual([...reservedFromSql(cfoSql), 'crm'])
  })

  it('совпадает с PLATFORM_SUBDOMAINS в src/proxy.ts', () => {
    const sql = reservedFromSql(crmSql)
    const proxy = platformSubdomainsFromProxy(proxySrc)
    expect(new Set(sql).size).toBe(sql.length)
    expect(new Set(proxy).size).toBe(proxy.length)
    expect([...proxy].sort()).toEqual([...sql].sort())
  })
})
