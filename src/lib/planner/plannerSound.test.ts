// @vitest-environment happy-dom
// Звук новой заявки: разрешение браузера, засыпание на iPhone, выбор на устройстве (просьба основателя 29.12),
// прерывистый звонок до касания, но не дольше 10 секунд (31.12).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { startPlannerSound, SOUND_URL, type PlannerSound, type SoundState } from './plannerSound'
import { proxy } from '@/proxy'

let contexts: FakeContext[]
let allowed: boolean // браузер разрешает звук
let frozen: boolean // контекст «играет», но время стоит (бывает на iPhone после фона)
let heard: { from: number; to: number | null }[] // что слышно на деле, в мс от начала теста
let t0: number
let states: SoundState[]
let sound: PlannerSound | null
let fetchOk: boolean
let loadMs: number // сколько грузится файл звука
let hidden: boolean

const SIGNAL_S = 1.15 // длина mp3
class FakeNode {
  buffer: { duration: number } | null = null
  private at: number | null = null
  private stoppedAt = Infinity
  private connected = false
  sound: { from: number; to: number | null } | null = null
  constructor(private context: FakeContext) {}
  connect() { this.connected = true }
  disconnect() { this.connected = false; listen() }
  start(when = 0) {
    expect(this.context.state).toBe('running')
    expect(this.at).toBeNull()
    this.at = Math.max(when, this.context.currentTime)
    listen()
  }
  stop(when = 0) {
    if (this.at === null) throw new Error('InvalidStateError')
    this.stoppedAt = Math.max(when, this.context.currentTime)
    listen()
  }
  audible() {
    const now = this.context.currentTime
    return this.connected && this.at !== null && !this.context.mute && this.context.runs() && now >= this.at - 1e-6
      && now < Math.min(this.at + this.buffer!.duration, this.stoppedAt) - 1e-6
  }
}

class FakeContext {
  state = 'suspended'
  destination = {}
  onstatechange: (() => void) | null = null
  nodes: FakeNode[] = []
  private played = 0 // время контекста копится, только пока он играет
  private since = 0
  waiting: (() => void)[] = []
  mute = false // running, часы идут, а звука нет: на iPhone бывает после фона
  broken = false // WebKit 276016: после фона resume() не помогает и в касании
  constructor() { contexts.push(this) }
  private stuck = false
  runs() { return this.state === 'running' && !frozen && !this.stuck }
  // Время этого контекста встало или пошло дальше, а события об этом нет.
  stick(stuck: boolean) { this.played = this.currentTime; this.stuck = stuck; this.since = Date.now(); listen() }
  get currentTime() { return this.played + (this.runs() ? (Date.now() - this.since) / 1000 : 0) }
  set(state: string) {
    this.played = this.currentTime
    this.state = state
    this.since = Date.now()
    listen()
    this.onstatechange?.()
  }
  // Как в браузере: без разрешения обещание просто висит.
  resume() {
    return new Promise<void>(ok => {
      const done = () => { if (this.state !== 'closed') this.set('running'); ok() }
      if (this.broken) return
      if (allowed) queueMicrotask(done)
      else this.waiting.push(done)
    })
  }
  async suspend() { this.set('suspended') }
  async close() { this.set('closed') }
  async decodeAudioData() { return { duration: SIGNAL_S } }
  createBufferSource() { const node = new FakeNode(this); this.nodes.push(node); return node }
}

// «Ухо»: отмечает, когда сигнал стал слышен и когда смолк.
function listen() {
  const now = Date.now() - t0
  for (const node of contexts.flatMap(c => c.nodes)) {
    const on = node.audible()
    if (on && !node.sound) heard.push(node.sound = { from: now, to: null })
    if (!on && node.sound) { node.sound.to ??= now; node.sound = null }
  }
}

const STEP = 50
async function tick(ms = 0) {
  for (let left = ms; left > 0; left -= STEP) { await vi.advanceTimersByTimeAsync(Math.min(STEP, left)); listen() }
  await vi.advanceTimersByTimeAsync(0)
  listen()
}
const starts = () => heard.map(h => h.from)
const sounding = () => heard.filter(h => h.to === null).length
const last = () => states.at(-1)
const start = () => { sound = startPlannerSound(s => { states.push(s) }) }
const send = (type: string, target: EventTarget = document.body) => target.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }))
const press = (target?: EventTarget) => send('pointerdown', target)
// Отпустили палец: на телефоне браузер разрешает звук только здесь, а не в начале касания.
function release(target: EventTarget = document.body) {
  allowed = true
  send('pointerup', target)
  send('touchend', target)
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
}
function touch(target?: EventTarget) { press(target); release(target) }
function setHidden(v: boolean) { hidden = v; document.dispatchEvent(new Event('visibilitychange')) }

