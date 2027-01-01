// Дата и время в словах человека (ru, kk, en). Нужны двум проверкам: назвал ли клиент то, что модель
// передаёт в заявку (bookingGrounding.ts), и о той ли записи говорит ответ модели (bookingClaims.ts).
// Чистые функции. Разбирать дату для самой заявки этим нельзя: здесь набор допустимых вариантов.
//
// Границы слов через \p{L} и флаг u: \b не видит границ кириллических слов.

const DAY_MS = 86_400_000
const KZ_MS = 5 * 3_600_000

/** «2026-12-30» по Алматы. */
export const almatyDay = (at: number) => new Date(at + KZ_MS).toISOString().slice(0, 10)

const KK_PLAIN: Record<string, string> = { ә: 'а', ғ: 'г', қ: 'к', ң: 'н', ө: 'о', ұ: 'у', ү: 'у', һ: 'х', і: 'и' }
/**
 * Казахский с русской раскладки («жазып койыныз») и с казахской читаются одинаково: буквы сводятся и в
 * тексте (plain), и в правилах. Любое правило с казахскими буквами обязано пройти через fold или foldRe.
 */
export const fold = (text: string) => text.replace(/[әғқңөұүһі]/g, c => KK_PLAIN[c])
export const foldRe = (re: RegExp) => new RegExp(fold(re.source), re.flags)

