// Самообновление экрана (просьба основателя 29.12: «чтобы автоматически сразу появлялось»).
// Опрос, а не Supabase Realtime: вход в планировщик свой, по подписанной куке. Без React: время, сеть и
// видимость вкладки проверяются тестами. Правила:
// - запрос в пути всегда один, ответ заменённого запроса на экран не попадает;
// - в скрытой вкладке и во время действия человека опроса нет;
// - сбой оставляет прежние данные и не останавливает опрос; 401 останавливает его до проверки входа.

export const REFRESH_INTERVAL_MS = 10_000
// Первый сбой подряд повторяем раньше: сразу после возврата в приложение сеть телефона часто ещё не готова.
const RETRY_MS = 3_000
const REQUEST_TIMEOUT_MS = 15_000
// Действие дольше фонового запроса: подтверждение заявки ещё пишет клиенту в мессенджер.
const ACTION_TIMEOUT_MS = 30_000
// Возврат в приложение даёт несколько событий подряд: свежий запрос не заменяем, свежие данные не перезапрашиваем.
const WAKE_KEEP_REQUEST_MS = 3_000
const WAKE_FRESH_DATA_MS = 1_000

export class UnauthorizedError extends Error {
  constructor() {
    super('unauthorized')
    this.name = 'UnauthorizedError'
  }
}

export type AutoRefresh = {
  // Действие человека: фон молчит, пока оно идёт, а после него данные запрашиваются заново.
  // Завершается, когда свежие данные уже на экране (или запрос за ними не удался).
  // signal отдать в fetch: без связи запрос мог бы висеть минутами, и всё это время фон молчал бы. Обрыв не
  // значит, что сервер ничего не сделал: что вышло на деле, покажут свежие данные.
  act: <R>(action: (signal: AbortSignal) => Promise<R>) => Promise<R>
  stop: () => void
}

export function startAutoRefresh<T>({ load, apply, onUnauthorized }: {
  load: (signal: AbortSignal) => Promise<T>
  // background: обновление само по себе, а не после действия человека.
  apply: (data: T, info: { background: boolean }) => void
  onUnauthorized: () => Promise<void> | void
}): AutoRefresh {
  type Request = { abort: AbortController; startedAt: number; background: boolean; done: Promise<void> }
  let current: Request | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let actions = 0
  let failures = 0
  let freshAt = -Infinity
  let checkingLogin = false
  let stopped = false

  const visible = () => document.visibilityState !== 'hidden'
  const paused = () => stopped || checkingLogin || actions > 0 || !visible()

  function cancelCurrent() {
    const old = current
    current = null
    old?.abort.abort()
  }

  function schedule() {
    clearTimeout(timer)
    if (paused()) return
    timer = setTimeout(() => { void request(true) }, failures === 1 ? RETRY_MS : REFRESH_INTERVAL_MS)
  }

  function request(background: boolean): Promise<void> {
    clearTimeout(timer)
    cancelCurrent()
    const mine: Request = { abort: new AbortController(), startedAt: Date.now(), background, done: Promise.resolve() }
    current = mine
    mine.done = receive(mine)
    return mine.done
  }

  async function receive(mine: Request) {
    const { signal } = mine.abort
    const timeout = setTimeout(() => mine.abort.abort(), REQUEST_TIMEOUT_MS)
    const aborted = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
    let result: { data: T } | { error: unknown }
    try {
      result = { data: await Promise.race([load(signal), aborted]) }
    } catch (error) {
      result = { error }
    }
    clearTimeout(timeout)
    if (current !== mine) {
      // Запрос заменён более новым: кто ждал этого, дождётся того.
      await (current as Request | null)?.done
      return
    }
    current = null
    if ('data' in result) {
      failures = 0
      freshAt = Date.now()
      apply(result.data, { background: mine.background })
    } else if (result.error instanceof UnauthorizedError) {
      void checkLogin()
      return
    } else {
      failures++
    }
    schedule()
  }

  // Вход истёк: проверяет его страница (она же покажет экран входа и этим вызовет stop). Если проверка сама
  // оборвалась, спросим снова через обычный шаг.
  async function checkLogin() {
    checkingLogin = true
    clearTimeout(timer)
    try {
      await onUnauthorized()
    } catch { /* нет связи: экран остаётся как есть */ }
    checkingLogin = false
    failures = 0
    schedule()
  }

  function wake(force: boolean) {
    if (paused()) return
    const now = Date.now()
    if (!force && current && now - current.startedAt < WAKE_KEEP_REQUEST_MS) return
    if (!force && !current && now - freshAt < WAKE_FRESH_DATA_MS) {
      // Таймер мог быть снят уходом в фон: без этого опрос больше не начнётся.
      schedule()
      return
    }
    void request(true)
  }

  const onReturn = () => wake(false)
  const onOnline = () => wake(true)
  const onVisibility = () => { if (visible()) wake(false); else clearTimeout(timer) }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pageshow', onReturn)
  window.addEventListener('focus', onReturn)
  window.addEventListener('online', onOnline)

  void request(true)

  return {
    async act(action) {
      actions++
      clearTimeout(timer)
      // Ответ, запрошенный до действия, его результата не знает. Запрос после соседнего действия не трогаем.
      if (current?.background) cancelCurrent()
      const limit = new AbortController()
      const timeout = setTimeout(() => limit.abort(), ACTION_TIMEOUT_MS)
      try {
        return await action(limit.signal)
      } finally {
        clearTimeout(timeout)
        if (!stopped && !checkingLogin) await request(false)
        actions--
        schedule()
      }
    },
    stop() {
      stopped = true
      clearTimeout(timer)
      cancelCurrent()
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', onReturn)
      window.removeEventListener('focus', onReturn)
      window.removeEventListener('online', onOnline)
    },
  }
}