beforeEach(() => {
  vi.useFakeTimers()
  contexts = []; allowed = true; frozen = false; heard = []; t0 = Date.now(); states = []; sound = null; fetchOk = true; loadMs = 0; hidden = false
  localStorage.clear()
  vi.stubGlobal('AudioContext', FakeContext)
  vi.stubGlobal('fetch', vi.fn(async () => {
    if (loadMs) await new Promise(ok => setTimeout(ok, loadMs))
    return { ok: fetchOk, arrayBuffer: async () => new ArrayBuffer(8) }
  }))
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: { type: 'auto' } })
})
afterEach(() => { sound?.stop(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('браузер разрешил звук', () => {
  it('по умолчанию включён, две заявки разом дают один звонок', async () => {
    start(); await tick()
    expect(last()).toBe('on')
    expect(heard).toHaveLength(0)
    sound!.ring(); sound!.ring(); await tick()
    expect(heard).toHaveLength(1)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect((fetch as unknown as { mock: { calls: string[][] } }).mock.calls[0][0]).toBe(SOUND_URL)
  })

  it('короткий сигнал поверх чужой музыки, а не вместо неё', async () => {
    start(); await tick()
    expect((navigator as unknown as { audioSession: { type: string } }).audioSession.type).toBe('transient')
  })

  it('выключили: не звучит, выбор запомнен; включили: сразу слышно, какой он', async () => {
    start(); await tick()
    sound!.setEnabled(false); await tick()
    expect(last()).toBe('off')
    sound!.ring(); await tick()
    expect(heard).toHaveLength(0)
    expect(localStorage.getItem('planner_sound')).toBe('off')
    sound!.stop(); start(); await tick()
    expect(states.at(-1)).toBe('off')
    sound!.setEnabled(true); await tick()
    expect(heard).toHaveLength(1)
    expect(last()).toBe('on')
    expect(localStorage.getItem('planner_sound')).toBe('on')
  })

  it('приватный режим: хранилище недоступно, звук работает', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    start(); await tick()
    expect(() => { sound!.setEnabled(false); sound!.setEnabled(true) }).not.toThrow()
    await tick()
    expect(heard).toHaveLength(1)
  })
})

describe('браузер звук пока не даёт', () => {
  beforeEach(() => { allowed = false })

  it('кнопка честно говорит об этом, первое касание любого места включает', async () => {
    start(); await tick()
    expect(last()).not.toBe('on')
    await tick(1_000)
    expect(last()).toBe('blocked')
    touch(); await tick()
    expect(last()).toBe('on')
    expect(heard).toHaveLength(0)
  })

  it('заявка пришла до касания: звучит при касании один раз', async () => {
    start(); await tick(1_000)
    sound!.ring(); await tick(1_000)
    expect(heard).toHaveLength(0)
    await tick(5_000)
    touch(); await tick()
    expect(heard).toHaveLength(1)
    touch(); await tick()
    expect(heard).toHaveLength(1)
  })

  it('коснулись через несколько минут: старая заявка уже не звучит', async () => {
    start(); await tick(1_000)
    sound!.ring(); await tick(200_000)
    touch(); await tick()
    expect(heard).toHaveLength(0)
    expect(last()).toBe('on')
  })

  it('касание самой кнопки решает её обработчик: звук включается, а не выключается', async () => {
    const button = document.createElement('button')
    button.setAttribute('data-planner-sound', '')
    document.body.appendChild(button)
    start(); await tick(1_000)
    touch(button); await tick()
    expect(last()).toBe('blocked')
    sound!.setEnabled(true); await tick()
    expect(last()).toBe('on')
    expect(heard).toHaveLength(1)
    button.remove()
  })
})

// Замечания ревью 29.12: пока mp3 грузился, кнопка выглядела включённой, а нажатие выключало звук насовсем.
describe('медленная сеть', () => {
  beforeEach(() => { loadMs = 5_000 })

  it('звук запрещён: просьба коснуться не ждёт загрузки файла', async () => {
    allowed = false
    start(); await tick(1_000)
    expect(states).toEqual(['checking', 'blocked'])
  })

  it('коснулись, пока файл ещё грузится: больше не просим, а когда загрузился, звук включён', async () => {
    allowed = false
    start(); await tick(2_000)
    touch(); await tick()
    expect(last()).toBe('checking')
    await tick(4_000)
    expect(states).toEqual(['checking', 'blocked', 'checking', 'on'])
  })

  it('нажали на кнопку во время проверки: звук остаётся включён и звучит один раз', async () => {
    start(); await tick(500)
    expect(last()).toBe('checking')
    sound!.setEnabled(true); sound!.setEnabled(true); await tick(6_000)
    expect(last()).toBe('on')
    expect(heard).toHaveLength(1)
    expect(localStorage.getItem('planner_sound')).toBe('on')
  })

  it('был выключен, включили: кнопка отвечает сразу, а не после загрузки', async () => {
    localStorage.setItem('planner_sound', 'off')
    start(); await tick()
    sound!.setEnabled(true)
    expect(last()).toBe('checking')
    await tick(5_100)
    expect(last()).toBe('on')
    expect(heard).toHaveLength(1)
  })
})

describe('выбор сделан в другой вкладке', () => {
  // Событие storage браузер шлёт только остальным вкладкам.
  function choose(v: string, key = 'planner_sound') {
    localStorage.setItem(key, v)
    window.dispatchEvent(new StorageEvent('storage', { key, newValue: v }))
  }

  it('выключили там: молчит и здесь, скрытая вкладка сервер не спрашивает; включили: без пробного звука', async () => {
    start(); await tick()
    choose('off'); await tick()
    expect(last()).toBe('off')
    expect(sound!.pollsHidden()).toBe(false)
    sound!.ring(); await tick()
    expect(heard).toHaveLength(0)
    choose('on'); await tick()
    expect(last()).toBe('on')
    expect(heard).toHaveLength(0)
    sound!.ring(); await tick()
    expect(heard).toHaveLength(1)
  })

  it('чужой ключ и событие после stop ничего не меняют', async () => {
    start(); await tick()
    choose('off', 'planner_theme'); await tick()
    expect(last()).toBe('on')
    sound!.stop()
    choose('off'); await tick()
    expect(last()).toBe('on')
  })
})

describe('браузер усыпил звук в фоне', () => {
  it('возврат в приложение: звук оживает сам, заявка звучит', async () => {
    start(); await tick()
    setHidden(true); contexts[0].set('interrupted'); await tick(60_000)
    expect(states).not.toContain('blocked')
    setHidden(false)
    sound!.ring(); await tick()
    expect(heard).toHaveLength(1)
    expect(last()).toBe('on')
  })

  it('сам не ожил: кнопка просит коснуться', async () => {
    start(); await tick()
    setHidden(true); contexts[0].set('interrupted'); allowed = false
    setHidden(false); await tick(1_000)
    expect(last()).toBe('blocked')
    touch(); await tick()
    expect(last()).toBe('on')
  })

  it('прервал звонок, экран открыт: пробуем вернуть сразу', async () => {
    start(); await tick()
    contexts[0].set('interrupted'); await tick(1_000)
    expect(contexts[0].state).toBe('running')
    expect(last()).toBe('on')
  })

  // WebKit 276016: после возврата в Safari старый контекст не оживает и по касанию, помогает только новый.
  it.each(['interrupted', 'suspended'])('застрял в %s: касание берёт новый контекст, пропущенная заявка звучит один раз', async (state) => {
    start(); await tick()
    setHidden(true); contexts[0].set(state); contexts[0].broken = true; allowed = false; await tick(1_800_000)
    setHidden(false); await tick(1_000)
    sound!.ring(); await tick(5_000)
    expect(last()).toBe('blocked')
    expect(heard).toHaveLength(0)
    touch(); await tick(30_000)
    expect(contexts).toHaveLength(2)
    expect(contexts[0].state).toBe('closed')
    expect(heard).toHaveLength(1)
    expect(last()).toBe('on')
  })

  it('застрял, а включают кнопкой: тоже новый контекст', async () => {
    start(); await tick()
    contexts[0].broken = true; contexts[0].set('interrupted'); await tick(1_000)
    expect(last()).toBe('blocked')
    sound!.setEnabled(true); await tick()
    expect(heard).toHaveLength(1)
    expect(last()).toBe('on')
  })

  it('контекст ещё ни разу не играл: касания его не меняют', async () => {
    allowed = false
    start(); await tick(1_000)
    press(); press(); await tick()
    touch(); await tick()
    expect(contexts).toHaveLength(1)
    expect(last()).toBe('on')
  })

  it('контекст числится живым, но время стоит: берём новый и просим коснуться', async () => {
    start(); await tick()
    frozen = true
    sound!.ring(); await tick(0)
    allowed = false
    await tick(3_000)
    expect(contexts[0].state).toBe('closed')
    expect(last()).toBe('blocked')
    frozen = false
    touch(); await tick()
    expect(last()).toBe('on')
    expect(heard).toHaveLength(1)
  })
})

it('звука нет вовсе (время не идёт ни в одном контексте): две попытки и просьба коснуться, без бесконечного круга', async () => {
  start(); await tick()
  frozen = true
  sound!.ring(); await tick(60_000)
  expect(contexts).toHaveLength(2)
  expect(contexts.every(c => c.nodes.length > 0)).toBe(true)
  expect(heard).toHaveLength(0)
  expect(last()).toBe('blocked')
})

// Просьба основателя 31.12: звенеть прерывисто, пока сотрудник не коснётся экрана, но не дольше 10 секунд.
describe('звонок', () => {
  const FULL = [0, 2_000, 4_000, 6_000, 8_000]
  // Заявка в момент 0 отсчёта.
  async function booking() {
    start(); await tick()
    sound!.ring(); await tick()
  }

  it('никто не коснулся: пять отдельных сигналов, последний доигран, через 10 секунд тихо', async () => {
    await booking(); await tick(60_000)
    expect(heard).toEqual(FULL.map(from => ({ from, to: from + 1_150 })))
  })

  it.each([
    ['палец или мышь', () => press()],
    ['касание без pointer-событий', () => send('touchstart')],
    ['клавиша', () => send('keydown')],
    ['нажатие от VoiceOver, без касания', () => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))],
  ])('%s: тихо сразу, посреди сигнала, и больше не звенит', async (_name, act) => {
    await booking(); await tick(2_500)
    expect(sounding()).toBe(1)
    act()
    expect(heard).toEqual([{ from: 0, to: 1_150 }, { from: 2_000, to: 2_500 }])
    await tick(30_000)
    expect(heard).toHaveLength(2)
  })

  it('коснулись в паузе между сигналами: следующего нет', async () => {
    await booking(); await tick(1_500)
    touch(); await tick(30_000)
    expect(starts()).toEqual([0])
  })

  it('касание доходит до кнопки под пальцем', async () => {
    const button = document.createElement('button')
    const got: boolean[] = []
    for (const type of ['pointerdown', 'click']) button.addEventListener(type, e => got.push(e.defaultPrevented))
    document.body.appendChild(button)
    await booking(); touch(button)
    expect(got).toEqual([false, false])
    button.remove()
  })

  // Палец уже был на экране, заявку этот человек ещё не слышал: от звонка остался бы щелчок.
  it('палец опустили до заявки, а отпустили после: звенит дальше, новое касание останавливает', async () => {
    start(); await tick()
    press()
    sound!.ring(); await tick(100)
    release(); await tick(2_400)
    expect(starts()).toEqual([0, 2_000])
    expect(sounding()).toBe(1)
    press()
    expect(sounding()).toBe(0)
  })

  it('клавишу держат с момента до заявки: повтор нажатия не останавливает', async () => {
    await booking(); await tick(100)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, repeat: true })); await tick(10_000)
    expect(starts()).toEqual(FULL)
  })

  it('вторая заявка во время звонка: сигналы не накладываются, 10 секунд заново', async () => {
    await booking(); await tick(4_500)
    sound!.ring(); await tick()
    expect(sounding()).toBe(1)
    await tick(30_000)
    expect(starts()).toEqual([0, 2_000, 4_000, ...FULL.map(t => 4_500 + t)])
    expect(heard[2].to).toBe(4_500)
  })

  it('заявка после касания звенит снова', async () => {
    await booking(); await tick(500)
    touch(); await tick(5_000)
    sound!.ring(); await tick(30_000)
    expect(starts()).toEqual([0, ...FULL.map(t => 5_500 + t)])
  })

  it('включили кнопкой: один сигнал, и касание его не обрывает', async () => {
    start(); await tick()
    sound!.setEnabled(false); await tick()
    sound!.setEnabled(true); await tick(300)
    touch(); await tick(30_000)
    expect(heard).toEqual([{ from: 0, to: 1_150 }])
  })

  it.each([
    ['выключили кнопкой', () => sound!.setEnabled(false)],
    ['ушли со страницы', () => sound!.stop()],
    ['выключили в другой вкладке', () => {
      localStorage.setItem('planner_sound', 'off')
      window.dispatchEvent(new StorageEvent('storage', { key: 'planner_sound', newValue: 'off' }))
    }],
  ])('%s: тихо сразу и насовсем', async (_name, act) => {
    await booking(); await tick(2_500)
    act()
    expect(heard).toEqual([{ from: 0, to: 1_150 }, { from: 2_000, to: 2_500 }])
    await tick(30_000)
    expect(heard).toHaveLength(2)
  })

  it('выключили посреди звонка и включили снова: старый звонок не продолжается, только пробный сигнал', async () => {
    await booking(); await tick(2_500)
    sound!.setEnabled(false); await tick(500)
    sound!.setEnabled(true); await tick(30_000)
    expect(starts()).toEqual([0, 2_000, 3_000])
  })

  it('звук был заблокирован, человек коснулся: один сигнал', async () => {
    allowed = false
    start(); await tick(1_000)
    sound!.ring(); await tick(3_000)
    touch(); await tick(30_000)
    expect(starts()).toEqual([4_000])
  })

  it('коснулись, пока грузился файл звука: заявка звучит одним сигналом', async () => {
    loadMs = 3_000
    start(); await tick(500)
    sound!.ring(); await tick(500)
    touch(); await tick(30_000)
    expect(starts()).toEqual([3_000])
  })

  it('звук был занят звонком телефона и вернулся сам, никто не касался: полный звонок', async () => {
    start(); await tick()
    allowed = false
    contexts[0].set('interrupted'); await tick(1_000)
    sound!.ring(); await tick(4_000)
    contexts[0].set('running'); await tick(30_000)
    expect(starts()).toEqual(FULL.map(t => 5_000 + t))
  })

  it('звонок прервали и звук вернулся до конца 10 секунд: остаток в своём ритме, без пачки', async () => {
    await booking(); await tick(2_500)
    allowed = false
    contexts[0].set('interrupted'); await tick(2_000)
    contexts[0].set('running'); await tick(30_000)
    expect(starts()).toEqual([0, 2_000, 6_000, 8_000])
  })

  it('звук вернулся позже 10 секунд: старые повторы не звучат', async () => {
    await booking(); await tick(2_500)
    allowed = false
    contexts[0].set('interrupted'); await tick(60_000)
    contexts[0].set('running'); await tick(30_000)
    expect(starts()).toEqual([0, 2_000])
  })

  it('прервали, человек коснулся, звук вернулся: тихо', async () => {
    await booking(); await tick(2_500)
    allowed = false
    contexts[0].set('interrupted'); await tick(500)
    touch(); await tick(30_000)
    expect(starts()).toEqual([0, 2_000])
    expect(last()).toBe('on')
  })

  // iPhone после фона: running, а звука нет. Заявку уже слышали, второй раз с начала она не звенит.
  it.each([
    ['до конца 10 секунд: только остаток', 1_000, [0, 2_000, 6_000, 8_000]],
    ['позже: тишина', 10_000, [0, 2_000]],
  ])('после прерывания контекст вернулся мёртвым %s', async (_name, away, expected) => {
    await booking(); await tick(2_500)
    allowed = false
    contexts[0].set('interrupted'); await tick(away)
    allowed = true
    contexts[0].stick(true)
    contexts[0].set('running'); await tick(30_000)
    expect(starts()).toEqual(expected)
  })

  // Ноутбук закрыли крышкой: время контекста стояло, а событий о смене состояния не было.
  it('устройство спало без событий: после пробуждения остаток не доигрывается', async () => {
    await booking(); await tick(2_500)
    contexts[0].stick(true); await tick(60_000)
    contexts[0].stick(false); await tick(30_000)
    expect(starts()).toEqual([0, 2_000])
  })

  it.each([
    ['никто не касался: полный звонок', false, FULL.map(t => 1_000 + t)],
    ['успели коснуться: один сигнал', true, [1_000]],
  ])('контекст был мёртв, его заменили, %s', async (_name, touched, expected) => {
    start(); await tick()
    contexts[0].stick(true)
    sound!.ring(); await tick(500)
    if (touched) touch()
    await tick(30_000)
    expect(contexts).toHaveLength(2)
    expect(starts()).toEqual(expected)
  })
})

