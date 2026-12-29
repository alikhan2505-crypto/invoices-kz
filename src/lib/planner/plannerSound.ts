// Звук новой заявки в планировщике (просьба основателя 29.12). Наружу ошибок не бросает: расписание важнее.
//
// Web Audio, а не <audio>: играет не только из касания и не занимает кнопки плеера на экране блокировки.
// iPhone, по документации MDN и коду WebKit:
// - до первого касания звука нет, а уход в фон переводит контекст в interrupted, и будить его надо самим;
// - тип transient это категория Ambient: сигнал звучит поверх чужой музыки и её не останавливает, но в
//   беззвучном режиме телефона молчит. Тип playback слышен и в беззвучном режиме, но обрывает чужую музыку, и
//   WebKit не сообщает ей, что можно продолжать. Поэтому transient.

export const SOUND_URL = '/sounds/planner-new-booking.mp3'
const STORAGE_KEY = 'planner_sound'

// resume() без разрешения браузера не падает, а висит.
const RESUME_WAIT_MS = 1_000
const LOAD_TIMEOUT_MS = 10_000
// Через столько после запуска время контекста обязано сдвинуться, иначе звука на самом деле нет.
const ALIVE_CHECK_MS = 1_000
// Заявку, пришедшую к спящему звуку, доигрываем по касанию, только если она свежая.
const MISSED_FOR_MS = 30_000
// События, которые браузеры считают действием человека.
const GESTURES = ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown']
const GESTURE_LISTENER = { passive: true, capture: true }

// checking: ждём браузер или файл звука. blocked: звук включён, но сейчас его не будет слышно.
export type SoundState = 'off' | 'checking' | 'on' | 'blocked'

export type PlannerSound = {
  ring: () => void
  // Вызывать из нажатия: включение сразу играет звук.
  setEnabled: (on: boolean) => void
  // Скрытую вкладку есть смысл опрашивать, только если звук из неё слышен.
  pollsHidden: () => boolean
  stop: () => void
}

function readEnabled(): boolean {
  try { return localStorage.getItem(STORAGE_KEY) !== 'off' } catch { return true }
}
function saveEnabled(on: boolean) {
  try { localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off') } catch { /* приватный режим: выбор до перезагрузки */ }
}

function createContext(onChange: () => void): AudioContext | null {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'transient'
  } catch { /* необязательно */ }
  try {
    const context = new AudioContext()
    context.onstatechange = onChange
    return context
  } catch {
    return null
  }
}

async function loadSound(context: AudioContext): Promise<AudioBuffer | null> {
  const limit = new AbortController()
  const timeout = setTimeout(() => limit.abort(), LOAD_TIMEOUT_MS)
  try {
    const res = await fetch(SOUND_URL, { signal: limit.signal })
    return res.ok ? await context.decodeAudioData(await res.arrayBuffer()) : null
  } catch {
    return null
  } finally {
    clearTimeout(timeout)
  }
}

