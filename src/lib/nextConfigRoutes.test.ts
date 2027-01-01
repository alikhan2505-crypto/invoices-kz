import { describe, it, expect } from 'vitest'
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { unstable_getResponseFromNextConfig } from 'next/experimental/testing/server'
import nextConfig from '../../next.config'

type Header = { key: string; value: string }

describe('next.config: заголовок языка и адреса CFO и CRM', () => {
  it('языковые страницы по адресу получают Content-Language, остальные - нет', async () => {
    const rules = (await nextConfig.headers!()) as Array<{ source: string; headers: Header[] }>
    const lang = (source: string) => rules.find(r => r.source === source)?.headers.find(h => h.key === 'Content-Language')?.value
    expect(lang('/tools/kk/:path*')).toBe('kk')
    expect(lang('/tools/en/:path*')).toBe('en')
    expect(lang('/guides/kk/:path*')).toBe('kk')
    // общие заголовки безопасности остались на месте
    const all = rules.find(r => r.source === '/:path*')!
    expect(all.headers.map(h => h.key)).toEqual(expect.arrayContaining(['X-Content-Type-Options', 'Referrer-Policy']))
    expect(all.headers.some(h => h.key === 'Content-Language')).toBe(false)
  })

  it('на cfo.invoices.kz адрес без /cfo ведёт в нужный раздел и только на этом хосте', async () => {
    const redirects = await nextConfig.redirects!()
    const r = redirects.find(x => x.destination === '/cfo/:section')!
    expect(r).toBeTruthy()
    expect(r.has).toEqual([{ type: 'host', value: 'cfo.invoices.kz' }])
    const re = new RegExp(`^${r.source.replace('/:section', '/(?<section>')}$`.replace('(overview|settings|plan|operations|calendar|import)', 'overview|settings|plan|operations|calendar|import)'))
    for (const p of ['overview', 'settings', 'plan', 'operations', 'calendar', 'import']) expect(re.test(`/${p}`)).toBe(true)
    for (const p of ['cfo', 'login', 'settings/x', 'api']) expect(re.test(`/${p}`)).toBe(false)
    expect(r.permanent).toBe(false)
  })

  it('на crm.invoices.kz корень ведёт на рабочий стол, а разделы без /crm в свой раздел, и только на этом хосте', async () => {
    const redirects = await nextConfig.redirects!()
    const root = redirects.find(x => x.destination === '/crm/desk')!
    expect(root).toBeTruthy()
    expect(root.source).toBe('/')
    expect(root.has).toEqual([{ type: 'host', value: 'crm.invoices.kz' }])
    expect(root.permanent).toBe(false)

    const r = redirects.find(x => x.destination === '/crm/:section')!
    expect(r).toBeTruthy()
    expect(r.has).toEqual([{ type: 'host', value: 'crm.invoices.kz' }])
    expect(r.permanent).toBe(false)
    // '/:section(a|b)' -> ^/(?<section>a|b)$ : та же форма, что разбирает path-to-regexp
    const m = r.source.match(/^\/:section\((.+)\)$/)
    expect(m).toBeTruthy()
    const re = new RegExp(`^/(?<section>${m![1]})$`)
    for (const p of ['desk', 'counterparties', 'refs', 'ledger', 'accounting']) expect(re.test(`/${p}`), p).toBe(true)
    for (const p of ['crm', 'login', 'desk/x', 'api', 'overview']) expect(re.test(`/${p}`), p).toBe(false)
  })
})

describe('next.config: вход и кабинет нельзя показать во фрейме чужого сайта', () => {
  const csp = async (url: string) =>
    (await unstable_getResponseFromNextConfig({ url, nextConfig })).headers.get('content-security-policy')
  const SELF = "frame-ancestors 'self'"
  const CLOSED = /^frame-ancestors '(self|none)'$/ // 'none' строже и тоже годится

  it('каждый раздел из группы (cabinet) закрыт, новый раздел без правила роняет тест', async () => {
    const dir = path.join(process.cwd(), 'src/app/(cabinet)')
    const sections = readdirSync(dir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name)
    expect(sections).toContain('dashboard')
    for (const s of sections) {
      expect(await csp(`https://invoices.kz/${s}`), s).toMatch(CLOSED)
      expect(await csp(`https://invoices.kz/${s}/x/y`), s).toMatch(CLOSED)
    }
  })

  it.each([
    'https://invoices.kz/login', 'https://invoices.kz/login?next=/salon', 'https://www.invoices.kz/login', 'https://cfo.invoices.kz/login',
    'https://invoices.kz/auth/callback', 'https://invoices.kz/auth/wa', 'https://invoices.kz/admin', 'https://invoices.kz/admin/site-generator',
    'https://invoices.kz/planner/aida', 'https://invoices.kz/crm/desk', 'https://crm.invoices.kz/crm/ledger/documents/1',
    'https://cfo.invoices.kz/cfo', 'https://cfo.invoices.kz/cfo/overview', 'https://invoices.kz/ai-agent/dialogs',
    'https://invoices.kz/kaspi-shop/orders/1', 'https://invoices.kz/kaspi-api', 'https://invoices.kz/wildberries',
  ])('закрыто: %s', async (url) => {
    expect(await csp(url)).toBe(SELF)
  })

  // Публичные страницы встраивать можно; у салонов (корень поддомена и /s/…) свой CSP из route.ts, второго быть не должно.
  it.each([
    'https://invoices.kz/', 'https://aida.invoices.kz/', 'https://invoices.kz/s/aida', 'https://invoices.kz/widget.js',
    'https://invoices.kz/view/tok', 'https://invoices.kz/contract-view/tok', 'https://invoices.kz/verify/1', 'https://invoices.kz/shop/aida/catalog',
    'https://invoices.kz/print', 'https://invoices.kz/tools/schet', 'https://invoices.kz/guides', 'https://invoices.kz/kaspi-api/docs',
    'https://salon.invoices.kz/', 'https://cfo.invoices.kz/', 'https://api.invoices.kz/docs', 'https://invoices.kz/api/ai-agent/widget/message',
    'https://invoices.kz/login-help', 'https://invoices.kz/salons', 'https://invoices.kz/promo/x',
  ])('не закрыто: %s', async (url) => {
    expect(await csp(url)).toBeNull()
  })

  it('все правила ведут на настоящие разделы', async () => {
    const rules = (await nextConfig.headers!()).filter(r => r.headers.some(h => h.key === 'Content-Security-Policy'))
    expect(rules.length).toBeGreaterThan(0)
    for (const { source } of rules) {
      const section = source.split('/')[1]
      expect(['', '(cabinet)'].some(g => existsSync(path.join(process.cwd(), 'src/app', g, section))), source).toBe(true)
    }
  })
})
