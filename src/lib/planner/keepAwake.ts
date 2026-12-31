// Экран не гаснет, пока планировщик открыт и виден, а звук новых заявок включён (сбой 31.12: телефон уснул, и
// заявка пришла без звука). Screen Wake Lock: Safari с iOS 16.4, на значке с экрана «Домой» с 18.4. Кнопку
// блокировки и режим энергосбережения не обходит, тогда просто ничего не происходит.

// Safari даёт первую блокировку только из касания, дальше и без него (WebKit, WakeLock.cpp).
const TOUCHES = ['pointerup', 'touchend', 'click', 'keydown']
const TOUCH_LISTENER = { passive: true, capture: true }
// Система отпустила сама, хотя экран виден: просим снова, но не вплотную.
const RETRY_MS = 5_000

export function keepAwake() {
  let wanted = false
  let asking = false
  let lock: WakeLockSentinel | null = null

  async function ask() {
    if (!wanted || asking || lock || document.visibilityState === 'hidden') return
    asking = true
    try {
      const got = await navigator.wakeLock?.request('screen')
      if (got && !wanted) void got.release().catch(() => {})
      else if (got && !got.released) {
        lock = got
        got.addEventListener('release', () => {
          if (lock !== got) return
          lock = null
          setTimeout(ask, RETRY_MS)
        }, { once: true })
      }
    } catch { /* нет касания, мало заряда: попросим при следующем касании или возврате */ }
    asking = false
  }

  function set(on: boolean) {
    wanted = on
    if (on) {
      void ask()
      return
    }
    const old = lock
    lock = null
    void old?.release().catch(() => {})
  }

  const onEvent = () => { void ask() }
  for (const type of TOUCHES) window.addEventListener(type, onEvent, TOUCH_LISTENER)
  document.addEventListener('visibilitychange', onEvent)

  return {
    set,
    stop() {
      set(false)
      for (const type of TOUCHES) window.removeEventListener(type, onEvent, TOUCH_LISTENER)
      document.removeEventListener('visibilitychange', onEvent)
    },
  }
}
