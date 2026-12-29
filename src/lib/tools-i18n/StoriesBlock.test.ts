// @vitest-environment happy-dom
import { act, createElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { stories, storyEmbedUrl, storyItems, type Story } from '@/lib/stories'
import StoriesBlock from './StoriesBlock'

// Плеер YouTube весит больше мегабайта, поэтому на открытии страницы его нет: iframe
// появляется один раз, на подходе к блоку, и больше не убирается.

const LIST: Story[] = [
  { ...stories[0], slug: 'new', youtubeId: 'new', date: '2027-02-01' },
  { ...stories[0], slug: 'old', youtubeId: 'old', date: '2026-01-05' },
]

class FakeObserver {
  static all: FakeObserver[] = []
  static get live() { return FakeObserver.all.filter(o => o.target) }
  target: Element | null = null
  constructor(private cb: (e: { isIntersecting: boolean }[]) => void, readonly options: { rootMargin?: string } = {}) { FakeObserver.all.push(this) }
  observe(el: Element) { this.target = el }
  disconnect() { this.target = null }
  fire(isIntersecting: boolean) { act(() => this.cb([{ isIntersecting }])) }
}

let root: Root
let host: HTMLElement
const frames = () => [...host.querySelectorAll('iframe')]
const render = () => act(() => root.render(createElement(StoriesBlock, {
  title: 'Раздел', text: 'Текст', channel: { label: 'Канал', href: 'https://example.com' }, items: storyItems('ru', LIST),
})))
const scroll = () => act(() => { window.dispatchEvent(new Event('scroll')) })

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  // Настоящий YouTube из теста не открываем.
  ;(window as unknown as { happyDOM: { settings: { disableIframePageLoading: boolean } } }).happyDOM.settings.disableIframePageLoading = true
  Element.prototype.scrollIntoView = vi.fn()
  FakeObserver.all = []
  vi.stubGlobal('IntersectionObserver', FakeObserver)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})
afterEach(() => {
  act(() => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

describe('StoriesBlock: плеер появляется на подходе к блоку', () => {
  it('на открытии iframe нет, место под плеер есть; до прокрутки запаса нет', () => {
    render()
    expect(frames()).toHaveLength(0)
    expect(host.querySelector('.aspect-video.bg-black')).not.toBeNull()
    expect(FakeObserver.live).toHaveLength(1)
    expect(FakeObserver.live[0].options.rootMargin).toBe('0px')
    FakeObserver.live[0].fire(false)
    expect(frames()).toHaveLength(0)
  })

  it('блок виден без прокрутки: плеер сразу', () => {
    render()
    FakeObserver.live[0].fire(true)
    expect(frames()).toHaveLength(1)
  })

  it('после первой прокрутки запас один экран, наблюдатель один', () => {
    render()
    scroll()
    scroll()
    expect(FakeObserver.live).toHaveLength(1)
    expect(FakeObserver.live[0].options.rootMargin).toBe('100% 0px')
    FakeObserver.live[0].fire(true)
    expect(frames().map(f => f.getAttribute('src'))).toEqual([storyEmbedUrl('new', 'ru')])
  })

  it('появился один раз: наблюдение снято, при прокрутке дальше тот же iframe', () => {
    render()
    scroll()
    FakeObserver.live[0].fire(true)
    const frame = frames()[0]
    expect(FakeObserver.live).toHaveLength(0)
    scroll()
    FakeObserver.all.at(-1)!.fire(false)
    expect(FakeObserver.live).toHaveLength(0)
    expect(frames()[0]).toBe(frame)
  })

  it('выбор другого ролика заменяет iframe новым', () => {
    render()
    FakeObserver.live[0].fire(true)
    const frame = frames()[0]
    act(() => host.querySelectorAll('button')[1].click())
    expect(frames()).toHaveLength(1)
    expect(frames()[0]).not.toBe(frame)
    expect(frames()[0].getAttribute('src')).toBe(storyEmbedUrl('old', 'ru'))
  })

  it('IntersectionObserver нет: плеер сразу', () => {
    vi.stubGlobal('IntersectionObserver', undefined)
    render()
    expect(frames()).toHaveLength(1)
  })

  it('обязательные атрибуты плеера', () => {
    render()
    FakeObserver.live[0].fire(true)
    const html = frames()[0].outerHTML
    expect(html).toContain('allow="encrypted-media; fullscreen; picture-in-picture"')
    expect(html).toMatch(/allowfullscreen/i)
    expect(html).toMatch(/referrerpolicy="strict-origin-when-cross-origin"/i)
    expect(html).not.toContain('autoplay')
  })
})