// Два сбоя у основателя 31.12: телефон вернулся из фона, заявка пришла через минуту, звука не было.
describe('iPhone: после фона звуку не верим до первого касания', () => {
  beforeEach(() => { Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 }) })
  afterEach(() => { Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 0 }) })

  // Открыли, коснулись, ушли в фон на 4,5 минуты и вернулись. Дальше человек экрана не касается.
  async function returned(after: (c: FakeContext) => void, silent = true) {
    allowed = false
    start(); await tick(1_000)
    touch(); await tick()
    expect(last()).toBe('on')
    setHidden(true); await tick(270_000)
    after(contexts[0])
    contexts[0].mute = silent
    allowed = false
    setHidden(false); await tick(1_000)
  }

  it.each([
    ['застрял в interrupted', (c: FakeContext) => { c.broken = true; c.set('interrupted') }],
    ['running, часы идут, а звука нет', () => {}],
    ['был interrupted, вернулся в running, а звука нет', (c: FakeContext) => { c.set('interrupted'); c.set('running') }],
  ])('%s: кнопка просит коснуться, заявка через 84 с молчит, касание через 17 с играет один сигнал', async (_name, after) => {
    await returned(after)
    expect(last()).toBe('blocked')
    await tick(84_000)
    sound!.ring(); await tick(17_000)
    expect(heard).toHaveLength(0)
    expect(last()).toBe('blocked')
    touch(); await tick(30_000)
    expect(heard).toHaveLength(1)
    expect(contexts).toHaveLength(2)
    expect(last()).toBe('on')
  })

  it('коснулись сразу после возврата: тихо, контекст новый, следующая заявка звенит полностью', async () => {
    await returned(() => {})
    touch(); await tick(5_000)
    expect(heard).toHaveLength(0)
    expect(last()).toBe('on')
    sound!.ring(); await tick(30_000)
    expect(heard).toHaveLength(5)
    touch(); touch(); await tick()
    expect(contexts).toHaveLength(2)
    expect(contexts[0].state).toBe('closed')
  })

  it('заявку услышали до ухода в фон: после возврата касание её не повторяет', async () => {
    allowed = false
    start(); await tick(1_000)
    touch(); await tick()
    sound!.ring(); await tick(3_000)
    setHidden(true); await tick(5_000)
    setHidden(false); await tick(500)
    const before = heard.length
    touch(); await tick(30_000)
    expect(heard).toHaveLength(before)
  })

  it('заявка старше 30 секунд: касание молчит, но звук чинит', async () => {
    await returned(() => {})
    sound!.ring(); await tick(31_000)
    touch(); await tick(30_000)
    expect(heard).toHaveLength(0)
    expect(last()).toBe('on')
  })

  it('начали прокрутку: рабочий, может быть, контекст не бросаем', async () => {
    await returned(() => {}, false)
    press(); send('pointercancel'); send('touchend'); await tick(1_000)
    expect(contexts).toHaveLength(1)
    sound!.ring(); await tick()
    expect(heard).toHaveLength(1)
  })

  it('после возврата нажали на кнопку: включается с пробным сигналом на новом контексте', async () => {
    await returned(() => {})
    sound!.setEnabled(true); allowed = true; await tick()
    contexts[1].waiting.forEach(done => done()); await tick(2_000)
    expect(contexts).toHaveLength(2)
    expect(heard).toHaveLength(1)
    expect(last()).toBe('on')
  })

  it('звук выключен: фон ничего не меняет', async () => {
    localStorage.setItem('planner_sound', 'off')
    start(); await tick()
    setHidden(true); setHidden(false); touch(); await tick(2_000)
    expect(last()).toBe('off')
    expect(contexts).toHaveLength(0)
  })
})

