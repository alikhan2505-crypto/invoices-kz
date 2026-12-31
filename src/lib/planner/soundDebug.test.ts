// @vitest-environment happy-dom
// Служебная строка ?sound=debug для живой проверки звука на iPhone (31.12).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { soundDebug } from './soundDebug'

const box = () => document.getElementById('planner-sound-debug')
const context = { state: 'running', currentTime: 12.34 } as AudioContext
beforeEach(() => { vi.useFakeTimers({ now: new Date('2026-12-31T06:41:20Z') }) })
afterEach(() => { history.replaceState(null, '', '/'); vi.useRealTimers() })

describe('строка звука', () => {
  it('без параметра ничего не показывает', () => {
    history.replaceState(null, '', '/planner/salon?sound=1')
    const debug = soundDebug(() => context)
    debug.log('ring')
    vi.advanceTimersByTime(5_000)
    expect(box()).toBeNull()
    debug.stop()
  })

  it('с параметром: состояние, время, видимость и последние события; нажатиям не мешает; после stop убрана', () => {
    history.replaceState(null, '', '/planner/salon?sound=debug')
    const debug = soundDebug(() => context)
    for (let i = 0; i < 20; i++) debug.log(`событие ${i}`)
    expect(box()!.textContent).toContain('running 12.3')
    expect(box()!.textContent).toContain('visible')
    expect(box()!.textContent).toContain('событие 19')
    expect(box()!.textContent).toMatch(/\d\d:\d\d:\d\d/)
    expect(box()!.textContent).not.toContain('событие 3\n')
    expect(box()!.style.pointerEvents).toBe('none')
    debug.stop()
    expect(box()).toBeNull()
  })

  it('текст только как текст, контекста может не быть', () => {
    history.replaceState(null, '', '/planner/salon?sound=debug')
    const debug = soundDebug(() => null)
    debug.log('<img src=x>')
    expect(box()!.querySelector('img')).toBeNull()
    expect(box()!.textContent).toContain('нет контекста')
    debug.stop()
  })
})
