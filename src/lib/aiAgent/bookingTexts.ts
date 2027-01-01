import { almatyHm } from '@/lib/planner/bookingConflict'
import { almatyDay } from './bookingTime'

// Все слова агента салона, которые видит клиент, в одном месте: готовые сообщения и образцы для модели
// (№ 70, правки основателя 01.01.2027). Менять тон здесь. Слова «владелец» нет: для клиента есть «салон».
// Казахских образцов нет: модель переводит русские сама, готовый kk-текст ждёт вычитки основателя.

const MONTH = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const DAY_MS = 86_400_000
const local = (startsAt: string) => new Date(new Date(startsAt).getTime() + 5 * 3_600_000)
export const dayEn = (startsAt: string) => `${MONTH_EN[local(startsAt).getUTCMonth()]} ${local(startsAt).getUTCDate()}`
export const dayRu = (startsAt: string) => `${local(startsAt).getUTCDate()} ${MONTH[local(startsAt).getUTCMonth()]}`
export const weekdayOf = (startsAt: string) => local(startsAt).getUTCDay()

const near = (startsAt: string, now: number) => {
  const day = almatyDay(new Date(startsAt).getTime())
  return day === almatyDay(now) ? 'сегодня' : day === almatyDay(now + DAY_MS) ? 'завтра' : null
}
/** «сегодня», «завтра» или «5 января». */
export const dayWord = (startsAt: string, now = Date.now()) => near(startsAt, now) ?? dayRu(startsAt)
/** «сегодня в 18:00». */
export const whenWord = (startsAt: string, now = Date.now()) => `${dayWord(startsAt, now)} в ${almatyHm(startsAt)}`

const plural = (n: number, one: string, few: string, many: string) =>
  (n % 10 === 1 && n % 100 !== 11 ? one : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? few : many)
/** «9 000 ₸» */
export const moneyText = (digits: string) => `${digits.replace(/\B(?=(?:\d{3})+(?!\d))/g, ' ')} ₸`
/** «1,5 часа», «45 минут» */
export function durationText(minutes: number): string {
  const [h, m] = [Math.floor(minutes / 60), minutes % 60]
  const min = `${m} ${plural(m, 'минута', 'минуты', 'минут')}`
  if (h === 0) return min
  if (m === 30) return `${h},5 часа`
  return `${h} ${plural(h, 'час', 'часа', 'часов')}${m ? ` ${min}` : ''}`
}

const up = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

// ── образцы для модели ──

/** Время свободно (или проверить нечем), осталось узнать контакты. */
export function askContacts(o: { free: string | null; service?: string; price?: string; time?: string; need: string }): string {
  const cost = o.service && o.price ? ` ${o.service} стоит ${o.price}${o.time ? `, по времени ${o.time}` : ''}.` : ''
  return `${o.free ? `${up(o.free)} свободно.` : ''}${cost} Напишите ${o.need}, и я отправлю заявку в салон.`.trim()
}

/** Отказ и сразу ближайшее время. tight: время не занято, но услуга не успеет до следующего клиента. */
export function busySample(o: { when: string; free: string[]; why: 'busy' | 'tight' | 'closed'; open?: string }): string {
  const no = o.why === 'closed' ? `${up(o.when)} не получится: салон ${o.open ? `работает ${o.open}` : 'в это время закрыт'}.`
    : o.why === 'tight' ? `${up(o.when)}, к сожалению, не успеем до следующей записи.` : `${up(o.when)}, к сожалению, уже занято.`
  return o.free.length > 1 ? `${no} Ближайшее свободное время: ${o.free.join(' или ')}. Какое удобнее?`
    : o.free.length === 1 ? `${no} Могу записать вас на ${o.free[0]}. Подойдёт?` : `${no} Какое другое время вам удобно?`
}

/**
 * Что клиенту придёт, когда салон решит заявку. В мессенджерах сообщение приходит само. На сайте оно ждёт в
 * том же чате: закрытое окно о нём не скажет. Через API показать его или нет, решает система клиента.
 */
const answerPlace = (channel?: string | null) =>
  (channel === 'website' ? 'Салон подтвердит время, ответ придёт в этот чат: загляните сюда чуть позже.'
    : channel && channel !== 'api' ? 'Салон подтвердит время, и я сразу напишу вам сюда.' : 'Салон подтвердит время.')

export const requestSent = (o: { name: string; service: string; startsAt: string; price?: string; channel?: string | null }) =>
  `${o.name}, спасибо! ${o.service} ${whenWord(o.startsAt)}${o.price ? `, ${o.price}` : ''}. ${answerPlace(o.channel)}`

// ── сообщения клиенту от кода ──

/**
 * Салон подтвердил запись. name: имя из заявки, other: записывали не того, с кем переписка. Мастера
 * назначил сотрудник. Фразы отсюда узнаёт isConfirmation: меняешь слова, поменяй и её.
 */
export function confirmedText(o: { name: string | null; service: string; master: string | null; startsAt: string; other?: boolean; now?: number }): string {
  const day = near(o.startsAt, o.now ?? Date.now())
  const when = `${day ? `${day}, ` : ''}${dayRu(o.startsAt)}, в ${almatyHm(o.startsAt)}`
  const name = o.name?.trim()
  if (name && o.other) {
    return `Запись подтверждена! 😊 ${name}: ${o.service.charAt(0).toLowerCase()}${o.service.slice(1)}, ${when}. ${o.master ? `Мастер ${o.master} будет ждать.` : 'Ждём!'}`
  }
  return `${name ? `${name}, вы` : 'Вы'} записаны! 😊 ${o.service}, ${when}. ${o.master ? `Ваш мастер ${o.master} будет вас ждать.` : 'Ждём вас!'}`
}
/** Сообщение салона о подтверждении: мастер и время в нём не предложение, «спасибо» их не выбирает. */
export const isConfirmation = (text: string) => /^(?:(?:[^.!?]{1,100}, вы|Вы) записаны! 😊|Запись подтверждена! 😊|Вы записаны: )/u.test(text)

/** Счёт ещё проверяют: одинаково для магазинов и услуг. */
export const INVOICE_SOON = 'Счёт готовится, ссылка на оплату придёт сюда.'
