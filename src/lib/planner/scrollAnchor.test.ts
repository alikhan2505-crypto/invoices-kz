// @vitest-environment happy-dom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { holdScroll } from './scrollAnchor'

let tops: Record<string, number>
let scrollBy: ReturnType<typeof vi.fn>

beforeEach(() => {
  document.body.innerHTML = '<div data-scroll-anchor id="d1"></div><div data-scroll-anchor id="d2"></div><div data-scroll-anchor id="plan"></div>'
  tops = { d1: -300, d2: -50, plan: 100 }
  for (const el of document.querySelectorAll('div')) {
    el.getBoundingClientRect = () => ({ top: tops[el.id], bottom: tops[el.id] + 150 }) as DOMRect
  }
  scrollBy = vi.fn()
  vi.stubGlobal('scrollBy', scrollBy)
  vi.stubGlobal('scrollY', 400)
  vi.stubGlobal('CSS', { supports: () => false })
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

describe('holdScroll', () => {
  it('блок сверху вырос: прокрутка догоняет сдвиг', () => {
    const restore = holdScroll(document)
    tops = { d1: -140, d2: 110, plan: 260 }
    restore()
    expect(scrollBy).toHaveBeenCalledWith(0, 160)
  })
  it('видимая заявка исчезла: держимся за следующий блок', () => {
    const restore = holdScroll(document)
    document.querySelector('#d2')!.remove()
    tops.plan = -60
    restore()
    expect(scrollBy).toHaveBeenCalledWith(0, -160)
  })
  it('вверху страницы, без сдвига и там, где браузер держит сам, прокрутку не трогаем', () => {
    holdScroll(document)()
    vi.stubGlobal('scrollY', 0)
    const top = holdScroll(document)
    tops.d2 = 500
    top()
    vi.stubGlobal('scrollY', 400)
    vi.stubGlobal('CSS', { supports: () => true })
    const native = holdScroll(document)
    tops.d2 = 900
    native()
    expect(scrollBy).not.toHaveBeenCalled()
  })
})