export function startPlannerSound(onState: (state: SoundState) => void): PlannerSound {
  // Браузер без Web Audio: состояния нет, и страница кнопку не показывает.
  if (typeof AudioContext === 'undefined') return { ring() {}, setEnabled() {}, pollsHidden: () => false, stop() {} }
  let enabled = readEnabled()
  let stopped = false
  let context: AudioContext | null = null
  let buffer: AudioBuffer | null = null
  let source: AudioBufferSourceNode | null = null
  let waking: Promise<boolean> | null = null
  let ringing = false
  let missedAt = -Infinity
  // Мёртвый контекст уже меняли: второй подряд не меняем, ждём касания.
  let replaced = false
  let shown: SoundState | null = null

  const audible = () => enabled && !stopped && context?.state === 'running' && buffer !== null

  function show(state: SoundState) {
    if (stopped || state === shown) return
    shown = state
    onState(state)
  }

  // Синхронно: в касании браузер разрешает звук только до первого ожидания.
  function resume(): Promise<void> {
    context ??= createContext(onContextChange)
    if (!context || context.state === 'running') return Promise.resolve()
    try { return context.resume().catch(() => {}) } catch { return Promise.resolve() }
  }

  // Файл может грузиться долго, а запрет браузера уже известен: говорим о нём сразу.
  function showLoading() {
    if (enabled && !buffer) show(context?.state === 'running' ? 'checking' : 'blocked')
  }

  // Разбудить звук и показать на кнопке, что вышло на деле.
  function wake(): Promise<boolean> {
    const resumed = resume()
    if (context?.state === 'running') showLoading()
    waking ??= (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined
      await Promise.race([resumed, new Promise(ok => { timer = setTimeout(ok, RESUME_WAIT_MS) })])
      clearTimeout(timer)
      showLoading()
      if (context && !buffer) buffer = await loadSound(context)
      waking = null
      if (enabled) show(audible() ? 'on' : 'blocked')
      return audible()
    })()
    return waking
  }

  function onContextChange() {
    if (!enabled || stopped) return
    if (audible()) {
      show('on')
      playMissed()
    } else if (document.visibilityState !== 'hidden') {
      // Звонок или другое приложение заняли звук. В фоне ждём возврата.
      void wake()
    }
  }

  function play() {
    if (!context || !buffer) return
    missedAt = -Infinity
    try {
      source?.stop()
      source = context.createBufferSource()
      source.buffer = buffer
      source.connect(context.destination)
      source.start()
    } catch { /* проверка ниже покажет, что звука нет */ }
    // На iPhone после фона контекст бывает running, а звука нет. Такой меняем на новый: он попросит касания.
    const played = context
    const from = played.currentTime
    setTimeout(() => {
      if (stopped || played !== context || played.state !== 'running' || played.currentTime > from) return
      missedAt = Date.now()
      closeContext()
      if (!enabled) return
      if (replaced) {
        show('blocked')
        return
      }
      replaced = true
      void wake()
    }, ALIVE_CHECK_MS)
  }

  function playMissed() {
    if (Date.now() - missedAt < MISSED_FOR_MS) play()
  }

  async function ring() {
    if (!enabled || stopped || ringing) return
    ringing = true
    replaced = false
    const ok = await wake()
    ringing = false
    if (!enabled || stopped) return
    if (ok) play()
    else missedAt = Date.now()
  }

  function closeContext() {
    const old = context
    context = null
    if (!old) return
    old.onstatechange = null
    try { void old.close().catch(() => {}) } catch { /* уже закрыт */ }
  }

  async function onGesture(e: Event) {
    // Кнопку звука ведёт её обработчик: иначе касание включило бы звук, а нажатие тут же его выключило.
    if (!enabled || stopped || audible() || (e.target as Element | null)?.closest?.('[data-planner-sound]')) return
    replaced = false
    if (await wake()) playMissed()
  }
  const onReturn = () => {
    if (enabled && !stopped && !audible() && document.visibilityState !== 'hidden') void wake()
  }

  function choose(on: boolean) {
    enabled = on
    missedAt = -Infinity
    if (on) {
      if (!audible()) show('checking')
      return
    }
    try {
      source?.stop()
      void context?.suspend().catch(() => {})
    } catch { /* уже молчит */ }
    show('off')
  }

  // Выбор сделали в другой вкладке (key null: хранилище очистили целиком). Пробный звук уже прозвучал там.
  function onStorage(e: StorageEvent) {
    if (e.key !== STORAGE_KEY && e.key !== null) return
    const on = readEnabled()
    if (on === enabled) return
    choose(on)
    if (on) void wake()
  }

  for (const type of GESTURES) window.addEventListener(type, onGesture, GESTURE_LISTENER)
  window.addEventListener('storage', onStorage)
  document.addEventListener('visibilitychange', onReturn)
  window.addEventListener('pageshow', onReturn)
  show(enabled ? 'checking' : 'off')
  if (enabled) void wake()

  return {
    ring: () => { void ring() },
    setEnabled(on) {
      if (stopped) return
      saveEnabled(on)
      choose(on)
      if (!on) return
      void resume()
      void ring()
    },
    pollsHidden: audible,
    stop() {
      stopped = true
      for (const type of GESTURES) window.removeEventListener(type, onGesture, GESTURE_LISTENER)
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('pageshow', onReturn)
      closeContext()
    },
  }
}
