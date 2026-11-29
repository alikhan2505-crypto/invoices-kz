import type { authDict } from '@/lib/i18n/auth'

type AuthTexts = (typeof authDict)[keyof typeof authDict]

/**
 * Текст ошибки отправки письма для входа (signInWithOtp) на языке страницы.
 * Supabase отвечает по-английски; два частых ответа переводим, остальное
 * показываем как раньше с префиксом «Ошибка:».
 */
export function authOtpErrorText(message: string, t: AuthTexts): string {
  if (message === 'Invalid email') return t.errorPrefix(t.invalidEmailMessage)
  // «For security purposes, you can only request this after 20 seconds.»
  const wait = /after (\d+) seconds?/i.exec(message)
  if (wait) return t.waitSecondsMessage(Number(wait[1]))
  return t.errorPrefix(message)
}
