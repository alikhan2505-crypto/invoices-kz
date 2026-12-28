import type { SupabaseClient } from '@supabase/supabase-js'
import { isAllowlistedTester } from '@/lib/salonSelfServe/gate'
import { freeText, MIN_BUSINESS_DESCRIPTION_CHARS } from './businessProfile'
import { AI_AGENT_PROFILE_COLUMNS, hasAiAgentPlan } from './planGate'

// Мастер /ai-agent/setup -- чистая логика шагов (годится и для клиентской
// страницы, и для маршрутов API) и одна серверная проверка доступа.
//
// Шаги (28.12.2026, порядок основателя: каналы после проверки):
// 1 «Бизнес» (шаблон) → 2 «О вас» → 3 «Проверка» → 4 «Каналы» → 5 «Запуск».
// Агент-черновик создаётся выбором шаблона, выключенным (is_enabled = false,
// launched_at = null), и клиентам не отвечает, пока владелец не нажмёт
// «Запустить»: все обработчики входящих молчат при is_enabled = false.

// Пока основатель не проверил мастер сам, он открыт админам и тестировщикам из
// SALON_SELF_SERVE_ALLOW_EMAILS. Открыть всем Про = поменять это на true.
const SETUP_WIZARD_PUBLIC = false

// Решает только сервер (нужны подтверждённая почта и список тестировщиков из
// окружения), страницы получают готовый флаг `wizard` в ответах API. Одна
// функция на все места: список агентов, настройки, черновик, запуск, /salon.
// Тариф проверяется здесь же: без Про мастера нет и у тестировщика.
export async function canUseSetupWizard(
  db: SupabaseClient,
  userId: string,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const { data: profile } = await db.from('profiles').select(AI_AGENT_PROFILE_COLUMNS).eq('id', userId).maybeSingle()
  if (!hasAiAgentPlan(profile)) return false
  if (SETUP_WIZARD_PUBLIC || (profile as { is_admin?: unknown } | null)?.is_admin === true) return true
  return isAllowlistedTester(db, userId, env)
}

export const SETUP_STEPS = [1, 2, 3, 4, 5] as const
export type SetupStep = typeof SETUP_STEPS[number]

// Описание бизнеса считается достаточным с 80 символов (без пробелов по
// краям и без строк с телефоном, адресом и часами) -- или если подключён
// Kaspi Bot (товары и цены из каталога), или если агент связан со своим
// салоном (услуги, мастера и занятое время из планировщика).
export { MIN_BUSINESS_DESCRIPTION_CHARS }

export function businessStepComplete(description: string, hasKaspiShop: boolean, hasSalon = false): boolean {
  return hasKaspiShop || hasSalon || freeText(description).trim().length >= MIN_BUSINESS_DESCRIPTION_CHARS
}

// Сколько услуг и мастеров агент узнает из салона (salon_sites.salon). Знанием
// о бизнесе салон считается, когда есть хотя бы одна услуга.
export function salonKnowledge(salon: unknown): { services: number; masters: number } {
  const { services, masters } = (salon && typeof salon === 'object' ? salon : {}) as { services?: unknown; masters?: unknown }
  const named = (v: unknown) => typeof v === 'string' && v.trim().length > 0
  return {
    services: Array.isArray(services) ? services.filter(x => named((x as { name?: unknown } | null)?.name)).length : 0,
    masters: Array.isArray(masters) ? masters.filter(named).length : 0,
  }
}

export type SetupConnection = { channel: string; status: string }

// Канал засчитывается, только если он реально работает. Чат для сайта
// подключается за секунду и считается каналом (решение 2); API -- тоже канал,
// хоть в мастере его и нет (подключают в настройках).
export function hasWorkingChannel(connections: SetupConnection[]): boolean {
  return connections.some(c => c.status === 'active')
}

// «Запустить» неактивна без канала (решение 2).
export function canLaunch(connections: SetupConnection[]): boolean {
  return hasWorkingChannel(connections)
}

// Что мастер знает о черновике (по сохранённым данным).
export type SetupState = { name: string; description: string; hasKaspiShop: boolean; hasSalon?: boolean }

