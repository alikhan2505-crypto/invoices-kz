import { randomBytes } from 'crypto'
import { parseFlatXml, scriptNameFromUrl, signParams, verifySignature } from './sign'

// Клиент Freedom Pay (Merchant API: карту вводят на странице Freedom Pay, наш
// сервер карт не видит, сертификат PCI DSS не нужен). Документация:
// docs.freedompay.kz. Пути взяты как в документации (init_payment,
// make_recurring_payment); имя скрипта для подписи берётся из самого URL
// (scriptNameFromUrl), поэтому смена пути не ломает подпись.

export interface FreedomPayConfig {
  merchantId: string
  /** Платёжный ключ (не ключ выплат). Никогда не логировать. */
  secret: string
  apiBase: string
  /** pg_testing_mode=1: платежи тестовые и тариф по ним не включается. */
  testing: boolean
}

export function getFreedomPayConfig(): FreedomPayConfig | null {
  const merchantId = process.env.FREEDOMPAY_MERCHANT_ID?.trim()
  const secret = process.env.FREEDOMPAY_SECRET_KEY?.trim()
  if (!merchantId || !secret) return null
  return {
    merchantId,
    secret,
    apiBase: (process.env.FREEDOMPAY_API_BASE?.trim() || 'https://api.freedompay.kz').replace(/\/+$/, ''),
    testing: process.env.FREEDOMPAY_TESTING === '1',
  }
}

/** Куда Freedom Pay шлёт колбэк и возвращает человека. Для локальной проверки переопределяется. */
export function siteBaseUrl(): string {
  return (process.env.CARD_SITE_URL?.trim() || 'https://invoices.kz').replace(/\/+$/, '')
}

export type FpFailure = { ok: false; code: string; description: string }

export interface InitPaymentInput {
  orderId: string
  amount: number
  description: string
  userId: string
  email?: string | null
  /** Создать рекуррентный профиль (человек поставил галочку автопродления). */
  recurringMonths?: number
  resultUrl: string
  successUrl: string
  failureUrl: string
  lifetimeSec?: number
  language?: 'ru' | 'en' | 'kz'
}

function newSalt(): string {
  return randomBytes(8).toString('hex')
}

async function call(
  cfg: FreedomPayConfig,
  path: string,
  params: Record<string, string>,
): Promise<{ ok: true; data: Record<string, string> } | FpFailure> {
  const url = `${cfg.apiBase}${path}`
  const script = scriptNameFromUrl(url)
  const body: Record<string, string> = { ...params, pg_merchant_id: cfg.merchantId, pg_salt: newSalt() }
  body.pg_sig = signParams(script, body, cfg.secret)
  let text: string
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body).toString(),
      signal: AbortSignal.timeout(20_000),
    })
    text = await res.text()
    if (!res.ok && !text.includes('<response')) return { ok: false, code: `http_${res.status}`, description: `HTTP ${res.status}` }
  } catch (e) {
    return { ok: false, code: 'network', description: e instanceof Error ? e.message : String(e) }
  }
  const data = parseFlatXml(text)
  if (data.pg_status === 'ok') {
    // Ответ без верной подписи считаем ошибкой (требование документации).
    if (!verifySignature(script, data, cfg.secret)) return { ok: false, code: 'bad_response_signature', description: 'Response signature mismatch' }
    return { ok: true, data }
  }
  return { ok: false, code: data.pg_error_code || 'unknown', description: data.pg_error_description || 'Unknown error' }
}

export async function initPayment(
  cfg: FreedomPayConfig,
  input: InitPaymentInput,
): Promise<{ ok: true; paymentId: string; redirectUrl: string } | FpFailure> {
  const params: Record<string, string> = {
    pg_order_id: input.orderId,
    pg_amount: String(input.amount),
    pg_currency: 'KZT',
    pg_description: input.description.slice(0, 1000),
    pg_result_url: input.resultUrl,
    pg_success_url: input.successUrl,
    pg_failure_url: input.failureUrl,
    pg_request_method: 'POST',
    pg_success_url_method: 'GET',
    pg_failure_url_method: 'GET',
    pg_lifetime: String(input.lifetimeSec ?? 3600),
    pg_language: input.language ?? 'ru',
    pg_user_id: input.userId,
  }
  if (input.email) params.pg_user_contact_email = input.email
  if (cfg.testing) params.pg_testing_mode = '1'
  if (input.recurringMonths && input.recurringMonths > 0) {
    params.pg_recurring_start = '1'
    params.pg_recurring_lifetime = String(Math.min(156, Math.max(1, Math.floor(input.recurringMonths))))
  }
  const r = await call(cfg, '/init_payment', params)
  if (!r.ok) return r
  const redirectUrl = r.data.pg_redirect_url
  if (!redirectUrl || !/^https:\/\//i.test(redirectUrl)) return { ok: false, code: 'no_redirect', description: 'No redirect URL in response' }
  return { ok: true, paymentId: r.data.pg_payment_id || '', redirectUrl }
}

export async function makeRecurringPayment(
  cfg: FreedomPayConfig,
  input: { profileId: string; orderId: string; amount: number; description: string; resultUrl: string },
): Promise<{ ok: true; paymentId: string } | FpFailure> {
  const params: Record<string, string> = {
    pg_recurring_profile: input.profileId,
    pg_order_id: input.orderId,
    pg_amount: String(input.amount),
    pg_description: input.description.slice(0, 1000),
    pg_result_url: input.resultUrl,
  }
  if (cfg.testing) params.pg_testing_mode = '1'
  const r = await call(cfg, '/make_recurring_payment', params)
  if (!r.ok) return r
  return { ok: true, paymentId: r.data.pg_payment_id || '' }
}

/**
 * Коды, после которых профиль больше не годится и повторять списание бессмысленно
 * (из документации): чужой профиль, первый платёж возвращён, профиль не найден.
 * 10000 («истёк или временная ошибка») сюда не входит: его повторяем до трёх раз.
 */
export const FATAL_RECURRING_CODES = new Set(['340', '91011', '9101', '94031'])