// Основатель не заметил просьбу в шапке (31.12): при неуслышанной заявке кнопка становится плашкой, см. planner-form.css.
describe('нажали кнопку звука', () => {
  const button = () => document.querySelector('[data-planner-sound]') as HTMLButtonElement
  // Как на странице: звук слышен, значит нажатие просит выключить, иначе включить.
  beforeEach(() => {
    document.body.innerHTML = '<button data-planner-sound></button>'
    button().onclick = () => sound!.setEnabled(last() !== 'on')
  })
  afterEach(() => { document.body.innerHTML = '' })
  const touchButton = () => { press(button()); send('touchstart', button()); release(button()) }
  const key = () => {
    button().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    button().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
  }
  const voiceOver = () => button().dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))

  it.each([['пальцем', touchButton], ['с клавиатуры', key], ['через VoiceOver', voiceOver]])('во время звонка %s: тишина, звук остаётся включён; следующее нажатие выключает', async (_, push) => {
    start(); await tick()
    sound!.ring(); await tick(2_500)
    push(); await tick(10_000)
    expect(starts()).toEqual([0, 2_000])
    expect(sounding()).toBe(0)
    expect(last()).toBe('on')
    expect(localStorage.getItem('planner_sound')).toBeNull()
    push(); await tick()
    expect(last()).toBe('off')
    expect(localStorage.getItem('planner_sound')).toBe('off')
  })

  it('звонок остановили касанием экрана, потом нажали кнопку: звук выключается сразу', async () => {
    start(); await tick()
    sound!.ring(); await tick(2_500)
    touch(); await tick(100)
    voiceOver(); await tick()
    expect(last()).toBe('off')
  })

  it('палец лёг на кнопку до звонка, отпустили уже во время: звонок стих, звук включён', async () => {
    start(); await tick()
    press(button()); sound!.ring(); await tick(500)
    release(button()); await tick(10_000)
    expect(starts()).toEqual([0])
    expect(last()).toBe('on')
  })

  it('палец сполз с кнопки во время звонка: следующее нажатие в тишине выключает', async () => {
    start(); await tick()
    sound!.ring(); await tick(2_500)
    press(button()); release(); await tick(100)
    touchButton(); await tick()
    expect(last()).toBe('off')
  })

  it('звонок уже кончился: нажатие выключает', async () => {
    start(); await tick()
    sound!.ring(); await tick(10_100)
    touchButton(); await tick()
    expect(last()).toBe('off')
  })

  it('висит плашка о пропущенной заявке: нажатие будит звук, он остаётся включён', async () => {
    allowed = false
    start(); await tick(1_000)
    sound!.ring(); await tick(60_000)
    expect(document.documentElement.hasAttribute('data-planner-missed')).toBe(true)
    touchButton(); await tick(3_000)
    expect(last()).toBe('on')
    expect(heard).toHaveLength(1)
    expect(document.documentElement.hasAttribute('data-planner-missed')).toBe(false)
    expect(localStorage.getItem('planner_sound')).toBe('on')
  })
})

