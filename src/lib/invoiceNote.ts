// Примечание счёта так, как его видит клиент: на странице счёта, в PDF, на публичной странице и в письме.
//
// /create сам пишет в invoices.note «Принимается оплата до <срок>» на языке экрана. Эта запись устаревает:
// срок меняют при правке, повторяющийся счёт получает новый, страницу открывают на другом языке. Поэтому
// с 20.08.2026 при заданном сроке фразу строили заново из due_date, но вместо всего примечания, и текст,
// который продавец написал сам, терялся (№ 43, qa 29.12.2026). Здесь заново строится только наша фраза.

import { formatDate, type DateLang } from './date'
import { invoiceFlowDict } from './i18n/invoiceFlow'

// Дата в наших фразах: «20 авг. 2026 г.», «20 там. 2026 ж.», «20 Aug 2026», у старых kk-счетов ещё
// «2026 ж. 20 там.» и «2026 M08 20». Цифровую дату человек мог вписать в нашу фразу сам.
const YEAR_WORD = String.raw`(?:\s*(?:года(?!\p{L})|[гж]\.|[гж](?!\p{L})))?`
const DATE = [
  String.raw`\d{1,2}\s+\p{L}{3,10}\.?\s+\d{4}${YEAR_WORD}`,
  String.raw`\d{4}${YEAR_WORD}\s+\d{1,2}\s+\p{L}{3,10}\.?`,
  String.raw`\d{4}\s+M\d{1,2}\s+\d{1,2}`,
  String.raw`\d{1,2}[./]\d{1,2}[./]\d{4}${YEAR_WORD}`,
  String.raw`\d{4}-\d{2}-\d{2}`,
].join('|')

// Все фразы, которые сайт когда-либо писал сам (paymentDueNote). Меняя её текст, старую фразу оставить здесь.
const AUTO_DUE_NOTE = new RegExp(
  String.raw`(?:Принимается оплата до\s+(?:${DATE})|Төлем\s+(?:${DATE})\s+дейін қабылданады|Payment accepted until\s+(?:${DATE}))`,
  'u',
)

/**
 * Срок есть: строка срока на языке lang и свой текст продавца. Наша фраза в примечании обновляется на месте,
 * а если её нет, строка срока встаёт первой. Срока нет: примечание как записано.
 * Возвращает обычный текст: в HTML его экранирует тот, кто вставляет.
 */
export function invoiceNoteText(
  invoice: { note?: unknown; due_date?: string | null },
  lang: DateLang = 'ru',
): string {
  const note = typeof invoice.note === 'string' ? invoice.note : ''
  if (!invoice.due_date) return note
  const due = invoiceFlowDict[lang].paymentDueNote(formatDate(invoice.due_date, lang))
  const own = note.replace(/\r\n?/g, '\n').trim()
  if (!own) return due
  if (!AUTO_DUE_NOTE.test(own)) return `${due}\n${own}`
  // Одна точка после фразы своим текстом не считается.
  if (!withoutDueNote(own)) return due
  return own.replace(AUTO_DUE_NOTE, () => due)
}

/**
 * Примечание без нашей фразы: для счёта, у которого срока больше нет (копия, стёртый срок). Знаки и пустые
 * строки вокруг фразы уходят вместе с ней, свой текст остаётся целиком. Фразы нет: строка возвращается как есть.
 */
export function withoutDueNote(note: unknown): string {
  let text = typeof note === 'string' ? note : ''
  for (let m = AUTO_DUE_NOTE.exec(text); m; m = AUTO_DUE_NOTE.exec(text)) {
    const before = text.slice(0, m.index)
    const after = text.slice(m.index + m[0].length)
    const head = before.replace(/[\s,;:—–-]+$/, '').trimStart()
    // Тире сразу после фразы это связка, а тире с новой строки это пункт списка, его не трогаем.
    const tail = after.replace(/^[^\S\r\n]*(?:[.,;:!]|[—–-](?=\s))*/, '').trim()
    const newLine = /[\r\n]\s*$/.test(before) || /^[^\S\r\n]*[.,;:!]*[^\S\r\n]*[\r\n]/.test(after)
    text = head && tail ? head + (newLine ? '\n' : ' ') + tail : head || tail
  }
  return text.trim() ? text : ''
}
