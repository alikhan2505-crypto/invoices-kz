// Какую подсказку показать на странице кабинета. Чистые функции: без сети и базы,
// факты собирает src/lib/cabinetHints/store.ts. Правила и тексты: спека
// docs/superpowers/specs/2026-12-21-cabinet-hints-design.md (решения основателя 21.12.2026).

import { getActivePlan, parseDbTimestamp } from '@/lib/plan'

export const HINT_KEYS = ['avr', 'bin_watch', 'reminder'] as const
export type HintKey = (typeof HINT_KEYS)[number]
export type HintPage = 'history' | 'invoice'

/** Ключи предпросмотра для админа (?hint= в адресе): у напоминания два заголовка, у слежения вариант без почты. */
export const PREVIEW_KEYS = ['avr', 'bin_watch', 'bin_watch_no_email', 'reminder', 'reminder_overdue'] as const
export type PreviewKey = (typeof PREVIEW_KEYS)[number]

/** Подсказка видна столько от первого показа (если не нажали ни одной кнопки), потом не возвращается. */
export const HINT_VISIBLE_MS = 72 * 3_600_000
/** Окно и предел: не больше 3 разных подсказок, начатых за 30 дней. */
export const HINT_WINDOW_MS = 30 * 24 * 3_600_000
export const HINT_MAX_PER_WINDOW = 3
/** «Акт к счёту» предлагаем после стольких не отменённых счетов. */
export const AVR_MIN_INVOICES = 3
/** «Клиент открыл и не оплатил»: столько прошло с открытия. */
export const REMINDER_VIEWED_DELAY_MS = 3 * 24 * 3_600_000

/** На странице одна подсказка: первая подходящая по этому порядку. */
const PAGE_ORDER: Record<HintPage, readonly HintKey[]> = {
  history: ['avr'],
  invoice: ['reminder', 'bin_watch'],
}

export interface HintState {
  hint: HintKey
  first_shown_at: string
  clicked_at: string | null
  dismissed_at: string | null
}

export interface HintInvoice {
  id: string
  status: string
  viewed_at: string | null
  client_bin: string | null
  client_name: string | null
}

export interface HintFacts {
  /** Колонки тарифа из profiles (HINT_PROFILE_COLUMNS). */
  profile: Record<string, unknown> | null
  /** Не отменённые счета человека (страница history). */
  invoiceCount: number
  /** Акты: avr_documents плюс события doc/avr из /tools/avr с его user_id (страница history). */
  avrCount: number
  /** БИН на слежении (страница invoice). */
  watchCount: number
  watchAvailable: boolean
  watchLimit: number
  /**
   * Есть ли куда слать письмо слежения: тот же выбор адреса, что в кроне (src/lib/binWatch/run.ts,
   * firstRealEmail). false у вошедших через WhatsApp без почты: им вариант «Сначала добавьте почту».
   */
  mailable: boolean
  /** Свой счёт страницы invoice; на history null. */
  invoice: HintInvoice | null
  states: HintState[]
}

export type HintVariant = 'viewed' | 'overdue' | 'no_email' | null

export interface PickedHint {
  key: HintKey
  variant: HintVariant
  invoiceId: string | null
  clientName: string | null
  bin: string | null
  watchLimit: number | null
}

export const isHintKey = (v: unknown): v is HintKey =>
  typeof v === 'string' && (HINT_KEYS as readonly string[]).includes(v)
export const isPreviewKey = (v: unknown): v is PreviewKey =>
  typeof v === 'string' && (PREVIEW_KEYS as readonly string[]).includes(v)

export function normalizedBin(v: unknown): string | null {
  const d = String(v ?? '').replace(/\D/g, '')
  return d.length === 12 ? d : null
}

/** Действующий платный тариф (Базовый или Про). Бонусные дни и триал платными не считаются. */
export function isPayingProfile(profile: Record<string, unknown> | null, now: Date): boolean {
  const plan = profile?.plan
  if (plan !== 'basic' && plan !== 'pro') return false
  if (!profile?.plan_expires_at) return true
  const end = parseDbTimestamp(profile.plan_expires_at)
  return !!end && end > now
}

