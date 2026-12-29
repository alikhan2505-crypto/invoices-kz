// Деление ответа на предложения для проверки обещаний. Агент пишет дружелюбно: «Заявка создана 🎉 Как вас
// зовут?», «**Готово!** Ваше имя?». По точке с пробелом это одно предложение, и ложь пряталась в вопросе.

export interface Sentence { text: string; tail: string }

const EMOJI = '\\p{Extended_Pictographic}[\\uFE0F\\u200D\\u{1F3FB}-\\u{1F3FF}]*'
const CLOSERS = '[*_~)"\'»”\\]]*'
const BREAK = new RegExp([
  '(\\n+)',
  `[.!?…]+${CLOSERS}(?=\\s|$|\\p{Extended_Pictographic})`,
  `[!?…]+${CLOSERS}(?=\\p{L})`,
  `(?:${EMOJI})+`,
  '[:;]-?[)(D]+(?=\\s|$)',
  '\\)+(?=\\s|$)',
].join('|'), 'gu')

export function splitSentences(text: string): Sentence[] {
  const out: Sentence[] = []
  let start = 0
  const cut = (end: number, tailEnd: number) => {
    if (end > start) out.push({ text: text.slice(start, end), tail: text.slice(end, tailEnd) })
    start = tailEnd
  }
  for (const m of text.matchAll(BREAK)) {
    if (m.index < start) continue
    const piece = text.slice(start, m.index)
    if (m[1]) { cut(m.index, m.index + m[0].length); continue }
    // Эмодзи или цифра списка в начале относится к тому, что за ним.
    if (!/\p{L}|\d{2}/u.test(piece)) continue
    // Обычная скобка, а не улыбка.
    if (/^\)+$/.test(m[0]) && (piece.match(/\(/g) ?? []).length > (piece.match(/\)/g) ?? []).length) continue
    const end = m.index + m[0].length
    cut(end, end + (text.slice(end).match(/^\s*/)?.[0].length ?? 0))
  }
  if (start < text.length) out.push({ text: text.slice(start), tail: '' })
  return out
}