export const plain = (text: string) => fold(text.normalize('NFC').toLowerCase()).replace(/ё/g, 'е').replace(/[’ʼ`]/g, "'")
  .replace(/(?<=[а-я])i|i(?=[а-я])/g, 'и')
  // Тысяча пробелов подряд сделала бы разбор квадратичным.
  .replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n')

const word = (body: string) => new RegExp(fold(`(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`), 'gu')

// ── Телефоны ───────────────────────────────────────────────────────────────

// По форме номера, а не «длинная строка цифр»: рядом без запятой часто стоят время, день и «2 человека».
// Через перенос строки номер не продолжается.
const SEP = '[ \\t\\u00a0().\\-]{0,3}'
const KZ_PHONE = `(?<![\\d+])(?:\\+7|8|7(?=[ \\t\\u00a0(.\\-]|\\d{10}(?!\\d)|\\d{3}[ \\t)\\-]))${SEP}[79](?:${SEP}\\d){9}(?!\\d)`
const KZ_SHORT = `(?<![\\d+])7\\d{2}(?:${SEP}\\d){7}(?!\\d)`
const FOREIGN = '\\+(?!7)\\d{1,15}(?:[ \\t\\u00a0().\\-]{1,2}\\d{1,10})*'
const PHONE = new RegExp(`${KZ_PHONE}|${KZ_SHORT}|${FOREIGN}`, 'g')
// Чужой номер читаем группами, пока их не хватит на номер: дальше уже другое число.
function phoneRun(run: string): string | null {
  if (!/^\+(?!7)/.test(run)) return run
  let end = 0
  for (const m of run.matchAll(/\d+/g)) {
    end = m.index + m[0].length
    if (run.slice(0, end).replace(/\D/g, '').length >= 11) break
  }
  const digits = run.slice(0, end).replace(/\D/g, '').length
  return digits >= 10 && digits <= 15 ? run.slice(0, end) : null
}

/** Номера из текста, как написаны. */
export const writtenPhones = (text: string) => (text.match(PHONE) ?? []).map(phoneRun).filter(run => run !== null)
/** Номера из текста, только цифры, по порядку. */
export const phonesIn = (text: string) => writtenPhones(text).map(run => run.replace(/\D/g, ''))

const withoutPhones = (text: string) => text.replace(PHONE, run => {
  const phone = phoneRun(run)
  return phone === null ? run : ` ${run.slice(phone.length)}`
})

// ── Дни ────────────────────────────────────────────────────────────────────

const MONTHS: string[] = [
  'январ\\p{L}*|қаңтар\\p{L}*|jan(?:uary)?', 'феврал\\p{L}*|ақпан\\p{L}*|feb(?:ruary)?', 'март\\p{L}*|наурыз\\p{L}*|mar(?:ch)?',
  'апрел\\p{L}*|сәуір\\p{L}*|apr(?:il)?', 'ма[йяе]|мамыр\\p{L}*|may', 'июн\\p{L}*|маусым\\p{L}*|june?', 'июл\\p{L}*|шілде\\p{L}*|july?',
  'август\\p{L}*|тамыз\\p{L}*|aug(?:ust)?', 'сентябр\\p{L}*|қыркүйек\\p{L}*|sep(?:t|tember)?', 'октябр\\p{L}*|қазан\\p{L}*|oct(?:ober)?',
  'ноябр\\p{L}*|қараша\\p{L}*|nov(?:ember)?', 'декабр\\p{L}*|желтоқсан\\p{L}*|dec(?:ember)?',
]
// «31 дек», «2 янв.»: только после числа, «сен» по-казахски значит «ты».
const MONTHS_SHORT = ['янв', 'февр?', 'мар', 'апр', '', '', '', 'авг', 'сент?', 'окт', 'нояб?', 'дек']
// Воскресенье первым, как getUTCDay().
const WEEKDAYS: string[] = [
  'воскресен\\p{L}*|вс|жексенбі\\p{L}*|sun(?:day)?', 'понедельник\\p{L}*|пн|дүйсенбі\\p{L}*|mon(?:day)?', 'вторник\\p{L}*|вт|сейсенбі\\p{L}*|tue(?:s|sday)?',
  'сред[аыуе]|ср|сәрсенбі\\p{L}*|wed(?:nesday)?', 'четверг\\p{L}*|чт|бейсенбі\\p{L}*|thu(?:rs|rsday)?', 'пятниц\\p{L}*|пт|жұма\\p{L}*|fri(?:day)?',
  'суббот\\p{L}*|сб|сенбі\\p{L}*|sat(?:urday)?',
]
const AFTER_TOMORROW = 'послезавтр[ао]|бүрсігүн\\p{L}*|арғы\\s+күн\\p{L}*|(?:the\\s+)?day\\s+after\\s+tomorrow'
// Опечатки из живой переписки: «сегодян», «сегоня», «сёдня».
const TODAY = 'сегодня\\p{L}*|сегод(?:ян|на|я|н)|сегоня|с[еи]дня|сейчас|бүгін\\p{L}*|қазір|today|tonight|now'
const TOMORROW = 'за[вф]тр[ао]|за[вф]трашн\\p{L}*|ертең\\p{L}*|tomm?orr?ow|tmrw|tmr'

const MONTH_RES = MONTHS.map((m, i) => ({
  before: new RegExp(`(?<!\\d)(\\d{1,2})(?:-?(?:го|ого|ое|е|st|nd|rd|th|шы|ши|ыншы|инши))?[\\s-]*(?:of\\s+)?(?:${fold(m)}${MONTHS_SHORT[i] && `|${MONTHS_SHORT[i]}`})(?!\\p{L})`, 'gu'),
  after: new RegExp(`(?<!\\p{L})(?:${fold(m)})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?![\\d:.])`, 'gu'),
}))

// «Первого января», «тридцать первого»: в цифры. Без месяца только там, где это не час («в четвёртом», «половине
// одиннадцатого»).
const ORDINAL: [string, number][] = [
  ['перв', 1], ['втор', 2], ['трет', 3], ['четверт', 4], ['пят', 5], ['шест', 6], ['седьм', 7], ['восьм', 8], ['девят', 9], ['десят', 10], ['одиннадцат', 11],
  ['двенадцат', 12], ['тринадцат', 13], ['четырнадцат', 14], ['пятнадцат', 15], ['шестнадцат', 16], ['семнадцат', 17], ['восемнадцат', 18], ['девятнадцат', 19], ['двадцат', 20], ['тридцат', 30],
]
const ORDINAL_DAY = new RegExp(`(?<![\\p{L}\\d]|полов\\p{L}*\\s)(?:(двадцать|тридцать)\\s+)?(${ORDINAL.map(([s]) => s).join('|')})(?:ого|его|ье|ое|ьего)(?!\\p{L})(?=(\\s+(?:числ|${MONTHS.map(fold).join('|')}))?)`, 'gu')
const digitDays = (text: string) => text.replace(ORDINAL_DAY, (all: string, tens: string | undefined, stem: string, month: string | undefined) => {
  const n = ORDINAL.find(([s]) => s === stem)![1]
  const day = tens ? (tens === 'двадцать' ? 20 : 30) + n : n
  return day > 31 || (tens && n > 9) || (!month && !tens && n < 13) ? all : `${day}-го`
})

const COUNT: [string, number][] = [
  ['пару', 2], ['два', 2], ['две', 2], ['три', 3], ['четыре', 4], ['пять', 5], ['шесть', 6], ['семь', 7], ['two', 2], ['three', 3], ['a\\s+couple\\s+of', 2],
  ['бір', 1], ['екі', 2], ['үш', 3], ['төрт', 4], ['бес', 5], ['алты', 6], ['жеті', 7],
]
const COUNTED = COUNT.map(([w]) => fold(w)).join('|')
const countOf = (w: string) => (/^\d/.test(w) ? Number(w) : COUNT.find(([c]) => new RegExp(`^${fold(c)}$`).test(w))?.[1] ?? NaN)

/** Названные дни. Каждый день это список подходящих дат: «в пятницу» может быть и через неделю. */
export function mentionedDays(text: string, now = Date.now()): string[][] {
  return parseDays(plain(withoutPhones(text)), now).days
}

function parseDays(input: string, now: number): { days: string[][]; rest: string } {
  let rest = digitDays(input)
  const days: string[][] = []
  const ahead = (n: number) => almatyDay(now + n * DAY_MS)
  const take = (re: RegExp, make: (m: RegExpMatchArray) => string[] | null) => {
    rest = rest.replace(re, (...args) => {
      const found = make(args as unknown as RegExpMatchArray)
      if (!found || found.length === 0) return args[0]
      days.push(found)
      return ' '
    })
  }
  const year = Number(ahead(0).slice(0, 4))
  const dated = (d: number, m: number) => (d >= 1 && d <= 31 && m >= 1 && m <= 12
    ? [year, year + 1].map(y => `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`) : null)

  take(/(?<!\d)(\d{4}-\d{2}-\d{2})(?!\d)/g, m => [m[1]])
  MONTH_RES.forEach((re, i) => {
    take(re.before, m => dated(Number(m[1]), i + 1))
    take(re.after, m => dated(Number(m[1]), i + 1))
  })
  take(/(?<![\d.:])(\d{1,2})[./](\d{1,2})(?:[./]\d{2,4})?(?![\d:])/g, m => dated(Number(m[1]), Number(m[2])))
  const dayOfMonth = (m: RegExpMatchArray) => {
    const dd = m[1].padStart(2, '0')
    const next = Array.from({ length: 62 }, (_, i) => ahead(i)).filter(d => d.slice(8) === dd)
    return next.length ? next : null
  }
  take(/(?<!\d)(\d{1,2})\s?(?:-?о?го|числ[ао])(?!\p{L})/gu, dayOfMonth)
  // «на 30 в 15:00»
  take(/(?<![\p{L}\d])на\s+(\d{1,2})(?=\s*,?\s+(?:в|к|at|сагат)(?!\p{L}))/gu, dayOfMonth)
  take(word(AFTER_TOMORROW), () => [ahead(2)])
  take(word(TOMORROW), () => [ahead(1)])
  take(word(TODAY), () => [ahead(0)])
  take(word('через\\s+недел\\p{L}*|бір\\s+аптадан\\s+кейін|in\\s+a\\s+week'), () => [ahead(7)])
  const after = (days: number) => (m: RegExpMatchArray) => (countOf(m[1]) <= 31 ? [ahead(countOf(m[1]) * days)] : null)
  take(new RegExp(`(?<!\\p{L})(?:через|in)\\s+(\\d{1,2}|${COUNTED})\\s+(?:дн\\p{L}*|день|days?)(?!\\p{L})`, 'gu'), after(1))
  take(new RegExp(`(?<!\\p{L})(?:через|in)\\s+(\\d{1,2}|${COUNTED})\\s+(?:недел\\p{L}*|weeks?)(?!\\p{L})`, 'gu'), after(7))
  take(new RegExp(`(?<![\\p{L}\\d])(\\d{1,2}|${COUNTED})\\s+куннен\\s+кейин(?!\\p{L})`, 'gu'), after(1))
  // «Через день» говорят и про завтра, и про послезавтра.
  take(word('через\\s+день'), () => [ahead(2), ahead(1)])
  WEEKDAYS.forEach((w, i) => {
    take(word(w), () => Array.from({ length: 15 }, (_, d) => ahead(d)).filter(d => new Date(`${d}T00:00:00Z`).getUTCDay() === i))
  })
  return { days, rest }
}

// ── Время ──────────────────────────────────────────────────────────────────

// minute: null, если названы только часы.
export interface TimeMention { hours: number[]; minute: number | null }

const HOUR_WORDS: [string, number][] = [
  ['час', 1], ['часу', 1], ['два', 2], ['двух', 2], ['двум', 2], ['три', 3], ['трех', 3], ['трем', 3], ['четыре', 4], ['четырех', 4], ['четырем', 4], ['пять', 5], ['пяти', 5], ['шесть', 6], ['шести', 6],
  ['семь', 7], ['семи', 7], ['восемь', 8], ['восьми', 8], ['девять', 9], ['девяти', 9], ['десять', 10], ['десяти', 10], ['одиннадцать', 11], ['одиннадцати', 11], ['двенадцать', 12], ['двенадцати', 12], ['тринадцать', 13],
  ['четырнадцать', 14], ['пятнадцать', 15], ['шестнадцать', 16], ['семнадцать', 17], ['восемнадцать', 18], ['девятнадцать', 19],
  ['двадцать', 20], ['полдень', 12], ['полудню', 12],
  ['one', 1], ['two', 2], ['three', 3], ['four', 4], ['five', 5], ['six', 6], ['seven', 7], ['eight', 8], ['nine', 9], ['ten', 10],
  ['eleven', 11], ['twelve', 12], ['noon', 12], ['midday', 12],
]
const KK_HOURS: [string, number][] = [
  ['он\\s+бір', 11], ['он\\s+екі', 12], ['бір', 1], ['екі', 2], ['үш', 3], ['төрт', 4], ['бес', 5], ['алты', 6], ['жеті', 7], ['сегіз', 8],
  ['тоғыз', 9], ['он', 10],
]
const KK_CASE = '(?:де|да|те|та|ге|ға|ке|қа|ден|дан|тен|тан|нен|нан)'
// «полчетвертого» это 15:30: час на единицу меньше.
const HALF: [string, number][] = [
  ['перв', 12], ['втор', 1], ['трет', 2], ['четверт', 3], ['пят', 4], ['шест', 5], ['седьм', 6], ['восьм', 7], ['девят', 8], ['десят', 9],
  ['одиннадцат', 10], ['двенадцат', 11],
]
const MINUTE_WORDS = /(?<!\p{L})(?:пол(?!ожи|уч)\p{L}*|тридцат\p{L}*|пятнадцат\p{L}*|сорок\p{L}*|четверт\p{L}*|без|жарым\p{L}*|отыз\p{L}*|half|thirty|fifteen|quarter|forty)/u

const anyHalf = (n: number) => (n < 12 ? [n, n + 12] : n === 12 ? [12, 0] : [n])
const AM = '(?:утра|a\\.?m\\.?)'
const PM = '(?:дня|вечера|p\\.?m\\.?)'
// Похоже на день или время, хотя разобрать не вышло: «числа тридцатого», «после обеда», «часа в четвёртом».
const NUMBER_WORD = `${ORDINAL.map(([s]) => s).join('|')}|двадц|тридц`
const DAY_HINT = new RegExp(fold(`(?<!\\p{L})(?:числ|следующ|выходн|недел|через|праздник|канун|нов\\p{L}+\\s+год|апта|демалыс|күннен|next|weekend|after|new\\s+year|${NUMBER_WORD}|${MONTHS.join('|')})`), 'u')
const TIME_HINT = new RegExp(fold(`(?<!\\p{L})(?:утр|обед|вечер|дн[её]м|час(?!т)|полов|после|около|ближе|перед|минут|түс|кеш|таң|morning|afternoon|evening|lunch|around|past|quarter|half|${NUMBER_WORD})`), 'u')
export const hintsDay = (text: string) => DAY_HINT.test(plain(text))
/** Кроме разобранных дней назван ещё какой-то: «завтра и в сочельник, числа двадцатого». */
export const hintsMoreDays = (text: string, now = Date.now()) => DAY_HINT.test(parseDays(plain(withoutPhones(text)), now).rest)
export const hintsTime = (text: string) => TIME_HINT.test(plain(text))

// После числа: это не час («2 человека», «60 мин», «6 000 тенге»).
const UNITS = 'мин|чел|тг|тенге|₸|руб|%|лет|год|раз|мес|недел|дн|день|day|min|people|person|адам|жас|рет|процед|услуг|штук|шт'
const NOT_HOUR = `(?!\\s*(?:\\d|[:.]\\d|-[0-5][05](?!\\d)|${UNITS}))`

// ── Число месяца без месяца ──

// «Маникюр 31 в 12:00», «31» на вопрос о дне. Само по себе такое число дату не создаёт (в mentionedDays его
// нет): им только подтверждается дата, которую назвала модель. Перед днём не бывает «в», «к», «до», «мне».
const NOT_DAY_BEFORE = `в|к|ко|до|с|со|от|за|по|через|сағат|at|by|from|till|until|to|for|мне|ей|ему|им|их|нас|нам|вас|маған|дочк\\p{L}*|доч\\p{L}*|сын\\p{L}*|номер|дом|кв|квартир\\p{L}*|кабинет|размер|возраст|цен[аыу]|№|${MONTHS.join('|')}`
const NOT_DAY_AFTER = `[.,:/-]?\\d|[.,:/-]\\s?\\d{2}(?!\\d)|₸|%|\\$|тыс|мың|час|сағат|ч(?!\\p{L})|м(?!\\p{L})|см|км|к(?!\\p{L}|\\s)|персон|гост|кісі|подруг|девоч|ребен|ребят|дет|рук|ног|пальц|этаж|подъезд|квартал|маникюр(?:а|ов)|педикюр(?:а|ов)|стрижк[иа]|стрижек|мест|окн|мастер|кун(?!\\p{L}*\\s*\\?)|${UNITS}|${MONTHS.join('|')}`
const DAY_NUMBER = new RegExp(fold(`(?<![\\p{L}\\d:+/№#.-]|\\d[,\\s]|(?<!\\p{L})(?:${NOT_DAY_BEFORE})\\.?\\s)(0?[1-9]|[12]\\d|3[01])(?!\\d)(?:-?(?:іне|не|на|ға|ге|қа|ке|інші|ші|шы|да|де|та|те|st|nd|rd|th))?(?!\\p{L})(?!\\s*(?:${NOT_DAY_AFTER}))`), 'gu')
const CLOCK = /(?<![\d.:])(?:[01]?\d|2[0-3])(?:\s*:\s*[0-5]\d|\.(?:00|30))(?!\d)/g
const ASKS_DAY = foldRe(/(?<!\p{L})(?:день|дню|дат[ауеы]|числ[оау]|когда|күн\p{L}*|қашан|day|date|when)(?!\p{L})/u)
/** Агент спросил о дне: «31» или «4» в ответ это день. */
export const asksDay = (text: string) => plain(text).split(/(?<=[.!?\n])/).some(s => s.includes('?') && ASKS_DAY.test(s))

/**
 * Числа месяца в словах клиента: ближайшая такая дата и то же сообщение без этого числа (оно не может быть
 * сразу днём и часом). До 23 это может быть и час, поэтому нужен вопрос о дне или другое, явное время.
 */
export function dayNumbers(text: string, asked: boolean, now = Date.now()): { date: string; rest: string }[] {
  const body = plain(withoutPhones(text))
  const found: { date: string; rest: string }[] = []
  for (const m of body.replace(CLOCK, c => '§'.repeat(c.length)).matchAll(DAY_NUMBER)) {
    const n = Number(m[1])
    const rest = `${body.slice(0, m.index)} ${body.slice(m.index + m[0].length)}`
    if (n <= 23 && (parseDays(body, now).days.length > 0 || !(asked || mentionedTimes(rest, 'agent', now).length > 0))) continue
    const date = Array.from({ length: 62 }, (_, i) => almatyDay(now + i * DAY_MS)).find(d => Number(d.slice(8)) === n)
    if (date) found.push({ date, rest })
    if (found.length > 3) break
  }
  return found
}

const toHours = (h: number, half: string | undefined) =>
  !half ? null : new RegExp(`^${AM}$`).test(half) ? [h % 12] : [h % 12 + 12]

/**
 * Названное время. client: слова клиента, годится и голое «в три», «15». agent: ответ модели или
 * сценария, берём только то, что точно время («15:00», «в 15», «3 pm»): цен и длительностей там много.
 */
export function mentionedTimes(text: string, from: 'client' | 'agent', now = Date.now()): TimeMention[] {
  // «15.00» раньше даты: «15.00» датой быть не может, а «15.10» может быть и тем и другим.
  let rest = plain(withoutPhones(text))
  const found: TimeMention[] = []
  const take = (re: RegExp, make: (m: string[]) => TimeMention | null, keep = false) => {
    rest = rest.replace(re, (...args) => {
      const t = make(args as string[])
      if (!t) return args[0]
      found.push(t)
      return keep ? args[0] : ' '
    })
  }
  take(new RegExp(`(?<![\\d.:]|через\\s)(\\d{1,2})(?::([0-5]\\d))?\\s*(${AM}|${PM})(?!\\p{L})`, 'gu'), ([, h, m, half]) =>
    (Number(h) >= 1 && Number(h) <= 12 ? { hours: toHours(Number(h), half)!, minute: m ? Number(m) : null } : null))
  take(/(?<![\d.:])([01]?\d|2[0-3])\s*:\s*([0-5]\d)(?!\d)/g, ([, h, m]) => ({ hours: Number(h) < 12 && h.length === 1 ? anyHalf(Number(h)) : [Number(h)], minute: Number(m) }))
  take(/(?<![\d.:])([01]?\d|2[0-3])[.-]([0-5][05])(?!\d|\.\d)/g, ([, h, m]) => ({ hours: anyHalf(Number(h)), minute: Number(m) }), true)
  rest = parseDays(rest, now).rest
  // «15ч30», «15 ч 30 мин», «3 часа 30 минут». После дат: «в 15 часов 30 декабря».
  take(/(?<![\d.:])([01]?\d|2[0-3])\s?(?:ч|час\p{L}*)\.?\s?([0-5]\d)(?:\s?м(?:ин\p{L}*)?)?(?![\p{L}\d]|[:.]\d)/gu, ([, h, m]) => ({ hours: anyHalf(Number(h)), minute: Number(m) }))

  const fuzzy = MINUTE_WORDS.test(rest)
  const hour = (n: number): TimeMention | null => (n > 23 ? null : { hours: anyHalf(n), minute: null })
  const clock = '\\s*(?:час\\p{L}*|ч|o\'?clock|сагат\\p{L}*)(?!\\p{L})'
  // «15 00» и «1500»: только в словах клиента и только если это не сумма.
  if (from === 'client') take(new RegExp(`(?<![\\d.:+])([01]?\\d|2[0-3])\\s([0-5][05])(?![\\d.:]|\\s*(?:${UNITS}))|(?<![\\d.:+])(?!2025)([01]\\d|2[0-3])([0-5][05])(?![\\d.:]|\\s*(?:${UNITS}))`, 'gu'),
    ([, h, m, hh, mm]) => ({ hours: h ? anyHalf(Number(h)) : [Number(hh)], minute: Number(m ?? mm) }))
  take(new RegExp(`(?<!\\p{L})(?:в|к|at|by|сагат)\\s+(\\d{1,2})(?!\\d)${NOT_HOUR}(?:${clock})?`, 'gu'), ([, h]) => hour(Number(h)))
  if (from === 'client') {
    take(new RegExp(`(?<![\\d.:])(\\d{1,2})(?!\\d)${NOT_HOUR}`, 'gu'), ([, h]) => hour(Number(h)))
    for (const [stem, h] of HALF) take(new RegExp(`(?<!\\p{L})(?:пол|половин\\p{L})\\s?-?\\s?${stem}\\p{L}*`, 'gu'), () => hour(h))
    for (const [w, h] of HOUR_WORDS) take(word(w), () => hour(h))
    // Русское «он» не должно значить «десять»: казахское число считаем временем только с «сағат» или окончанием.
    // «Онда» это «тогда», поэтому «он» только с «сағат».
    for (const [w, h] of KK_HOURS) take(word(w === 'он' ? `сағат\\s+${w}${KK_CASE}?` : `сағат\\s+${w}${KK_CASE}?|${w}${KK_CASE}`), () => hour(h))
  }
  return fuzzy ? found.map(t => (t.minute === null ? { ...t, minute: -1 } : t)) : found
}

/** Подходит ли названное время к «15:30». minute -1: минуты сказаны словами, проверяем только час. */
export function timeMatches(t: TimeMention, hm: string): boolean {
  const [h, m] = hm.split(':').map(Number)
  if (!t.hours.includes(h)) return false
  return t.minute === null ? m === 0 : t.minute === -1 || t.minute === m
}
