// Registry of the product areas of invoices.kz and the per-person "my
// products" preference that decides which of them show up in the menu.
// Stage 1 of the subdomain split (founder, 21.09.2026): one domain, but
// someone who doesn't sell on Kaspi no longer sees Kaspi in the menu.
//
// Pure module on purpose (no React, no localStorage) so it is unit-testable
// and safe to import from server code; the browser side lives in
// useMyProducts.ts.

export type ProductKey = 'invoices' | 'kaspiApi' | 'kaspiShop' | 'aiAgent' | 'wildberries' | 'salon' | 'cfo' | 'crm'

export type ProductDef = {
  key: ProductKey
  // Names as they already appear in SiteNav, so the hub doesn't introduce a
  // third way of naming the same thing.
  name: string
  blurb: string
  audience: string
  href: string
  // Public page of the product for people who are not in its cabinet (guests, or
  // an account that can't open it yet); signed-in people with access go to href.
  landing?: string
  // Colours follow DESIGN.md §7 (marketing surfaces): one flat colour per
  // product, one ink on it, one softer tint for stickers.
  bg: string
  ink: string
  // Locked for everyone, admin included (not finished yet).
  locked?: boolean
  /**
   * Показывать карточку даже тем, кому продукт ещё не доступен (гости и
   * не-админы видят её в стиле «Скоро»). Доступ это не открывает — только
   * витрину: adminOnly продолжает действовать везде, где решается доступ.
   */
  teaser?: boolean
  // Only shown to admins until the founder reviews it.
  adminOnly?: boolean
  // Needs the Pro plan (mirrors SiteNav's SECTIONS; shown as a tag on the hub).
  proOnly?: boolean
  // Has a section in SiteNav's tab row (salon: /salon in the cabinet, the site generator stays in /admin).
  inNav: boolean
  // Short name for tight spots (the mobile top bar shares its row with the
  // fixed utility pill and has ~90px left for the title).
  shortName?: string
}

export const PRODUCTS: ProductDef[] = [
  { key: 'invoices', name: 'Счета', blurb: 'Счёт, КП и АВР за 30 секунд', audience: 'ИП и ТОО Казахстана', href: '/create', landing: 'https://docs.invoices.kz', bg: '#1C2056', ink: '#F4F6FF', inNav: true },
  { key: 'kaspiShop', name: 'Kaspi Bot', blurb: 'Демпинг цен и заказы Kaspi', audience: 'Продавцы Kaspi Магазина', href: '/kaspi-shop/overview', landing: 'https://kaspi.invoices.kz', bg: '#FF6B57', ink: '#2A0B07', proOnly: true, inNav: true },
  { key: 'kaspiApi', name: 'Kaspi Cashier API', shortName: 'Kaspi API', blurb: 'Приём Kaspi Pay в ваш код', audience: 'Разработчики и интеграторы', href: '/kaspi-api', landing: 'https://api.invoices.kz', bg: '#F5E663', ink: '#14130A', inNav: true },
  { key: 'aiAgent', name: 'AI-агент', blurb: 'Отвечает клиентам в мессенджерах', audience: 'Бизнес, который живёт в переписке', href: '/ai-agent/overview', landing: 'https://agent.invoices.kz', bg: '#B7A6FF', ink: '#1D1140', proOnly: true, inNav: true },
  { key: 'salon', name: 'Салон', blurb: 'Записи, мастера, сайт салона', audience: 'Салоны красоты и барбершопы', href: '/salon', landing: 'https://salon.invoices.kz', bg: '#F7C6D4', ink: '#3B1030', adminOnly: true, teaser: true, inNav: false },
  { key: 'cfo', name: 'CFO', blurb: 'БДР, БДДС и платёжный календарь', audience: 'Финдиректора и собственники бизнеса', href: '/cfo/overview', landing: 'https://cfo.invoices.kz', bg: '#0E4D45', ink: '#DFFAF1', adminOnly: true, teaser: true, inNav: true },
  // CRM, этап 1а (29.11.2026): только админы, без тизера. landing нет, пока не подключён
  // домен crm.invoices.kz и нет /lp/crm (иначе ссылка вела бы на неработающий хост).
  // #366ACE = --crm-primary «Графита»: точка цвета #2B2D30 из спецификации не видна на его хроме.
  // В PERSONAS не входит: ответ анкеты записал бы crm в enabled_products админа.
  { key: 'crm', name: 'CRM', shortName: 'CRM', blurb: 'Контрагенты, документы и учёт как в 1С', audience: 'ТОО и ИП с командой', href: '/crm/desk', bg: '#366ACE', ink: '#FFFFFF', adminOnly: true, teaser: false, inNav: true },
  { key: 'wildberries', name: 'WB Bot', blurb: 'Товары и заказы Wildberries', audience: 'Продавцы Wildberries', href: '/wildberries', bg: '#7A2E8E', ink: '#FBEAFB', locked: true, inNav: true },
]

export function findProduct(key: ProductKey): ProductDef | undefined {
  return PRODUCTS.find((p) => p.key === key)
}

// What a person can actually pick: not locked, not admin-gated. This is also
// the starting set when someone who never chose anything toggles their first
// product (see toggleProduct).
export const SELECTABLE_KEYS: ProductKey[] = PRODUCTS.filter((p) => !p.locked && !p.adminOnly).map((p) => p.key)

const ALL_KEYS = new Set<string>(PRODUCTS.map((p) => p.key))

