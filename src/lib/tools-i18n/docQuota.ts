import { useCallback, useEffect, useState } from 'react'
import type { DocQuotaTool } from '@/lib/toolQuota'
import { mightHaveStoredSession } from '@/lib/hasStoredSession'

// Клиентская сторона квартального лимита Счёта, АВР и накладной
// (/api/tools/doc-quota, решение основателя 15.10.2026 — «как в КП»): по 3
// документа на IP в квартал, считает СЕРВЕР. Раньше счётчик жил в localStorage
// и обнулялся каждый день — его стирала одна кнопка «очистить данные сайта».
// Только для клиентских компонентов (хук useState/useEffect).
//
// Пакет документов (29.11.2026): у вошедшего запросы идут с токеном, и сервер
// добавляет остаток пакета (credits, creditsUntil); после бесплатных документ
// тратится из пакета. Тот же разбор использует КП (/api/tools/kp/quota).

/** Лимит по умолчанию — пока сервер не ответил (совпадает с DOC_TOOL_QUARTER_LIMIT). */
export const DOC_QUOTA_DEFAULT_LIMIT = 3

export type DocQuota = {
  remaining: number
  limit: number
  resetsAt: string
  /** Остаток пакета документов; есть только у вошедшего (запрос с токеном). */
  credits?: number
  /** Конец пакета (ISO); null — пакета нет. */
  creditsUntil?: string | null
}

/** Ответ сервера → квота; null, если ответ не похож на квоту. */
export function parseDocQuota(data: unknown): DocQuota | null {
  const d = data as Partial<DocQuota> | null
  if (!d || typeof d.remaining !== 'number' || typeof d.resetsAt !== 'string') return null
  return {
    remaining: Math.max(0, d.remaining),
    limit: typeof d.limit === 'number' ? d.limit : DOC_QUOTA_DEFAULT_LIMIT,
    resetsAt: d.resetsAt,
    ...(typeof d.credits === 'number' ? { credits: Math.max(0, d.credits) } : {}),
    ...(typeof d.creditsUntil === 'string' || d.creditsUntil === null ? { creditsUntil: d.creditsUntil } : {}),
  }
}

/**
 * Новый ответ квоты поверх прежнего. Ответ на бесплатный документ не несёт остаток
 * пакета (сервер не спрашивает пакет, пока есть бесплатные): без слияния пакет
 * «пропадал» бы после третьего бесплатного, и блок лимита предлагал бы купить ещё.
 */
export function mergeQuota(prev: DocQuota | null, next: DocQuota): DocQuota {
  if (next.credits !== undefined || !prev || prev.credits === undefined) return next
  return { ...next, credits: prev.credits, creditsUntil: prev.creditsUntil ?? null }
}

/** Бесплатные кончились и пакета нет: показываем блок «лимит исчерпан». */
export function quotaExhausted(q: DocQuota | null): boolean {
  return q !== null && q.remaining <= 0 && !((q.credits ?? 0) > 0)
}

/**
 * Заголовок Authorization вошедшего (для остатка пакета). Аноним — пусто, и
 * supabase-js даже не грузится (как в useToolSession). Сбой — тоже пусто:
 * без токена сервер просто считает только бесплатные.
 */
export async function toolAuthHeaders(): Promise<Record<string, string>> {
  const token = await toolAccessToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

/**
 * Токен сессии вошедшего или undefined (аноним, сбой). Тот же разбор, что у
 * toolAuthHeaders. Нужен событию doc из инструмента (21.12.2026): с токеном сервер
 * пишет user_id, и подсказка «Акт к счёту» видит, что человек уже сделал акт.
 */
export async function toolAccessToken(): Promise<string | undefined> {
  try {
    if (!mightHaveStoredSession()) return undefined
    const { supabase } = await import('@/lib/supabase')
    const { data: { session } } = await supabase.auth.getSession()
    return session?.access_token || undefined
  } catch {
    return undefined
  }
}

/** GET остатка: бесплатные на этот квартал и, у вошедшего, пакет. null — не пришёл. */
export async function fetchQuota(url: string): Promise<DocQuota | null> {
  try {
    const res = await fetch(url, { cache: 'no-store', headers: await toolAuthHeaders() })
    return res.ok ? parseDocQuota(await res.json()) : null
  } catch {
    return null
  }
}

/**
 * Остаток на этот квартал при открытии страницы. null — ещё не пришёл (или
 * сервер не ответил): подсказку не рисуем, а кнопка всё равно спросит сервер.
 * reload — перечитать (например, после покупки пакета).
 */
export function useDocQuota(tool: DocQuotaTool) {
  return useQuota(`/api/tools/doc-quota?tool=${tool}`)
}

export function useQuota(url: string) {
  const [quota, setQuota] = useState<DocQuota | null>(null)
  const reload = useCallback(async (): Promise<DocQuota | null> => {
    const q = await fetchQuota(url)
    if (q) setQuota(q)
    return q
  }, [url])
  useEffect(() => {
    let cancelled = false
    fetchQuota(url).then(q => { if (!cancelled) setQuota(q) })
    return () => { cancelled = true }
  }, [url])
  return [quota, setQuota, reload] as const
}

export type DocClaim =
  | { kind: 'ok'; quota: DocQuota }
  | { kind: 'limit'; quota: DocQuota | null }
  | { kind: 'error' }

/** Занять один документ на сервере ДО генерации. 'error' — сеть/503: документ не делаем. */
export async function claimDocSlot(tool: DocQuotaTool): Promise<DocClaim> {
  return claimQuota('/api/tools/doc-quota', { tool })
}

export async function claimQuota(url: string, body?: unknown): Promise<DocClaim> {
  try {
    const res = await fetch(url, {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json', ...(await toolAuthHeaders()) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    })
    const data = await res.json().catch(() => null)
    if (res.ok) {
      const quota = parseDocQuota(data)
      return quota ? { kind: 'ok', quota } : { kind: 'error' }
    }
    if (res.status === 429 && (data as { error?: unknown } | null)?.error === 'limit') {
      return { kind: 'limit', quota: parseDocQuota(data) }
    }
    return { kind: 'error' }
  } catch {
    return { kind: 'error' }
  }
}
