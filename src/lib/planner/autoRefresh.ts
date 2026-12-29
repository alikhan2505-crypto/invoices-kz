// Самообновление экрана (просьба основателя 29.12: «чтобы автоматически сразу появлялось»).
// Опрос, а не Supabase Realtime: вход в планировщик свой, по подписанной куке. Без React: время, сеть и
// видимость вкладки проверяются тестами. Правила:
// - запрос в пути всегда один, ответ заменённого запроса на экран не попадает;
// - экраном пользуются: шаг 10 секунд; стоит без касаний: 30 секунд, а касание или возврат сразу дают свежее;
// - во время действия человека опроса нет; в скрытой вкладке тоже нет, а если из неё слышен звук новой заявки
//   (pollHidden), то раз в 60 секунд;
// - сбой оставляет прежние данные и не останавливает опрос; 401 останавливает его до проверки входа.

const REFRESH_INTERVAL_MS = 10_000
// Планшет на стойке открыт весь день: каждый опрос это вызов функции и запросы к базе, а они не бесплатны.
const IDLE_INTERVAL_MS = 30_000
// Скрытая вкладка со звуком. Чаще браузер скрытым вкладкам таймеры и не даёт.
const HIDDEN_INTERVAL_MS = 60_000
// Столько после открытия, возврата или касания экран считается занятым.
const ACTIVE_FOR_MS = 3 * 60_000
// Первый сбой подряд повторяем раньше: сразу после возврата в приложение сеть телефона часто ещё не готова.
const RETRY_MS = 3_000
const REQUEST_TIMEOUT_MS = 15_000
// Действие дольше фонового запроса: подтверждение заявки ещё пишет клиенту в мессенджер.
const ACTION_TIMEOUT_MS = 30_000
// Возврат в приложение даёт несколько событий подряд: свежий запрос не заменяем.
const WAKE_KEEP_REQUEST_MS = 3_000
// Палец уже отпущен (или начал прокрутку): ответ не сдвинет карточку, пока её нажимают.
const TOUCH_EVENTS = ['pointerup', 'pointercancel', 'keydown']
const TOUCH_LISTENER = { passive: true, capture: true }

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

export function startAutoRefresh<T>({ load, apply, onUnauthorized, pollHidden = () => false }: {
  // hidden: экрана никто не видит, хватит самого лёгкого ответа.
  load: (signal: AbortSignal, info: { background: boolean; hidden: boolean }) => Promise<T>
  // background: обновление само по себе, а не после действия человека.
  apply: (data: T, info: { background: boolean }) => void
  onUnauthorized: () => Promise<void> | void
  // Опрашивать ли скрытую вкладку. Спрашиваем каждый раз: звук могли выключить, а телефон его усыпляет.
  pollHidden?: () => boolean
}): AutoRefresh {
  type Request = { abort: AbortController; startedAt: number; background: boolean; done: Promise<void> }
  let current: Request | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let actions = 0
  let failures = 0
  let freshAt = -Infinity
  // Когда закончился последний запрос, удачный или нет: шаг считается от него.
  let settledAt = Date.now()
  let activeAt = Date.now()
  let checkingLogin = false
  let stopped = false

  const visible = () => document.visibilityState !== 'hidden'
  const idle = () => Date.now() - activeAt >= ACTIVE_FOR_MS
  const halted = () => stopped || checkingLogin || actions > 0
  const paused = () => halted() || (!visible() && !pollHidden())

  function cancelCurrent() {
    const old = current
    current = null
    old?.abort.abort()
  }

  function schedule() {
    clearTimeout(timer)
    if (halted()) return
    const step = !visible() ? HIDDEN_INTERVAL_MS : failures === 1 ? RETRY_MS : idle() ? IDLE_INTERVAL_MS : REFRESH_INTERVAL_MS
    // Остаток шага, а не весь: частые уходы и возвраты иначе откладывали бы опрос без конца.
    const due = settledAt + step - Date.now()
    // Скрытая вкладка без звука сервер не спрашивает, но таймер держит: звук мог ещё грузиться или ненадолго
    // уснуть, и сообщить об этом некому.
    const left = due <= 0 && paused() ? step : Math.min(step, Math.max(0, due))
    timer = setTimeout(() => { if (paused()) schedule(); else void request(true) }, left)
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
      result = { data: await Promise.race([load(signal, { background: mine.background, hidden: !visible() }), aborted]) }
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
    settledAt = Date.now()
    if ('data' in result) {
      failures = 0
      freshAt = settledAt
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
    settledAt = Date.now()
    schedule()
  }

  function wake(force: boolean) {
    if (paused() || !visible()) return
    const now = Date.now()
    if (!force && current && now - current.startedAt < WAKE_KEEP_REQUEST_MS) return
    if (!force && !current && now - freshAt < REFRESH_INTERVAL_MS) {
      // Таймер мог быть снят уходом в фон: без этого опрос больше не начнётся.
      schedule()
      return
    }
    void request(true)
  }

  // Касание или клавиша: экраном снова пользуются.
  function onTouch() {
    const wasIdle = idle()
    activeAt = Date.now()
    if (!wasIdle || current || paused()) return
    if (activeAt - settledAt >= REFRESH_INTERVAL_MS) void request(true)
    else schedule()
  }

  const onReturn = () => { activeAt = Date.now(); wake(false) }
  const onOnline = () => wake(true)
  const onVisibility = () => { if (visible()) onReturn(); else schedule() }
  document.addEventListener('visibilitychange', onVisibility)
  window.addEventListener('pageshow', onReturn)
  window.addEventListener('focus', onReturn)
  window.addEventListener('online', onOnline)
  for (const type of TOUCH_EVENTS) window.addEventListener(type, onTouch, TOUCH_LISTENER)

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
      for (const type of TOUCH_EVENTS) window.removeEventListener(type, onTouch, TOUCH_LISTENER)
    },
  }
}
