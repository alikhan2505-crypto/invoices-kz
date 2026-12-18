// Адрес планировщика салона (самостоятельный путь, 17.12.2026). Правила те же, что у базы:
// CHECK salon_sites_slug_check и salon_sites_slug_reserved (паритет списка проверяет slug.test.ts).
export const SALON_SLUG_RE = /^[a-z0-9]([a-z0-9-]{1,30}[a-z0-9])$/

export const SALON_RESERVED_SLUGS: readonly string[] = [
  'www', 'api', 'app', 'admin', 'mail', 'smtp', 'ftp', 'cdn', 'static', 'invoices', 'shop',
  'pay', 'kaspi', 'agent', 'salon', 'docs', 'my', 'wb', 'bot', 'cfo', 'crm',
]

// Кириллица (русская и казахская) в латиницу: адрес собирается из названия салона сам.
const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
  к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
  х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i',
}

export function isValidSalonSlug(slug: string): boolean {
  return SALON_SLUG_RE.test(slug) && !SALON_RESERVED_SLUGS.includes(slug)
}

const tidy = (s: string) => s.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')

export function slugFromName(name: string): string {
  const latin = [...name.toLowerCase()].map((ch) => TRANSLIT[ch] ?? ch).join('')
  let s = tidy(latin).slice(0, 32).replace(/-+$/g, '')
  if (s.length < 3) s = s ? `salon-${s}` : 'salon-1'
  if (SALON_RESERVED_SLUGS.includes(s)) s = `${s}-salon`
  return s
}

/** base-2, base-3…: следующий кандидат, если адрес занят. Остаётся в 32 символах. */
export function slugWithSuffix(base: string, n: number): string {
  const tail = `-${n}`
  return `${base.slice(0, 32 - tail.length).replace(/-+$/g, '')}${tail}`
}
