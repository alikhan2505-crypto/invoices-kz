// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { isIosDevice, keepIosViewport } from './iosViewport'

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0.0.0 Mobile/15E148 Safari/604.1',
  ipadOld: 'Mozilla/5.0 (iPad; CPU OS 12_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1',
  mac: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  android: 'Mozilla/5.0 (Linux; Android 16; SM-S928B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36',
  windows: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36',
}

describe('isIosDevice', () => {
  it('iPhone и iPad, в том числе iPadOS и iPhone в настольном режиме под видом Mac с тачем', () => {
    expect(isIosDevice(UA.iphone, 5)).toBe(true)
    expect(isIosDevice(UA.iphoneChrome, 5)).toBe(true)
    expect(isIosDevice(UA.ipadOld, 5)).toBe(true)
    expect(isIosDevice(UA.mac, 5)).toBe(true)
  })
  it('Android, Mac и Windows, даже с тачем: нет, иначе пропадёт увеличение щипком', () => {
    expect(isIosDevice(UA.android, 5)).toBe(false)
    expect(isIosDevice(UA.mac, 0)).toBe(false)
    expect(isIosDevice(UA.windows, 0)).toBe(false)
    expect(isIosDevice(UA.windows, 10)).toBe(false)
  })
})

describe('keepIosViewport', () => {
  const BASE = 'width=device-width, initial-scale=1'
  const metas = () => [...document.head.querySelectorAll('meta[name="viewport"]')].map(m => m.getAttribute('content'))
  const add = (content = BASE) => {
    const m = document.createElement('meta')
    m.setAttribute('name', 'viewport'); m.setAttribute('content', content)
    document.head.appendChild(m)
    return m
  }
  const tick = () => new Promise(r => setTimeout(r, 0))
  let stop = () => {}
  beforeEach(() => { document.head.innerHTML = '' })
  afterEach(() => stop())

  it('дописывает maximum-scale=1 один раз', () => {
    add()
    stop = keepIosViewport(document)
    expect(metas()).toEqual([`${BASE}, maximum-scale=1`])
  })
  it('переход между страницами: Next ставит новый meta вместо старого, значение возвращается, meta один', async () => {
    const old = add()
    stop = keepIosViewport(document)
    old.remove(); add()
    await tick()
    expect(metas()).toEqual([`${BASE}, maximum-scale=1`])
  })
  it('React переписал content того же meta: значение возвращается', async () => {
    const meta = add()
    stop = keepIosViewport(document)
    meta.setAttribute('content', BASE)
    await tick()
    expect(metas()).toEqual([`${BASE}, maximum-scale=1`])
  })
  it('чужие meta и страница со своим maximum-scale не тронуты', async () => {
    add(`${BASE}, maximum-scale=5`)
    const theme = document.createElement('meta')
    theme.setAttribute('name', 'theme-color'); theme.setAttribute('content', '#1C2056')
    document.head.appendChild(theme)
    stop = keepIosViewport(document)
    await tick()
    expect(metas()).toEqual([`${BASE}, maximum-scale=5`])
    expect(theme.getAttribute('content')).toBe('#1C2056')
  })
})
