import { PRODUCTS, type ProductKey } from './products'

// "Go there, do it, come back" between products (stage 5 of the product split).
// A link to another product carries where the person came from
// (?from=kaspiShop&back=/kaspi-shop/storefront); the target shows a banner
// with a way back. Pure and testable; the browser side is HandoffBanner.

const ORIGINS: Partial<Record<ProductKey, string>> = {
  invoices: 'https://invoices.kz',
  salon: 'https://salon.invoices.kz',
  kaspiShop: 'https://kaspi.invoices.kz',
  kaspiApi: 'https://api.invoices.kz',
  aiAgent: 'https://agent.invoices.kz',
  cfo: 'https://cfo.invoices.kz',
}

// Only paths of the product cabinets can be a way back -- never an arbitrary URL.
const BACK_PREFIXES = ['/kaspi-shop', '/ai-agent', '/kaspi-api']

export function isProductionHost(hostname: string): boolean {
  return hostname === 'invoices.kz' || hostname.endsWith('.invoices.kz')
}

// On localhost and preview hosts the product subdomains don't exist, so links
// stay on the current host.
function originFor(product: ProductKey, hostname: string): string {
  return isProductionHost(hostname) ? ORIGINS[product] ?? '' : ''
}

export function crossProductHref(o: { to: ProductKey; path: string; from: ProductKey; back: string; hostname: string }): string {
  const qs = new URLSearchParams({ from: o.from, back: o.back }).toString()
  return `${originFor(o.to, o.hostname)}${o.path}${o.path.includes('?') ? '&' : '?'}${qs}`
}

function isSafeBack(back: string | null): back is string {
  if (!back || !back.startsWith('/') || back.startsWith('//') || back.includes('\\')) return false
  return BACK_PREFIXES.some((p) => back === p || back.startsWith(`${p}/`) || back.startsWith(`${p}?`))
}

// Absolute production link into a product cabinet, for places that have no
// current host to stay on: Telegram nudges, e-mails, server-built texts.
// A link to https://www.invoices.kz/ai-agent/... used to land on the apex
// (one extra redirect hop) instead of the product's own host.
export function productAbsoluteUrl(key: ProductKey, path: string): string {
  return `${ORIGINS[key] ?? ORIGINS.invoices}${path}`
}

// Address of a product's cabinet: its own host in production, the current host elsewhere.
export function productCabinetHref(key: ProductKey, hostname: string): string {
  const p = PRODUCTS.find((x) => x.key === key)
  return p ? `${originFor(key, hostname)}${p.href}` : '/products'
}

export type Handoff = { from: ProductKey; back: string }

export function parseHandoff(search: string): Handoff | null {
  const params = new URLSearchParams(search)
  const from = params.get('from')
  const back = params.get('back')
  if (!from || !Object.prototype.hasOwnProperty.call(ORIGINS, from) || !isSafeBack(back)) return null
  return { from: from as ProductKey, back }
}

// Раздел, из которого пришли (/ai-agent, /kaspi-shop, /kaspi-api): вернулся туда,
// и предлагать «вернуться» больше некуда.
export function isAtHandoffHome(h: Handoff, pathname: string): boolean {
  const home = BACK_PREFIXES.find((p) => h.back === p || h.back.startsWith(`${p}/`) || h.back.startsWith(`${p}?`))
  return !!home && (pathname === home || pathname.startsWith(`${home}/`))
}

// Какая плашка нужна на открытой странице. fromUrl: пришли по ссылке с
// ?from=&back= прямо сейчас, stored: запомненная в этой вкладке раньше.
// dismissed: закрытая крестиком. Тот же адрес, принесённый перенаправлением, её
// не воскрешает, а новый переход из раздела, откуда пришли, показывает снова.
export function handoffFor(o: { fromUrl: Handoff | null; stored: Handoff | null; pathname: string; prevPathname: string | null; dismissed: Handoff | null }): Handoff | null {
  const h = o.fromUrl ?? o.stored
  if (!h || isAtHandoffHome(h, o.pathname)) return null
  const closed = o.dismissed?.from === h.from && o.dismissed.back === h.back
  if (closed && !(o.fromUrl && o.prevPathname && isAtHandoffHome(h, o.prevPathname))) return null
  return h
}

export function handoffReturnHref(h: Handoff, hostname: string): string {
  return `${originFor(h.from, hostname)}${h.back}`
}

export function handoffProductName(h: Handoff): string {
  return PRODUCTS.find((p) => p.key === h.from)?.name ?? ''
}
