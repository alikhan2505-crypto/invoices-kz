import { describe, it, expect } from 'vitest'
import { newLoginCode, screenFromCode } from './telegramLogin'

const ua = (os: string, extra = '') => `Mozilla/5.0 (${os}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 ${extra} Safari/537.36`
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15'
const code = (h: Record<string, string>) => newLoginCode(new Headers(h))

describe('код входа с описанием экрана', () => {
  it.each([
    ['компьютер', { 'user-agent': ua('Windows NT 10.0'), 'x-vercel-ip-city': 'Almaty' }, 'Chrome, компьютер, Almaty (город примерный)'],
    ['iPad выдаёт себя за Mac', { 'user-agent': MAC }, 'Safari, Mac или iPad'],
    ['телефон', { 'user-agent': ua('Linux; Android 15', 'Mobile'), 'x-vercel-ip-city': 'Ust-Kamenogorsk' }, 'Chrome, телефон, Ust-Kamenogorsk (город примерный)'],
    ['город с пробелом и надстрочными знаками', { 'user-agent': ua('Windows NT 10.0'), 'x-vercel-ip-city': 'S%C3%A3o%20Paulo' }, 'Chrome, компьютер, Sao Paulo (город примерный)'],
    ['битая кодировка города', { 'user-agent': ua('Windows NT 10.0'), 'x-vercel-ip-city': '%E0%A4%A' }, 'Chrome, компьютер'],
    ['нет заголовков', {}, 'неизвестный браузер и устройство'],
  ])('%s', (_n, headers, label) => {
    expect(screenFromCode(code(headers))).toBe(label)
  })

  it('влезает в ссылку Telegram (64 знака вместе с planner_) и не повторяется', () => {
    const headers = { 'user-agent': MAC, 'x-vercel-ip-city': 'z'.repeat(300) }
    const codes = Array.from({ length: 50 }, () => code(headers))
    for (const c of codes) expect(`planner_${c}`).toMatch(/^[A-Za-z0-9_-]{1,64}$/)
    expect(new Set(codes.map((c) => c.slice(0, 32))).size).toBe(50)
  })

  it('старый код из 48 шестнадцатеричных знаков: описания нет', () => {
    expect(screenFromCode('ab'.repeat(24))).toBeNull()
  })
})