describe('заявка пришла, а звука нет', () => {
  const missed = () => document.documentElement.hasAttribute('data-planner-missed')

  it('браузер звук не даёт: признак есть до касания, хоть через 10 минут', async () => {
    allowed = false
    start(); await tick(1_000)
    expect(missed()).toBe(false)
    sound!.ring(); await tick(600_000)
    expect(missed()).toBe(true)
    touch(); await tick()
    expect(missed()).toBe(false)
  })

  it('iPhone после фона: признак есть, хотя контекст running', async () => {
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
    start(); await tick()
    setHidden(true); setHidden(false); await tick(1_000)
    expect(missed()).toBe(false)
    sound!.ring(); await tick(1_000)
    expect(missed()).toBe(true)
    touch(); await tick()
    expect(missed()).toBe(false)
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 0 })
  })

  it.each([31_000, 5_000])('заявке было %i мс, касание вернуло звук: после нового ухода в фон признака нет', async age => {
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 })
    start(); await tick()
    setHidden(true); setHidden(false); await tick(1_000)
    sound!.ring(); await tick(age)
    expect(missed()).toBe(true)
    touch(); await tick(12_000)
    expect(last()).toBe('on')
    setHidden(true); setHidden(false); await tick(1_000)
    expect(last()).toBe('blocked')
    expect(missed()).toBe(false)
    sound!.ring(); await tick(1_000)
    expect(missed()).toBe(true)
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 0 })
  })

  it('звук слышен, выключен или ушли со страницы: признака нет', async () => {
    start(); await tick()
    sound!.ring(); await tick(15_000)
    expect(missed()).toBe(false)
    allowed = false; contexts[0].set('suspended'); await tick(1_000)
    expect(missed()).toBe(false)
    sound!.ring(); await tick(1_000)
    expect(missed()).toBe(true)
    sound!.setEnabled(false)
    expect(missed()).toBe(false)
    sound!.setEnabled(true); await tick(1_000)
    sound!.stop()
    expect(missed()).toBe(false)
  })
})

