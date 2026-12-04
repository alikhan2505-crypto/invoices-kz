'use client'
// src/lib/crm/client/useLoad.ts
// Загрузка данных экрана с тремя явными состояниями: ещё не знаем, не удалось, данные. Ответ
// старого запроса (сменили месяц, ушли со страницы) никогда не перекрывает новый.

import { useCallback, useEffect, useState } from 'react'

export type Load<T> = { status: 'loading' } | { status: 'error' } | { status: 'ready'; data: T }

interface Settled<T> {
  key: string
  attempt: number
  result: Exclude<Load<T>, { status: 'loading' }>
}

/**
 * Загружает заново, когда меняется key (он описывает все входные данные load). Пока ответа для
 * нового key нет, возвращает loading, а не данные прошлого. key = null: загружать нечего.
 * retry() перечитывает тот же key: прежние данные остаются на экране, refreshing = true.
 */
export function useLoad<T>(
  key: string | null,
  load: () => Promise<T>,
): { state: Load<T>; refreshing: boolean; retry: () => void } {
  const [attempt, setAttempt] = useState(0)
  const [settled, setSettled] = useState<Settled<T> | null>(null)

  useEffect(() => {
    if (key === null) return
    let alive = true
    load().then(
      (data) => {
        if (alive) setSettled({ key, attempt, result: { status: 'ready', data } })
      },
      (e: unknown) => {
        console.error('crm load failed:', key, e instanceof Error ? e.message : e)
        if (alive) setSettled({ key, attempt, result: { status: 'error' } })
      },
    )
    return () => {
      alive = false
    }
    // load намеренно не в зависимостях: он новый на каждой отрисовке, его входы описывает key
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  if (settled === null || settled.key !== key) return { state: { status: 'loading' }, refreshing: false, retry }
  if (settled.attempt === attempt) return { state: settled.result, refreshing: false, retry }
  return settled.result.status === 'ready'
    ? { state: settled.result, refreshing: true, retry }
    : { state: { status: 'loading' }, refreshing: false, retry }
}
