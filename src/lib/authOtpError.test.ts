import { describe, it, expect } from 'vitest'
import { authDict } from '@/lib/i18n/auth'
import { authOtpErrorText } from './authOtpError'

const RATE = 'For security purposes, you can only request this after 20 seconds.'

describe('authOtpErrorText', () => {
  it('Supabase "wait N seconds" is shown in the page language, without the English text', () => {
    expect(authOtpErrorText(RATE, authDict.ru)).toBe('Подождите 20 секунд и нажмите ещё раз.')
    expect(authOtpErrorText(RATE, authDict.kk)).toBe('20 секунд күтіп, қайта басыңыз.')
    expect(authOtpErrorText(RATE, authDict.en)).toBe('Please wait 20 seconds and try again.')
  })

  it('Russian plural forms', () => {
    const w = (n: number) => authOtpErrorText(`you can only request this after ${n} seconds.`, authDict.ru)
    expect(w(1)).toBe('Подождите 1 секунду и нажмите ещё раз.')
    expect(w(3)).toBe('Подождите 3 секунды и нажмите ещё раз.')
    expect(w(11)).toBe('Подождите 11 секунд и нажмите ещё раз.')
    expect(w(22)).toBe('Подождите 22 секунды и нажмите ещё раз.')
    expect(w(59)).toBe('Подождите 59 секунд и нажмите ещё раз.')
  })

  it('invalid email and other errors keep the old behaviour', () => {
    expect(authOtpErrorText('Invalid email', authDict.ru)).toBe('Ошибка: Некорректный email')
    expect(authOtpErrorText('captcha failed', authDict.ru)).toBe('Ошибка: captcha failed')
  })
})
