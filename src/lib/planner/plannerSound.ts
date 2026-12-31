// Звук новой заявки в планировщике (просьба основателя 29.12): звенит прерывисто, пока сотрудник не коснётся
// экрана, но не дольше 10 секунд (31.12). Наружу ошибок не бросает: расписание важнее.
//
// Web Audio, а не <audio>: играет не только из касания и не занимает кнопки плеера на экране блокировки.
// iPhone, по документации MDN и коду WebKit:
// - до первого касания звука нет, а уход в фон переводит контекст в interrupted, и будить его надо самим;
// - тип transient это категория Ambient: сигнал звучит поверх чужой музыки и её не останавливает, но в
//   беззвучном режиме телефона молчит. Тип playback слышен и в беззвучном режиме, но обрывает чужую музыку, и
//   WebKit не сообщает ей, что можно продолжать. Поэтому transient.

import { keepAwake } from './keepAwake'
import { soundDebug } from './soundDebug'

export const SOUND_URL = '/sounds/planner-new-booking.mp3'
const STORAGE_KEY = 'planner_sound'

// resume() без разрешения браузера не падает, а висит.
const RESUME_WAIT_MS = 1_000
const LOAD_TIMEOUT_MS = 10_000
// Через столько после запуска время контекста обязано сдвинуться, иначе звука на самом деле нет.
const ALIVE_CHECK_MS = 1_000
// Заявку, пришедшую к спящему звуку, доигрываем, только если она свежая.
const MISSED_FOR_MS = 30_000
// mp3 длится 1,15 с и к концу затухает: между сигналами слышна пауза около секунды. Пять сигналов: начала
// через 0, 2, 4, 6 и 8 с, последний доигрывает на 9,15 с.
const SIGNAL_EVERY_MS = 2_000
const SIGNALS = 5
const RING_MS = SIGNAL_EVERY_MS * SIGNALS
// События, которые браузеры считают действием человека.
const GESTURES = ['pointerdown', 'touchstart', 'pointerup', 'touchend', 'click', 'keydown']
const GESTURE_LISTENER = { passive: true, capture: true }

// Конец касания: здесь телефон уже разрешает звук. touchend не годится: он приходит и после прокрутки.
const FULL_TOUCHES = ['pointerup', 'click', 'keydown']

// Звонок останавливает только начало касания. Конец того, что началось до звонка, не считается: этот человек
// заявку ещё не слышал. Щелчок с detail 0 приходит без касания (клавиатура, VoiceOver).
function isNewTouch(e: Event): boolean {
  if (e.type === 'keydown') return !(e as KeyboardEvent).repeat
  if (e.type === 'click') return (e as MouseEvent).detail === 0
  return e.type === 'pointerdown' || e.type === 'touchstart'
}

// checking: ждём браузер или файл звука. blocked: звук включён, но сейчас его не будет слышно.
export type SoundState = 'off' | 'checking' | 'on' | 'blocked'

// Последняя заявка (или пробный звук). once: хватит одного сигнала, человек у экрана.
// firstAt: когда начался первый сигнал, null: заявка ещё не звучала. doubtful: начался на контексте, которому не
// верим.
type Call = { at: number; once: boolean; firstAt: number | null; doubtful: boolean }