// null = never chose = show everything, exactly as before this feature
// existed. A stored value that isn't a JSON array (or holds unknown keys,
// e.g. a product that was renamed) degrades to null / drops the unknown keys
// rather than hiding the whole menu.
export function parseMyProducts(raw: string | null): ProductKey[] | null {
  if (raw === null) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return null
    const keys = parsed.filter((k): k is ProductKey => typeof k === 'string' && ALL_KEYS.has(k))
    // An empty list would leave a menu with nothing but "Дашборд"; treat it
    // as "never chose" instead of a valid state.
    return keys.length > 0 ? keys : null
  } catch {
    return null
  }
}

export function serializeMyProducts(keys: ProductKey[]): string {
  return JSON.stringify(keys)
}

// Toggle one product in the person's menu. First ever toggle starts from the
// full selectable set (what they were seeing), so switching one product off
// doesn't silently hide all the others. Never returns an empty list: the last
// product can't be removed.
export function toggleProduct(current: ProductKey[] | null, key: ProductKey): ProductKey[] {
  const base = current ?? SELECTABLE_KEYS
  if (base.includes(key)) {
    const next = base.filter((k) => k !== key)
    return next.length > 0 ? next : base
  }
  return [...base, key]
}

export function isInMyProducts(mine: ProductKey[] | null, key: ProductKey): boolean {
  if (mine === null) return SELECTABLE_KEYS.includes(key)
  return mine.includes(key)
}

// Should this menu section be drawn? Always when nothing was chosen, and
// always for the section the person is standing in (hiding the tab you're on
// would leave a page with no visible parent).
// ready=false: the list hasn't been fetched yet and there's no cache, so null
// means "don't know", not "never chose". Showing every section then makes the
// menu collapse to the real few the moment the list arrives (7 -> 3 jump);
// show only the base product and the active section instead.
export function isSectionVisible(mine: ProductKey[] | null, key: ProductKey, activeKey: ProductKey | null, ready = true): boolean {
  if (mine === null) return ready || key === 'invoices' || activeKey === key
  return mine.includes(key) || activeKey === key
}

// Where a person lands after signing in when nothing more specific was asked
// for. One connected product other than invoices -> straight into it; several
// -> the products page; invoices only, or nothing chosen yet (new account, tour)
// -> the dashboard, as before. Display routing only, never an access decision.
export function homeFor(list: unknown): string {
  if (!Array.isArray(list)) return '/dashboard'
  const keys = list.filter((k): k is ProductKey => typeof k === 'string' && ALL_KEYS.has(k))
  if (keys.length === 0) return '/dashboard'
  if (keys.length > 1) return '/products'
  const only = PRODUCTS.find((p) => p.key === keys[0])
  return only && only.key !== 'invoices' && only.key !== 'salon' && !only.locked ? only.href : '/dashboard'
}

// "What do you do?" on the start page (founder's mock, 21.09.2026): one tap
// connects the products that fit. Salon comes with the AI agent, as in the mock.
// Extended 13.10.2026 (founder's revision, variant «Б»): every product is now
// reachable by some answer (AI agent was only behind «салон», CFO and WB had
// none), and several answers can be picked at once — their products add up.
export const PERSONAS: { key: string; label: string; products: ProductKey[] }[] = [
  { key: 'kaspi', label: 'Продаю на Kaspi', products: ['kaspiShop'] },
  { key: 'wb', label: 'Продаю на Wildberries', products: ['wildberries'] },
  { key: 'ip', label: 'Я ИП или ТОО', products: ['invoices'] },
  { key: 'messengers', label: 'Продаю в Instagram и WhatsApp', products: ['aiAgent', 'invoices'] },
  { key: 'finance', label: 'Слежу за финансами', products: ['cfo', 'invoices'] },
  { key: 'dev', label: 'Пишу код', products: ['kaspiApi'] },
  { key: 'salon', label: 'У меня салон', products: ['salon', 'aiAgent'] },
]

export function personaProducts(key: string | null): ProductKey[] | null {
  return PERSONAS.find((p) => p.key === key)?.products ?? null
}

// Several answers -> the union of their products, in the hub's own order.
// null when no known answer is picked (the hub then shows every tile).
export function personasProducts(keys: readonly string[]): ProductKey[] | null {
  const wanted = new Set<ProductKey>()
  for (const k of keys) for (const p of personaProducts(k) ?? []) wanted.add(p)
  const list = PRODUCTS.map((p) => p.key).filter((k) => wanted.has(k))
  return list.length > 0 ? list : null
}

// What an answer may actually put into an account's menu: only products that
// person can open today — never the locked WB, and the admin-only CFO only for
// an admin. A guest still SEES those tiles (as «Скоро»), they just don't become
// menu entries. null when nothing openable remains, so the account stays
// "unchosen" (shows everything) instead of getting an empty or useless menu.
export function selectablePersonaProducts(keys: readonly string[], isAdmin = false): ProductKey[] | null {
  const list = (personasProducts(keys) ?? []).filter((k) => {
    const p = findProduct(k)
    return !!p && !p.locked && (!p.adminOnly || isAdmin)
  })
  return list.length > 0 ? list : null
}

// Remembered across the trip through /login (same origin, so localStorage works).
// Stored as a comma list ("kaspi,ip"); a value saved before multi-select
// existed ("kaspi") parses the same way. Unknown answers are dropped.
export const PENDING_PERSONA_KEY = 'pending_persona'

export function parsePersonaKeys(raw: string | null): string[] {
  if (!raw) return []
  return raw.split(',').map((s) => s.trim()).filter((k) => PERSONAS.some((p) => p.key === k))
}