/** Акт по счёту открыт в кабинете по РЕАЛЬНОМУ тарифу (админ-переопределение не учитываем). */
function hasCabinetAvr(profile: Record<string, unknown> | null, now: Date): boolean {
  return getActivePlan({ ...(profile ?? {}), is_admin: false }, now).canKpAvrNakl
}

function reminderVariant(inv: HintInvoice, now: Date): HintVariant {
  if (inv.status === 'overdue') return inv.viewed_at ? 'viewed' : 'overdue'
  if (inv.status === 'viewed') {
    const viewed = parseDbTimestamp(inv.viewed_at)
    if (viewed && now.getTime() - viewed.getTime() >= REMINDER_VIEWED_DELAY_MS) return 'viewed'
  }
  return null
}

const EMPTY: Omit<PickedHint, 'key'> = { variant: null, invoiceId: null, clientName: null, bin: null, watchLimit: null }

function eligible(key: HintKey, f: HintFacts, now: Date): PickedHint | null {
  if (key === 'avr') {
    if (f.invoiceCount < AVR_MIN_INVOICES || f.avrCount > 0) return null
    if (isPayingProfile(f.profile, now) || hasCabinetAvr(f.profile, now)) return null
    return { key, ...EMPTY }
  }
  const inv = f.invoice
  if (!inv) return null
  if (key === 'reminder') {
    const variant = reminderVariant(inv, now)
    return variant ? { key, ...EMPTY, variant, invoiceId: inv.id, clientName: inv.client_name } : null
  }
  const bin = normalizedBin(inv.client_bin)
  if (!bin || !f.watchAvailable || f.watchCount > 0) return null
  return {
    key, ...EMPTY, variant: f.mailable ? null : 'no_email',
    invoiceId: inv.id, clientName: inv.client_name, bin, watchLimit: f.watchLimit,
  }
}

function ageMs(iso: string | null, now: Date): number | null {
  const d = parseDbTimestamp(iso)
  return d ? now.getTime() - d.getTime() : null
}

/** Можно ли показать подсказку по истории показов: своя строка или предел новых за 30 дней. */
function stateAllows(key: HintKey, states: HintState[], now: Date): boolean {
  const own = states.find((s) => s.hint === key)
  if (own) {
    if (own.clicked_at || own.dismissed_at) return false
    const age = ageMs(own.first_shown_at, now)
    return age !== null && age < HINT_VISIBLE_MS
  }
  const started = states.filter((s) => {
    const age = ageMs(s.first_shown_at, now)
    return age !== null && age < HINT_WINDOW_MS
  }).length
  return started < HINT_MAX_PER_WINDOW
}

export function pickHint(page: HintPage, facts: HintFacts, now: Date): PickedHint | null {
  for (const key of PAGE_ORDER[page]) {
    if (!stateAllows(key, facts.states, now)) continue
    const picked = eligible(key, facts, now)
    if (picked) return picked
  }
  return null
}

export function previewPage(key: PreviewKey): HintPage {
  return key === 'avr' ? 'history' : 'invoice'
}

/** Предпросмотр для админа: подсказка без условий, с данными текущего счёта. */
export function previewHint(key: PreviewKey, facts: HintFacts): PickedHint {
  const inv = facts.invoice
  if (key === 'avr') return { key: 'avr', ...EMPTY }
  if (key === 'bin_watch' || key === 'bin_watch_no_email') {
    return {
      key: 'bin_watch', ...EMPTY, variant: key === 'bin_watch_no_email' ? 'no_email' : null,
      invoiceId: inv?.id ?? null, clientName: inv?.client_name ?? null,
      bin: normalizedBin(inv?.client_bin), watchLimit: facts.watchLimit,
    }
  }
  return {
    key: 'reminder', ...EMPTY,
    variant: key === 'reminder_overdue' ? 'overdue' : 'viewed',
    invoiceId: inv?.id ?? null, clientName: inv?.client_name ?? null,
  }
}
