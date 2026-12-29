import type { BookingToolInput } from './bookingDrafts'
import { mentionedDays, mentionedTimes, phonesIn, plain, timeMatches } from './bookingTime'

// Что из переданного моделью действительно прозвучало в диалоге. Принудительный вызов инструмента
// заставляет модель чем-то заполнить поля, и без этой проверки в заявку попали бы выдуманные время,
// имя или телефон. Имя и телефон берутся только из слов клиента. Услугу, день и время мог предложить и
// агент («Подойдёт 15:00?» «Да»), поэтому они ищутся во всей переписке. Не нашли: поле считается
// недостающим, агент называет его клиенту точно, и на следующем ходе оно уже есть в переписке.

/** Переписка глазами проверки: client, что написал клиент; agent, что ушло ему. По порядку. */
export interface DialogWords { client: string[]; agent: string[] }

export const BOOKING_FIELDS = ['service_name', 'requested_date', 'requested_time', 'customer_name', 'customer_phone'] as const
export type BookingField = typeof BOOKING_FIELDS[number]

const LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia',
  ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i',
}
// «Алия» и «Aliya» это одно имя.
const latin = (text: string) => plain(text).replace(/[а-яәғқңөұүһі]/g, c => LATIN[c] ?? c).replace(/[yj]/g, 'i')
const tokens = (text: string) => latin(text).match(/[\p{L}]+/gu) ?? []

const NOT_A_NAME = new Set(['клиент', 'клиентка', 'клиента', 'гость', 'посетитель', 'сайта', 'неизвестно', 'неизвестный', 'имя', 'я', 'меня', 'мне', 'мен', 'маған', 'не', 'указано',
  'client', 'customer', 'guest', 'visitor', 'unknown', 'name', 'me', 'my', 'none', 'null', 'user'].map(latin))

/** Из имени остаются только слова, которые клиент написал сам (окончание может отличаться). */
export function saidName(name: string, client: string[]): string {
  const said = client.flatMap(tokens)
  return name.trim().split(/\s+/).filter(part => {
    const [t] = tokens(part)
    if (!t || t.length < 2 || NOT_A_NAME.has(t)) return false
    const stem = t.slice(0, Math.min(t.length, Math.max(3, t.length - 2)))
    return said.some(w => w.startsWith(stem))
  }).join(' ').slice(0, 100)
}

/** Тот же номер есть среди названных клиентом (8 и +7 это одно и то же). */
export function saidPhone(phone: string, client: string[]): boolean {
  const digits = phone.replace(/\D/g, '')
  if (digits.length < 5) return false
  const tail = digits.slice(-10)
  return client.some(text => phonesIn(text).some(p => p.endsWith(tail)) || (digits.length < 10 && text.replace(/\D/g, '').includes(digits)))
}

/** Последний номер, который клиент написал сам. */
export function lastSaidPhone(client: string[]): string | null {
  const all = client.flatMap(phonesIn)
  return all.length ? all[all.length - 1] : null
}

// Названия услуг сравниваем по началу слов: «маникюр», «на маникюре», «manicure». Подстрокой, а не с
// начала слова: «покрасить» это «Окрашивание».
const serviceStems = (service: string) => tokens(service).filter(t => t.length >= 4).map(t => t.slice(0, 4))

export function mentionsService(text: string, service: string): boolean {
  const target = latin(text)
  const stems = serviceStems(service)
  if (stems.length > 0) return stems.some(s => target.includes(s))
  const words = new Set(tokens(text))
  const short = tokens(service)
  return short.length > 0 && short.every(t => words.has(t))
}

export const saidAnyDay = (w: DialogWords, now?: number) => [...w.client, ...w.agent].some(t => mentionedDays(t, now).length > 0)
export const saidAnyTime = (w: DialogWords, now?: number) =>
  w.client.some(t => mentionedTimes(t, 'client', now).length > 0) || w.agent.some(t => mentionedTimes(t, 'agent', now).length > 0)

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

/**
 * Оставляет в аргументах инструмента только то, что прозвучало, и называет недостающее из услуги, дня и
 * времени. Имя и телефон решает исполнитель: у него есть ещё сохранённые контакты и номер WhatsApp.
 */
export function groundBookingInput(raw: BookingToolInput, words: DialogWords, now = Date.now()): { input: BookingToolInput; missing: BookingField[] } {
  const all = [...words.client, ...words.agent]
  const input: BookingToolInput = { ...raw }
  const missing: BookingField[] = []

  const service = text(raw.service_name)
  if (!service || !all.some(t => mentionsService(t, service))) { delete input.service_name; missing.push('service_name') }

  // «Завтра», сказанное вчера, с новой датой не сойдётся. Это к лучшему: агент переспросит с числом.
  const date = text(raw.requested_date)
  if (!date || !all.some(t => mentionedDays(t, now).some(d => d.includes(date)))) { delete input.requested_date; missing.push('requested_date') }

  const time = text(raw.requested_time)
  const timeSaid = words.client.some(t => mentionedTimes(t, 'client', now).some(m => timeMatches(m, time)))
    || words.agent.some(t => mentionedTimes(t, 'agent', now).some(m => timeMatches(m, time)))
  if (!time || !timeSaid) { delete input.requested_time; missing.push('requested_time') }

  const name = saidName(text(raw.customer_name), words.client)
  if (name) input.customer_name = name
  else delete input.customer_name
  if (!saidPhone(text(raw.customer_phone), words.client)) delete input.customer_phone
  return { input, missing }
}
