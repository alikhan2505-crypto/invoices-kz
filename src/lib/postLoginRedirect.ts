import { SALON_SLUG_RE } from './salonSelfServe/slug'
import { isFreshIntent, parseIntentJson } from './storedIntent'

// Generalizes the pending-upgrade mechanism (see src/lib/pendingUpgrade.ts)
// into a small "send the user back to where they actually wanted to go"
// helper. Concrete bug this fixes: the founder clicked the public
// /cashier-api page's «Документация API» link, /kaspi-api/docs's client-side
// auth guard bounced them to /login (no session), and after signing in they
// landed on /dashboard by default -- the intended destination was silently
// lost.
//
// Deliberately NOT a general "redirect to any URL after login" mechanism:
// only exact paths from ALLOWED_POST_LOGIN_REDIRECTS are ever honored, so
// nothing (a manipulated localStorage value, a bug elsewhere) can turn this
// into an open redirect. localStorage (not sessionStorage) by design --
// same reasoning as PENDING_UPGRADE_KEY -- it has to survive a full
// navigation to /login and, for the OAuth/magic-link paths, a second
// navigation through /auth/callback.
//
// Stored as JSON { path, at } and honored only for STORED_INTENT_TTL_MS (30
// minutes) after it was saved -- see src/lib/storedIntent.ts for the stale-
// intent bug that rule fixes. A legacy bare-path entry (no timestamp) is
// treated as stale.
export const POST_LOGIN_REDIRECT_KEY = 'invoices.postLoginRedirect'

// Exact paths only -- never arbitrary URLs, never external hosts. Add a
// path here only when a real auth-gated page needs to preserve where the
// user was headed across a forced /login detour.
// '/dashboard' (04.11.2026): письмо «До первого счёта осталась минута» ведёт на
// мастер реквизитов на дашборде через /login?next=/dashboard.
// '/create' (29.11.2026): кнопка «Попробовать 7 дней бесплатно» в блоке лимита КП/АВР/накладной
// ведёт через /login?next=/create сразу к работе (пробный с документами).
// '/crm/desk' (29.11.2026): CrmWorkspace без сессии отправляет на /login и возвращает на рабочий стол CRM.
// '/salon' (17.12.2026): самостоятельный салон; новый человек по ссылке /salon после входа возвращается туда же.
export const ALLOWED_POST_LOGIN_REDIRECTS = ['/kaspi-api/docs', '/kaspi-api', '/upgrade', '/kaspi-shop', '/kaspi-shop/overview', '/ai-agent', '/ai-agent/overview', '/admin/site-generator', '/cfo/overview', '/profile/bin-watch', '/dashboard', '/create', '/crm/desk', '/salon'] as const

// Единственный адрес не из списка (01.01.2027): планировщик салона, /planner/<адрес салона>. Владелец
// входит с экрана планировщика и возвращается в него же. Адрес сверяется целиком, хвостов не бывает.
const PLANNER_PREFIX = '/planner/'
export type PlannerPath = `/planner/${string}`

export type PostLoginRedirectPath = typeof ALLOWED_POST_LOGIN_REDIRECTS[number] | PlannerPath

export function isPlannerPath(value: unknown): value is PlannerPath {
  return typeof value === 'string' && value.startsWith(PLANNER_PREFIX) && SALON_SLUG_RE.test(value.slice(PLANNER_PREFIX.length))
}

function isAllowedPath(value: unknown): value is PostLoginRedirectPath {
  return isPlannerPath(value) || (typeof value === 'string' && (ALLOWED_POST_LOGIN_REDIRECTS as readonly string[]).includes(value))
}

export function setPostLoginRedirect(path: PostLoginRedirectPath, now: number = Date.now()) {
  try {
    localStorage.setItem(POST_LOGIN_REDIRECT_KEY, JSON.stringify({ path, at: now }))
  } catch {
    // Storage disabled/unavailable (private mode, quota, etc) or no `window`
    // (SSR). The auth guard still navigates to /login as before -- just
    // without a destination to return to afterwards. Never block navigation
    // on this.
  }
}

// Reads and clears the redirect in one step, exactly like
// consumePendingUpgrade() -- meant to be called exactly once, from /login's
// and /auth/callback's post-auth branches, so a stale entry can never be
// replayed on a later, unrelated sign-in. Re-validates against the
// allowlist on read too, not just on write, in case a stored value ever
// predates a narrower allowlist. A stale (older than 30 minutes), legacy
// (no timestamp) or unparseable entry is removed and yields null.
export function consumePostLoginRedirect(now: number = Date.now()): PostLoginRedirectPath | null {
  try {
    const raw = localStorage.getItem(POST_LOGIN_REDIRECT_KEY)
    if (!raw) return null
    localStorage.removeItem(POST_LOGIN_REDIRECT_KEY)
    const entry = parseIntentJson(raw)
    if (!entry || !isFreshIntent(entry.at, now)) return null
    return isAllowedPath(entry.path) ? entry.path : null
  } catch {
    return null
  }
}

// Product landings live on other hosts (kaspi.invoices.kz, ...), where
// localStorage is a different store from the one /login and /auth/callback
// read. So they pass the destination in the URL instead (/login?next=/kaspi-shop)
// and /login stores it on its own origin. Same allowlist: anything else is dropped.
export function postLoginRedirectFromSearch(search: string): PostLoginRedirectPath | null {
  const next = new URLSearchParams(search).get('next')
  return isAllowedPath(next) ? next : null
}

// Письмо со ссылкой часто открывают в другом браузере (почтовое приложение на
// телефоне), где localStorage пуст и намерение «идти в Kaspi» теряется. Поэтому
// /login кладёт его ещё и в метаданные нового пользователя, а /auth/callback
// читает оттуда — тем же белым списком (07.11.2026, прогон воронки Kaspi).
export function normalizePostLoginRedirect(value: unknown): PostLoginRedirectPath | null {
  return isAllowedPath(value) ? value : null
}