// С какого шага продолжить черновик: сначала рассказать о бизнесе, потом
// проверка и каналы, а если канал уже есть -- сразу запуск. Пустое описание у
// салона или магазина значит, что «О вас» ещё не сохраняли: телефон и адрес
// подставлены в форму, но агент их не знает.
export function resumeStep(s: SetupState & { connections: SetupConnection[] }): SetupStep {
  if (!canGoNext(2, s)) return 2
  if (hasWorkingChannel(s.connections)) return 5
  return s.description.trim() ? 3 : 2
}

// ?step= из адреса: только 1..5, иначе null.
export function parseStepParam(raw: string | null | undefined): SetupStep | null {
  if (!raw) return null
  const n = Number(raw)
  return (SETUP_STEPS as readonly number[]).includes(n) ? n as SetupStep : null
}

// Можно ли уйти со шага вперёд. Проверку в тестовом чате можно пропустить, а
// из «Каналов» дальше -- только с работающим каналом: без него запускать нечего.
export function canGoNext(step: SetupStep, s: SetupState & { connections?: SetupConnection[] }): boolean {
  if (step === 2) return s.name.trim().length > 0 && businessStepComplete(s.description, s.hasKaspiShop, s.hasSalon)
  if (step === 4) return hasWorkingChannel(s.connections || [])
  return step < 5
}

export type LaunchMode = 'active' | 'training'

// Режим после запуска: по умолчанию «Отвечать клиентам сразу» (решение 1).
export const DEFAULT_LAUNCH_MODE: LaunchMode = 'active'

export function parseLaunchMode(raw: unknown): LaunchMode | null {
  return raw === 'active' || raw === 'training' ? raw : null
}

// Агент-черновик: колонка launched_at есть и пуста -- И агент не работает уже
// сейчас. Включённый агент с рабочим каналом клиентам отвечает, значит, он
// запущен, даже если launched_at пуст (старый агент, получивший канал через
// настройки до A4 или до миграции): иначе у него висел бы ложный «Черновик»,
// а «Запустить» в мастере перевело бы «обучение» в «сразу». До миграции
// колонки нет вовсе -- тогда черновиков не бывает, всё ведёт себя как раньше.
export function isDraftAgent(row: Record<string, unknown> | null | undefined, connections: SetupConnection[] = []): boolean {
  if (!row || !Object.prototype.hasOwnProperty.call(row, 'launched_at')) return false
  if (row.launched_at !== null && row.launched_at !== undefined) return false
  const live = row.is_enabled !== false && hasWorkingChannel(connections)
  return !live
}

// Дальше какого шага можно попасть по ?step= из адреса или кнопкой «Назад»
// браузера (B10): за шаг 2 -- только с сохранённым названием и знанием о
// бизнесе, как кнопка «Дальше» на нём.
export function maxReachableStep(saved: SetupState): SetupStep {
  return canGoNext(2, saved) ? 5 : 2
}

// Шаг из адреса, прижатый к допустимому: не дальше maxAllowed, назад -- куда
// угодно (1..maxAllowed). Без ?step= -- fallback (обычно resumeStep).
export function clampStep(requested: SetupStep | null, maxAllowed: SetupStep, fallback: SetupStep): SetupStep {
  const wanted = requested ?? fallback
  return (wanted > maxAllowed ? maxAllowed : wanted) as SetupStep
}

// Серверная проверка «Запустить» (B10): без описания, без Kaspi Bot и без
// связанного салона запуск отклоняется, как и в мастере.
export function launchKnowledgeOk(description: string | null | undefined, hasKaspiShop: boolean, hasSalon = false): boolean {
  return businessStepComplete(description || '', hasKaspiShop, hasSalon)
}

// Ответ в режиме «Сначала показывать ответы мне» ждёт владельца в очереди.
// Чат для сайта -- исключение (решение 1): посетитель ждёт ответа прямо
// сейчас, и черновик, одобренный через час, не прочтёт уже никто.
export function shouldQueueForReview(channel: string, status: string | null | undefined): boolean {
  if (channel === 'website') return false
  return status === 'training'
}

// PostgREST об отсутствующей колонке: PGRST204 при записи («Could not find
// the 'x' column ... in the schema cache»), 42703 при чтении («column x does
// not exist»). Нужен, чтобы код работал и до применения миграции.
export function isMissingColumnError(error: { code?: string | null; message?: string | null } | null | undefined, column: string): boolean {
  if (!error) return false
  const msg = String(error.message || '')
  if (error.code === 'PGRST204' || error.code === '42703') return msg.includes(column)
  return msg.includes(column) && /does not exist|could not find/i.test(msg)
}
