import { describe, it, expect } from 'vitest'
import { describeDevice } from './device'

const chrome = (os: string, extra = '') => `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 ${extra} Safari/537.36`
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'

describe('describeDevice', () => {
  it.each([
    ['Windows Chrome', chrome('Windows NT 10.0; Win64; x64'), false, 'computer', 'chrome'],
    ['Яндекс Браузер', chrome('Windows NT 10.0; Win64; x64', 'YaBrowser/25.1'), false, 'computer', 'yandex'],
    ['Edge', `${chrome('Windows NT 10.0; Win64; x64')} Edg/143.0`, false, 'computer', 'edge'],
    ['Firefox', 'Mozilla/5.0 (Windows NT 10.0; rv:140.0) Gecko/20100101 Firefox/140.0', false, 'computer', 'firefox'],
    ['Windows с касанием остаётся компьютером', chrome('Windows NT 10.0; Win64; x64'), true, 'computer', 'chrome'],
    ['Mac', MAC_SAFARI, false, 'computer', 'safari'],
    ['iPad выдаёт себя за Mac', MAC_SAFARI, true, 'tablet', 'safari'],
    ['iPhone Chrome', 'Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/143.0 Mobile/15E148 Safari/604.1', true, 'phone', 'chrome'],
    ['планшет Samsung', chrome('Linux; Android 15; SM-X210', 'SamsungBrowser/27.0'), true, 'tablet', 'samsung'],
    ['Android', chrome('Linux; Android 15; Pixel 9', 'Mobile'), true, 'phone', 'chrome'],
    ['разметка', '<script>alert(1)</script>', false, 'unknown', 'other'],
    ['пусто', '', false, 'unknown', 'other'],
    ['10 КБ', 'z'.repeat(10_000), true, 'unknown', 'other'],
  ])('%s', (_name, ua, touch, kind, browser) => {
    expect(describeDevice(ua, touch)).toEqual({ kind, browser })
  })
})