it('компьютер: переключение вкладок ничего не меняет, контекст прежний, кнопка не просит коснуться', async () => {
  start(); await tick()
  setHidden(true); await tick(60_000)
  expect(sound!.pollsHidden()).toBe(true)
  setHidden(false); touch(); await tick()
  expect(states).toEqual(['checking', 'on'])
  expect(contexts).toHaveLength(1)
})

describe('экран не гаснет', () => {
  it('звук включён: блокировка есть; выключили или ушли: отпущена', async () => {
    let held = 0
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
      held++
      return Object.assign(new EventTarget(), { released: false, release: async () => { held-- } })
    } } })
    start(); await tick()
    expect(held).toBe(1)
    sound!.setEnabled(false); await tick()
    expect(held).toBe(0)
    sound!.setEnabled(true); await tick()
    expect(held).toBe(1)
    sound!.stop(); await tick()
    expect(held).toBe(0)
    localStorage.setItem('planner_sound', 'off')
    start(); await tick()
    expect(held).toBe(0)
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined })
  })
})

describe('опрос в скрытой вкладке', () => {
  it('только когда звук включён и разблокирован', async () => {
    start()
    expect(sound!.pollsHidden()).toBe(false)
    await tick()
    expect(sound!.pollsHidden()).toBe(true)
    contexts[0].set('interrupted')
    expect(sound!.pollsHidden()).toBe(false)
    await tick()
    sound!.setEnabled(false)
    expect(sound!.pollsHidden()).toBe(false)
  })
})