export type PlannerSound = {
  ring: () => void
  // Вызывать из нажатия: включение сразу играет звук, один раз. Выключение во время звонка только его
  // останавливает, звук остаётся включён (31.12).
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
  const awake = keepAwake()
  // iPhone и iPad: audioSession есть только у Safari, а на компьютере нет касаний.
  const phone = 'audioSession' in navigator && navigator.maxTouchPoints > 0
  let enabled = readEnabled()
  let stopped = false
  let context: AudioContext | null = null
  let buffer: AudioBuffer | null = null
  let call: Call | null = null
  let signals: AudioBufferSourceNode[] = []
  let waking: Promise<boolean> | null = null
  let ringing = false
  // Контекст уже играл: если теперь молчит, его усыпил браузер.
  let ran = false
  // Был фон: на iPhone после него контекст бывает running, часы идут, а звука нет, и узнать об этом неоткуда
  // (два сбоя 31.12). Не верим ему до первого касания, а в касании берём новый.
  let suspect = false
  // Мёртвый контекст уже меняли: второй подряд не меняем, ждём касания.
  let replaced = false
  let shown: SoundState | null = null
  // Касание кнопки звука уже остановило звонок: само нажатие звук не выключит.
  let hushedByButton = false
  // После context: строка рисуется сразу и спрашивает его.
  const debug = soundDebug(() => context)

  const ringsNow = () => !!call && !call.once && (ringing || (call.firstAt !== null && Date.now() - call.firstAt < RING_MS))
  const audible = () => enabled && !stopped && context?.state === 'running' && buffer !== null

  // Заявка есть, а звука нет: по этому признаку просьба коснуться становится плашкой (planner-form.css).
  function markMissed() {
    const missed = !stopped && shown === 'blocked' && !!call && (call.firstAt === null || call.doubtful)
    document.documentElement.toggleAttribute('data-planner-missed', missed)
  }

  function show(state: SoundState) {
    if (stopped) return
    const changed = state !== shown
    shown = state
    markMissed()
    if (!changed) return
    onState(state)
  }

  const showResult = () => show(audible() && !suspect ? 'on' : 'blocked')

  function doubt() {
    if (!phone || !context) return
    suspect = true
    if (enabled) show('blocked')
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
      if (enabled) showResult()
      return audible()
    })()
    return waking
  }

  function onContextChange() {
    debug.log('контекст')
    if (context?.state === 'running') ran = true
    if ((context?.state as string) === 'interrupted') doubt()
    if (!enabled || stopped) return
    if (audible()) {
      showResult()
      hushExpired()
      play()
      return
    }
    // Время контекста стоит, и оставшиеся сигналы прозвучали бы после возврата. Их заново назначит play().
    hush()
    // Звонок или другое приложение заняли звук. В фоне ждём возврата.
    if (document.visibilityState !== 'hidden') void wake()
  }

  function hush() {
    for (const signal of signals) {
      try {
        signal.stop()
        signal.disconnect()
      } catch { /* уже молчит */ }
    }
    signals = []
  }

  // Устройство могло уснуть без события: время контекста отстало, и звонок затянулся бы.
  function hushExpired() {
    if (call?.firstAt != null && Date.now() - call.firstAt >= RING_MS) hush()
  }

  // Назначает сигналы по часам контекста: таймеры в скрытой вкладке опаздывают. После перерыва назначает только
  // те, чьё время ещё не прошло.
  function play() {
    if (!context || !buffer || !call || signals.length) return
    const now = Date.now()
    if (call.firstAt === null && now - call.at >= MISSED_FOR_MS) return
    const mine = call
    const fresh = mine.firstAt === null
    const firstAt = mine.firstAt ??= now
    if (fresh) mine.doubtful = suspect
    const delays = Array.from({ length: mine.once ? 1 : SIGNALS }, (_, i) => firstAt + i * SIGNAL_EVERY_MS - now).filter(ms => ms >= 0)
    if (!delays.length) return
    const played = context
    const from = played.currentTime
    try {
      for (const delay of delays) {
        const signal = played.createBufferSource()
        signal.buffer = buffer
        signal.connect(played.destination)
        signal.start(from + delay / 1_000)
        signals.push(signal)
      }
    } catch { /* проверка ниже покажет, что звука нет */ }
    debug.log(`play ×${signals.length}${suspect ? ' под сомнением' : ''}`)
    setTimeout(hushExpired, RING_MS)
    // На iPhone после фона контекст бывает running, а звука нет. Такой меняем на новый: он попросит касания.
    setTimeout(() => {
      if (stopped || played !== context || played.state !== 'running' || played.currentTime > from) return
      debug.log('время стоит')
      // Заявку никто не слышал: на новом контексте она прозвучит с начала. Остаток прерванного звонка нет.
      if (call && (fresh || call !== mine)) call.firstAt = null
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

  async function ring(once: boolean) {
    if (!enabled || stopped) return
    hush()
    debug.log(once ? 'пробный' : 'ring')
    call = { at: Date.now(), once, firstAt: null, doubtful: false }
    if (ringing) return
    ringing = true
    replaced = false
    const ok = await wake()
    ringing = false
    if (ok) play()
    markMissed()
  }

  function closeContext() {
    hush()
    const old = context
    context = null
    ran = false
    suspect = false
    if (!old) return
    old.onstatechange = null
    try { void old.close().catch(() => {}) } catch { /* уже закрыт */ }
  }

  // Вызывать в конце касания. После фона Safari бывает не будит старый контекст даже по касанию, помогает только
  // новый (WebKit 276016). Немой, но running, меняем по той же причине.
  function dropAsleep() {
    if (!buffer || !(suspect || (ran && context?.state !== 'running'))) return
    debug.log('замена контекста')
    // Слышал ли её кто-нибудь, неизвестно: пусть прозвучит в касании один раз.
    if (call?.doubtful) call.firstAt = null
    closeContext()
  }

  // Человек остановил звонок. Одиночный сигнал не обрываем: он сам ответ на касание.
  function answer() {
    if (!call || call.once) return
    call.once = true
    hush()
  }

  // Человек коснулся экрана, звук есть, а заявка для сигнала уже старая: просить коснуться из-за неё больше незачем.
  function forgetOld() {
    if (call?.firstAt === null && Date.now() - call.at >= MISSED_FOR_MS) call = null
  }

  async function onGesture(e: Event) {
    debug.log(e.type)
    const onButton = !!(e.target as Element | null)?.closest?.('[data-planner-sound]')
    if (e.type === 'pointerdown' || e.type === 'keydown') hushedByButton = false
    if (isNewTouch(e)) {
      if (onButton && ringsNow()) hushedByButton = true
      answer()
    }
    // Кнопку звука ведёт её обработчик: иначе касание включило бы звук, а нажатие тут же его выключило.
    if (audible() && !suspect) forgetOld()
    if (!enabled || stopped || (audible() && !suspect) || onButton) return
    replaced = false
    if (FULL_TOUCHES.includes(e.type)) dropAsleep()
    if (audible()) return
    if (!await wake()) return
    play()
    forgetOld()
  }
  const onReturn = () => {
    debug.log(document.visibilityState)
    if (document.visibilityState === 'hidden') doubt()
    else if (enabled && !stopped && !audible()) void wake()
  }

  function choose(on: boolean) {
    enabled = on
    call = null
    hush()
    awake.set(on)
    if (on) {
      if (!audible()) show('checking')
      return
    }
    // Усыпляем сами: такой контекст проснётся.
    ran = false
    try {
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
  window.addEventListener('pagehide', doubt)
  show(enabled ? 'checking' : 'off')
  awake.set(enabled)
  if (enabled) void wake()

  return {
    ring: () => { void ring(false) },
    setEnabled(on) {
      if (stopped) return
      debug.log(on ? 'кнопка: включить' : 'кнопка: выключить')
      const onlyHush = !on && (hushedByButton || ringsNow())
      hushedByButton = false
      if (onlyHush) {
        answer()
        return
      }
      saveEnabled(on)
      choose(on)
      if (!on) return
      dropAsleep()
      void resume()
      void ring(true)
    },
    pollsHidden: audible,
    stop() {
      stopped = true
      awake.stop()
      debug.stop()
      for (const type of GESTURES) window.removeEventListener(type, onGesture, GESTURE_LISTENER)
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onReturn)
      window.removeEventListener('pageshow', onReturn)
      window.removeEventListener('pagehide', doubt)
      closeContext()
      markMissed()
    },
  }
}
