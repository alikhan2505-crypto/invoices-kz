// @vitest-environment happy-dom
// Звук новой заявки: разрешение браузера, засыпание на iPhone, выбор на устройстве (просьба основателя 29.12).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { NextRequest } from 'next/server'
import { startPlannerSound, SOUND_URL, type PlannerSound, type SoundState } from './plannerSound'
import { proxy } from '@/proxy'

let contexts: FakeContext[]
let allowed: boolean // браузер разрешает звук
let frozen: boolean // контекст «играет», но время стоит (бывает на iPhone после фона)
let plays: number
let states: SoundState[]
let sound: PlannerSound | null
let fetchOk: boolean
let loadMs: number // сколько грузится файл звука
let hidden: boolean

class FakeContext {
  state = 'suspended'
  destination = {}
  onstatechange: (() => void) | null = null
  private startedAt = 0
  waiting: (() => void)[] = []
  constructor() { contexts.push(this) }
  get currentTime() { return this.state === 'running' && !frozen ? (Date.now() - this.startedAt) / 1000 : 0 }
  set(state: string) { this.state = state; this.startedAt = Date.now(); this.onstatechange?.() }
  // Как в браузере: без разрешения обещание просто висит.
  resume() {
    return new Promise<void>(ok => {
      const done = () => { if (this.state !== 'closed') this.set('running'); ok() }
      if (allowed) queueMicrotask(done)
      else this.waiting.push(done)
    })
  }
  async suspend() { this.set('suspended') }
  async close() { this.set('closed') }
  async decodeAudioData() { return { duration: 1 } }
  createBufferSource() {
    return { buffer: null, connect: () => {}, stop: () => {}, start: () => { expect(this.state).toBe('running'); plays++ } }
  }
}

const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const last = () => states.at(-1)
const start = () => { sound = startPlannerSound(s => { states.push(s) }) }
function touch(target: EventTarget = document.body) { allowed = true; target.dispatchEvent(new Event('pointerup', { bubbles: true })) }
function setHidden(v: boolean) { hidden = v; document.dispatchEvent(new Event('visibilitychange')) }

beforeEach(() => {
  vi.useFakeTimers()
  contexts = []; allowed = true; frozen = false; plays = 0; states = []; sound = null; fetchOk = true; loadMs = 0; hidden = false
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
  it('по умолчанию включён, заявка звучит один раз', async () => {
    start(); await tick()
    expect(last()).toBe('on')
    expect(plays).toBe(0)
    sound!.ring(); sound!.ring(); await tick()
    expect(plays).toBe(1)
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
    expect(plays).toBe(0)
    expect(localStorage.getItem('planner_sound')).toBe('off')
    sound!.stop(); start(); await tick()
    expect(states.at(-1)).toBe('off')
    sound!.setEnabled(true); await tick()
    expect(plays).toBe(1)
    expect(last()).toBe('on')
    expect(localStorage.getItem('planner_sound')).toBe('on')
  })

  it('приватный режим: хранилище недоступно, звук работает', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied') })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied') })
    start(); await tick()
    expect(() => { sound!.setEnabled(false); sound!.setEnabled(true) }).not.toThrow()
    await tick()
    expect(plays).toBe(1)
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
    expect(plays).toBe(0)
  })

  it('заявка пришла до касания: звучит при касании один раз', async () => {
    start(); await tick(1_000)
    sound!.ring(); await tick(1_000)
    expect(plays).toBe(0)
    await tick(5_000)
    touch(); await tick()
    expect(plays).toBe(1)
    touch(); await tick()
    expect(plays).toBe(1)
  })

  it('коснулись через несколько минут: старая заявка уже не звучит', async () => {
    start(); await tick(1_000)
    sound!.ring(); await tick(200_000)
    touch(); await tick()
    expect(plays).toBe(0)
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
    expect(plays).toBe(1)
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
    expect(plays).toBe(1)
    expect(localStorage.getItem('planner_sound')).toBe('on')
  })

  it('был выключен, включили: кнопка отвечает сразу, а не после загрузки', async () => {
    localStorage.setItem('planner_sound', 'off')
    start(); await tick()
    sound!.setEnabled(true)
    expect(last()).toBe('checking')
    await tick(5_100)
    expect(last()).toBe('on')
    expect(plays).toBe(1)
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
    expect(plays).toBe(0)
    choose('on'); await tick()
    expect(last()).toBe('on')
    expect(plays).toBe(0)
    sound!.ring(); await tick()
    expect(plays).toBe(1)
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

describe('iPhone усыпил звук в фоне', () => {
  it('возврат в приложение: звук оживает сам, заявка звучит', async () => {
    start(); await tick()
    setHidden(true); contexts[0].set('interrupted'); await tick(60_000)
    expect(states).not.toContain('blocked')
    setHidden(false)
    sound!.ring(); await tick()
    expect(plays).toBe(1)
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
    expect(plays).toBe(2)
  })
})

it('звука нет вовсе (время не идёт ни в одном контексте): две попытки и просьба коснуться, без бесконечного круга', async () => {
  start(); await tick()
  frozen = true
  sound!.ring(); await tick(60_000)
  expect(contexts).toHaveLength(2)
  expect(plays).toBe(2)
  expect(last()).toBe('blocked')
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
    expect(plays).toBe(1)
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

  it('после stop: контекст закрыт, слушателей и звука нет', async () => {
    start(); await tick()
    sound!.stop()
    const n = states.length
    sound!.ring(); touch(); setHidden(true); setHidden(false); await tick(5_000)
    expect(plays).toBe(0)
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