describe('сбой звука ничего не ломает', () => {
  it('файл не скачался: не делаем вид, что работает; касание пробует снова', async () => {
    fetchOk = false
    start(); await tick(1_000)
    expect(last()).toBe('blocked')
    expect(sound!.pollsHidden()).toBe(false)
    sound!.ring(); await tick(1_000)
    fetchOk = true
    touch(); await tick()
    expect(last()).toBe('on')
    expect(heard).toHaveLength(1)
  })

  it('браузер без Web Audio: кнопки нет; звуковая карта не отвечает: исключений нет', async () => {
    vi.stubGlobal('AudioContext', undefined)
    start(); await tick(1_000)
    expect(() => { sound!.ring(); touch(); sound!.setEnabled(true) }).not.toThrow()
    await tick(1_000)
    expect(states).toEqual([])
    sound!.stop()
    vi.stubGlobal('AudioContext', class { constructor() { throw new Error('no hardware') } })
    start(); await tick(1_000)
    expect(last()).toBe('blocked')
  })

  it('со служебной строкой ?sound=debug звук работает так же', async () => {
    history.replaceState(null, '', '/planner/salon?sound=debug')
    try {
      start(); await tick()
      sound!.ring(); await tick(10_000)
      expect(starts()).toEqual([0, 2_000, 4_000, 6_000, 8_000])
      expect(document.getElementById('planner-sound-debug')!.textContent).toContain('ring')
    } finally { history.replaceState(null, '', '/') }
  })

  it('после stop: контекст закрыт, слушателей и звука нет', async () => {
    start(); await tick()
    sound!.stop()
    const n = states.length
    sound!.ring(); touch(); setHidden(true); setHidden(false); await tick(5_000)
    expect(heard).toHaveLength(0)
    expect(contexts).toHaveLength(1)
    expect(contexts[0].state).toBe('closed')
    expect(states).toHaveLength(n)
  })
})

it.each(['https://invoices.kz', 'https://salon.invoices.kz', 'https://kuralova.invoices.kz'])('файл звука с %s отдаётся без входа и перенаправлений', (origin) => {
  const res = proxy(new NextRequest(`${origin}${SOUND_URL}`, { headers: { host: new URL(origin).host } }))
  expect(res.headers.get('x-middleware-next')).toBe('1')
  expect(res.headers.get('location')).toBeNull()
})
