// @vitest-environment happy-dom
// Экран не гаснет, пока планировщик открыт со звуком (сбой 31.12: телефон уснул, заявка пришла без звука).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { keepAwake } from './keepAwake'

class Lock extends EventTarget {
  released = false
  async release() { this.lose() }
  lose() { this.released = true; this.dispatchEvent(new Event('release')) }
}

let locks: Lock[]
let asks: number
let allowed: boolean
let hidden: boolean
let awake: ReturnType<typeof keepAwake>
const tick = (ms = 0) => vi.advanceTimersByTimeAsync(ms)
const held = () => locks.filter(l => !l.released).length
const touch = () => window.dispatchEvent(new Event('pointerup'))
// Скрытой странице браузер блокировку не оставляет.
function setHidden(v: boolean) {
  hidden = v
  if (v) for (const l of locks) if (!l.released) l.lose()
  document.dispatchEvent(new Event('visibilitychange'))
}

beforeEach(() => {
  vi.useFakeTimers()
  locks = []; asks = 0; allowed = true; hidden = false
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') })
  Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request: async () => {
    asks++
    if (!allowed || hidden) throw new DOMException('denied', 'NotAllowedError')
    const lock = new Lock()
    locks.push(lock)
    return lock
  } } })
  awake = keepAwake()
})
afterEach(() => { awake.stop(); vi.useRealTimers() })

describe('экран не гаснет', () => {
  it('включили: держим одну блокировку; выключили: отпускаем', async () => {
    awake.set(true); awake.set(true); await tick()
    touch(); await tick()
    expect(held()).toBe(1)
    expect(asks).toBe(1)
    awake.set(false); await tick()
    expect(held()).toBe(0)
    touch(); setHidden(true); setHidden(false); await tick(60_000)
    expect(asks).toBe(1)
  })

  it('Safari даёт первую блокировку только из касания', async () => {
    allowed = false
    awake.set(true); await tick()
    expect(held()).toBe(0)
    allowed = true
    touch(); await tick()
    expect(held()).toBe(1)
  })

  it('ушли и вернулись: просим заново, в фоне не просим', async () => {
    awake.set(true); await tick()
    setHidden(true); await tick(60_000)
    expect(asks).toBe(1)
    setHidden(false); await tick()
    expect(held()).toBe(1)
  })

  it('систему отпустила сама: просим снова; отказала (мало заряда): молчим до касания', async () => {
    awake.set(true); await tick()
    locks[0].lose(); await tick(10_000)
    expect(held()).toBe(1)
    allowed = false
    locks[1].lose(); await tick(120_000)
    expect(asks).toBe(3)
  })

  it('выключили, пока браузер думал: полученную блокировку сразу отпускаем', async () => {
    awake.set(true); awake.set(false); await tick()
    expect(held()).toBe(0)
  })

  it('ушли со страницы: отпущено, слушателей нет', async () => {
    awake.set(true); await tick()
    awake.stop(); await tick()
    touch(); await tick()
    expect(held()).toBe(0)
    expect(asks).toBe(1)
  })

  it('браузер без Wake Lock: ничего не падает', async () => {
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: undefined })
    awake.set(true); touch(); await tick()
    awake.set(false)
    expect(asks).toBe(0)
  })
})
