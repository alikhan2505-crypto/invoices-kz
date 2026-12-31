import { resolveAgainstList, type BookingToolInput } from './bookingDrafts'
import { asksDay, dayNumbers, foldRe, hintsDay, hintsTime, mentionedDays, mentionedTimes, phonesIn, plain, timeMatches, type TimeMention } from './bookingTime'
import { splitSentences } from './sentences'

// Что из переданного моделью действительно прозвучало в диалоге. Принудительный вызов инструмента
// заставляет модель чем-то заполнить поля, и без этой проверки в заявку попали бы выдуманные время,
// имя или телефон. Имя и телефон берутся только из слов клиента. Услугу, день и время мог предложить и
// агент («Подойдёт 15:00?» «Да»), но только один вариант и только если клиент ответил согласием. Не
// нашли: поле считается недостающим, агент называет его клиенту точно, и на следующем ходе оно уже есть.

/** Переписка по порядку, последней строкой новое сообщение клиента. at: когда написано, если известно. */
export interface DialogLine { from: 'client' | 'agent'; text: string; at?: number }
export interface DialogWords { lines: DialogLine[] }

export const clientTexts = (w: DialogWords) => w.lines.filter(l => l.from === 'client').map(l => l.text)
export const currentText = (w: DialogWords) => w.lines[w.lines.length - 1]?.text ?? ''

export const BOOKING_FIELDS = ['service_name', 'requested_date', 'requested_time', 'customer_name', 'customer_phone'] as const
export type BookingField = typeof BOOKING_FIELDS[number]

const LATIN: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ж: 'zh', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p',
  р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'iu', я: 'ia',
}
// «Алия» и «Aliya» это одно имя.
const latin = (text: string) => plain(text).replace(/[а-я]/g, c => LATIN[c] ?? c).replace(/[yj]/g, 'i')
const tokens = (text: string) => latin(text).match(/[\p{L}]+/gu) ?? []

const NOT_A_NAME = new Set(['клиент', 'клиентка', 'клиента', 'гость', 'посетитель', 'сайта', 'неизвестно', 'неизвестный', 'имя', 'я', 'меня', 'мне', 'мен', 'маған', 'не', 'указано',
  'client', 'customer', 'guest', 'visitor', 'unknown', 'name', 'me', 'my', 'none', 'null', 'user'].map(latin))

// ── для кого запись ──

export const PERSON = foldRe(/(?<!\p{L})(?:доч\p{L}*|муж(?:а|у|ем)?|жен[ауеы]|мам[ауеы]|пап[ауеы]|сестр\p{L}*|брат(?:а|у|ом|ик\p{L}*)?|сын(?:а|у|ом|ок|очк\p{L}*|ишк\p{L}*)?|подруг\p{L}*|подружк\p{L}*|друга|ребен\p{L}*|бабушк\p{L}*|внуч?к\p{L}*|тет[юяе]|коллег\p{L}*|свекров\p{L}*|девушку|сіңлі\p{L}*|қызым\p{L}*|ұлым\p{L}*|балам\p{L}*|анам\p{L}*|апам\p{L}*|інім\p{L}*|күйеуім\p{L}*|әйелім\p{L}*|әпкем\p{L}*|досым\p{L}*|құрбым\p{L}*|(?:my\s+)?(?:daughter|son|husband|wife|mother|mom|sister|brother|friend))(?!\p{L})/u)
const PERSONS = new RegExp(PERSON.source, 'gu')
export const SELF = foldRe(/(?<!\p{L})(?:нам|нас|меня|мне|себя|мені|маған|me|myself)(?!\p{L})/u)
const SELVES = new RegExp(SELF.source, 'gu')
export const BOOK_VERB = foldRe(/(?<!\p{L})(?:запиш\p{L}*|записать(?:ся)?|забронир\p{L}*|жазы[ңп]\p{L}*|жазылайын|жазылғым|book|reserve|schedule)(?!\p{L})/u)
export const PAST = foldRe(/(?<!\p{L})(?:был[аи]?|делал[аи]?|ходил[аи]?|вчера|прошл\p{L}*|кеше|yesterday|last)(?!\p{L})/u)

// Записывают того, кто назван дополнением: «дочку», «маме», «мужа», «сіңлімді». «Подруга посоветовала»,
// «муж привезёт», «телефон мужа», «у сестры свадьба» это рассказ, а не просьба о записи.
const OBJECT_CASE = /^(?:\p{L}+[уюе]|дочь|дочери|свекрови|мужа|брата|братика|сына|сыночка|друга|ребенка|внука|(?:синли|кызым|улым|балам|анам|апам|иним|куйеуим|айелим|апкем|досым|курбым)\p{L}*(?:[дт][ыи]|[гк]?[ае]))$/u
export const isObject = (word: string) => PERSON.test(plain(word)) && OBJECT_CASE.test(plain(word))
const MINE = '(?:(?:(?:мо|сво)\\p{L}+|my|еще|тоже|также|и|пожалуйста,?)\\s+)*'
const NOT_FOR = new RegExp(`(?<!\\p{L})(?:у|от|к|ко|с|со|без|про|о|об|из|with|from|like|телефон\\p{L}*|номер\\p{L}*)\\s+${MINE}$`, 'u')
const WITH_US = new RegExp(`(?<!\\p{L})(?:нам|нас)\\s+со?\\s+${MINE}$`, 'u')
const FOR_THEM = new RegExp(`(?<!\\p{L})(?:для|for)\\s+${MINE}$`, 'u')
const AND_BEFORE = new RegExp(`(?<!\\p{L})(?:и|and|жане)\\s+${MINE}$`, 'u')
const NAME = '(?:,?\\s+\\p{Lu}\\p{L}+,?)?'
const NAMED = new RegExp(`^${NAME}\\s+(?:(?:завтра|сегодня|послезавтра|еще)\\s+)*`, 'u')
const ENDS_NEXT = new RegExp(`^${NAME}\\s*(?:$|[,.!?)]|(?:и|and)\\s)`, 'u')
const WANTS_NEXT = new RegExp(`^${NAME}\\s+(?:(?:тоже|также|also)\\s+)?(?:хо[чт]\\p{L}+|wants|would\\s+like)(?!\\p{L})`, 'u')
const NEEDS = foldRe(/(?<!\p{L})(?:нуж(?:н[аоы]?|ен)|надо|керек|needs?)(?!\p{L})/u)
const BOOKS_KK = /(?<!\p{L})жаз\p{L}*/u
const ENDS_WITH_BOOK = new RegExp(`${BOOK_VERB.source},?\\s+${MINE}$`, 'u')
const STARTS_WITH_BOOK = new RegExp(`^,?\\s+${MINE}${BOOK_VERB.source}`, 'u')
const namesService = (text: string) => FAMILIES.some(([, people]) => people.test(text))
const firstIsService = (after: string) => namesService(plain(after).match(/^\s*\p{L}+/u)?.[0] ?? '')
// После человека названо, на что его записать: «дочку Дану тоже», «сестру на 15:00», «маме педикюр». Просто
// «ребенка в 17:00» и «ребенка на тренировку» не о записи. joined: перед ним «и», тогда хватает «в 16:00».
function slotNext(after: string, joined: boolean): boolean {
  const start = after.match(NAMED)
  if (!start) return false
  const rest = after.slice(start[0].length)
  if (/^(?:тоже|также|де|да|too|also)(?!\p{L})/u.test(rest) || firstIsService(rest)) return true
  if (joined && (/завтра|сегодня/.test(start[0]) || /^(?:на|в|к|for|at|on|tomorrow|today|\d)(?!\p{L})/u.test(rest))) return true
  const on = rest.match(/^(?:на|for)\s+/)
  return !!on && (firstIsService(rest.slice(on[0].length)) || /^(?:\d|завтра|послезавтра|сегодня|tomorrow|today)/.test(rest.slice(on[0].length)))
}

// Предложения с исходными заглавными буквами: по ним видно имя после «дочку». Длина та же, что у plain.
const sentencesOf = (text: string) => splitSentences(text.normalize('NFC').replace(/ё/g, 'е').replace(/[^\S\n]+/g, ' ').replace(/\s*\n\s*/g, '\n')).map(s => ({ raw: s.text, t: plain(s.text) }))

/** Клиент записывает себя. «Перезвоните мне», «мне посоветовали» это не о том. */
export const booksSelf = (text: string) => sentencesOf(text).some(({ raw, t }) => [...t.matchAll(SELVES)].some(m => {
  const before = t.slice(0, m.index)
  const after = raw.slice(m.index + m[0].length)
  if (/(?<!\p{L})(?:у|к|ко|от|про)\s+$/u.test(before)) return false
  const joined = AND_BEFORE.test(before)
  return ENDS_WITH_BOOK.test(before) || STARTS_WITH_BOOK.test(plain(after)) || slotNext(after, joined) || /^,?(?:\s+\p{Lu}\p{L}+,?)?\s+(?:и|с|со|and)\s/u.test(after)
    || (joined && ENDS_NEXT.test(after)) || (/^(?:мени|маган)$/.test(m[0]) && BOOKS_KK.test(t))
}))

/** Записывают другого человека. «Приду с подругой» это не запись для неё, а «нам с дочкой» запись обеих. */
export const booksPerson = (text: string) => sentencesOf(text).some(({ raw, t }) => [...t.matchAll(PERSONS)].some(m => {
  const before = t.slice(0, m.index)
  const after = raw.slice(m.index + m[0].length)
  if (WITH_US.test(before) || FOR_THEM.test(before)) return true
  if (NOT_FOR.test(before)) return false
  const books = BOOK_VERB.test(t) || BOOKS_KK.test(t)
  const joined = AND_BEFORE.test(before)
  if (ENDS_WITH_BOOK.test(before)) return true
  // По-английски падежа нет: «my friend recommended you» отличает только соседство.
  if (isObject(m[0]) || (joined && /[a-z]$/.test(m[0]))) {
    return slotNext(after, joined) || (joined && ENDS_NEXT.test(after)) || (!booksSelf(raw) && (books || (NEEDS.test(t) && namesService(t))))
  }
  return WANTS_NEXT.test(after) && (books || namesService(t) || /\sна\s/.test(after))
}))

/**
 * Последняя просьба о другом человеке: реплики клиента с этого места. Имя собеседника для неё не годится.
 * mixed: в той же реплике записывают и себя, чьё имя передала модель, решает она.
 */
function forPerson(client: string[]): { lines: string[]; mixed: boolean } | null {
  let from = -1
  for (let i = client.length - 1; i >= 0; i--) {
    if (booksPerson(client[i])) from = i
    else if (booksSelf(client[i])) break
  }
  return from < 0 ? null : { lines: client.slice(from), mixed: client.slice(from).some(t => booksPerson(t) && booksSelf(t)) }
}

// ── мастер ──

const CASE_END = /^[aeiou]{0,2}(?:i|m|mi|ga|ge|ka|ke|na|ne|nin|din|tin|di|ti|ni|dan|den|tan|ten|nan|nen|da|de|ta|te|men|ben|s)?$/
const NOT_THIS = foldRe(/(?<!\p{L})(?:не|кроме|вместо|except|not)\s+(?:\p{L}{1,2}\s+)?$/u)
const ANY_MASTER = foldRe(/(?<!\p{L})(?:люб(?:ой|ому|ого|ым|ая|ую)|без\s+разницы|все\s+равно|не\s?важно|any|кез\s+келген|бәрібір)(?!\p{L})/u)

const OTHER_MASTER = foldRe(/(?<!\p{L})(?:(?:друг\p{L}+|ин(?:ого|ому)|басқа|another|other|different)\s+(?:мастер|шебер|master|stylist)\p{L}*|к\s+друг(?:ому|ой)(?=\s*(?:$|[^\p{L}\s]|(?:на|в|тогда|пожалуйста)(?!\p{L})))|someone\s+else)/u)
const TO_MASTER = foldRe(/(?<!\p{L})(?:к|ко|у|with|to|мастер\p{L}*|шебер\p{L}*|master|stylist)\s+(?:мастер\p{L}*\s+)?$/u)
const DOUBTS = /(?<!\p{L})не(?!\p{L}|\s+мог)/u

// «Динара» → «Динаре», «Руслан» → «Руслану», «Павел» → «Павлу».
const nameStems = (name: string) => tokens(name).filter(k => k.length >= 3).flatMap(k => [k, k.slice(0, Math.max(3, k.length - 1)), k.replace(/[eo](?=\p{L}$)/u, '')]).filter(k => k.length >= 3)

/**
 * Мастера салона, названные в тексте в любом падеже. «Не к Ларисе» не считается. to: сказано «к Ларисе»,
 * «Ларисаға», «мастер Лариса», то есть это именно мастер, а не имя клиентки. doubts: «у Ларисы не понравилось».
 */
export interface MasterMention { name: string; to: boolean; doubts: boolean; at: number }
export function masterMentions(said: string, masters: string[]): MasterMention[] {
  if (masters.length === 0) return []
  const found: MasterMention[] = []
  for (const part of plain(said).matchAll(/[^,.;!?\n]+/g)) {
    const [t] = part
    const doubts = PAST.test(t) || DOUBTS.test(t)
    for (const m of t.matchAll(/\p{L}+/gu)) {
      const [w] = tokens(m[0])
      if (!w || NOT_THIS.test(t.slice(0, m.index)) || /^\s+не(?!\p{L})|^\s+баска/u.test(t.slice(m.index + m[0].length))) continue
      const fits = masters.map(name => ({ name, stem: Math.max(0, ...nameStems(name).filter(k => w.startsWith(k) && CASE_END.test(w.slice(k.length))).map(k => k.length)) }))
      const best = Math.max(...fits.map(f => f.stem))
      if (best > 0) for (const f of fits.filter(f => f.stem === best)) found.push({ name: f.name, to: TO_MASTER.test(t.slice(0, m.index)) || /^[aeiou]?(?:ga|ge|ka|ke|na|ne)$/.test(w.slice(f.stem)), doubts, at: part.index + m.index })
    }
  }
  return found
}
export const mastersIn = (said: string, masters: string[]) => [...new Set(masterMentions(said, masters).map(m => m.name))]
/** «Только не к Ларисе», «кроме Ларисы»: masterMentions таких пропускает. */
const DENIED = new RegExp(`${NOT_THIS.source.replace(/\$$/, '')}(\\p{L}+)`, 'gu')
const mastersDenied = (said: string, masters: string[]) => (masters.length === 0 ? [] : [...plain(said).matchAll(DENIED)].flatMap(m => mastersIn(m[1], masters)))

// «К Тане», «к Саше»: просят мастера, которого сервер в списке салона не узнал. Имя видно по заглавной
// букве или по тому, что его же начало передала модель («к тане» и «Татьяна»).
const TO_NAME = /(?<!\p{L})[Кк]о?\s+(?:мастер\p{L}*\s+)?(\p{L}{3,})/gu
const NOT_MASTER_NAME = foldRe(/^(?:мастер|вам|трем|сожален|нов|наурыз|рождеств|праздник)/u)
const asksStranger = (said: string, masters: string[], asked: string) => masters.length > 0 && [...said.matchAll(TO_NAME)].some(([, w]) =>
  (/^\p{Lu}\p{Ll}/u.test(w) || (!!asked && latin(w).slice(0, 2) === latin(asked).slice(0, 2)))
  && ![NOT_MASTER_NAME, NOT_OBJECT, ANY_MASTER, OTHER_MASTER].some(re => re.test(plain(w))) && !FAMILIES.some(([, people]) => people.test(plain(w))) && mastersIn(w, masters).length === 0)

/** Из имени остаются только слова, которые клиент написал сам (окончание может отличаться). */
export function saidName(name: string, client: string[]): string {
  const said = client.flatMap(tokens)
  return name.trim().split(/\s+/).filter(part => {
    const [t] = tokens(part)
    if (!t || t.length < 2 || NOT_A_NAME.has(t) || (PERSON.test(plain(part)) && !/^\p{Lu}/u.test(part))) return false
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

// ── Отказ и вопрос в словах клиента ──

const DECLINES = foldRe(/передума|(?<!\p{L})не\s+(?:надо|нужно|хочу|буду|смогу|стоит)|в\s+другой\s+раз|керек\s+емес|never\s*mind|no\s+thank|changed\s+my\s+mind/u)
const HESITATES = foldRe(/подума|(?<!\p{L})(?:не\s+(?:получ|успе|прид|приед|знаю|уверен|решил)|пока\s+не|погоди|уже\s+занят|я\s+занят)|минут(?:к|оч)|секунд|подожд|перезвон|кейін|ойлан|тұра\s+тұр|білмей|(?<!\p{L})(?:later|think|wait|hold\s+on|not\s+sure)(?!\p{L})/u)
const LATER = foldRe(/(?<!\p{L})(?:потом|попозже|позже|позднее)(?!\p{L})|^[^\p{L}]*(?:нет|жоқ|no)(?!\p{L})/u)
export const INFO = foldRe(/(?<!\p{L})(?:сколько|почему|зачем|какой|какая|какие|какую|где|как|цен[аыу]\p{L}*|стоит|стоимость|адрес|қанша|қайда|қалай|неге|баға\p{L}*|how|what|where|why|price|cost)(?!\p{L})/u)
export const asksBack = (text: string) => text.includes('?') || INFO.test(plain(text))

/** Клиент отказался, передумал или просит подождать: оформлять за него ничего нельзя. */
export function refuses(text: string): boolean {
  const t = plain(text)
  if (phonesIn(t).length > 0 || BOOK_VERB.test(t)) return false
  if (DECLINES.test(t) || HESITATES.test(t)) return true
  // «Нет, на 16:00» и «позже, в 17:00» это другой выбор, а не отказ.
  return LATER.test(t) && mentionedTimes(t, 'client').length === 0 && mentionedDays(t).length === 0
}

// ── Предложенное агентом ──

const NOT_OFFER = foldRe(/занят|заброниров|недоступ|(?<!\p{L})нет\s+(?:мест|окон|врем)|работа(?:ем|ет|ют)|открыт|открыва|закры|график|режим|бос\s+емес|жұмыс|busy|taken|booked|open|clos|hours/u)

/** «До 20:00», «с 10:00», «15:00–16:30», «10:00-ден 20:00-ге дейін»: часы работы и концы промежутков о записи не говорят. */
export const withoutRanges = (text: string) => plain(text)
  .replace(/\d{1,2}(?:[:.]\d{2})?\s*-?\s*[дтн][ае]н\s+\d{1,2}(?:[:.]\d{2})?\s*-?\s*[гк][ае](?!\p{L})/gu, ' ')
  .replace(/[–—-]\s*\d{1,2}[:.]\d{2}/g, ' ').replace(/(?<!\p{L})(?:до|с|from|until|till|by|between)\s+\d{1,2}(?:[:.]\d{2})?/gu, ' ')

const sameTime = (a: TimeMention, b: TimeMention) => a.hours.some(h => b.hours.includes(h)) && (a.minute ?? 0) === (b.minute ?? 0)
const sameDay = (a: string[], b: string[]) => a.some(d => b.includes(d))

// Агент перечислил окна или часы работы: выбора клиента в этом нет. Засчитывается один вариант на всё
// сообщение или один вариант в завершающем вопросе («Свободно в 11:00 и 13:00. Записать на 11:00?»).
function offered<T>(text: string, read: (sentence: string) => T[], same: (a: T, b: T) => boolean): T[] {
  const single = (found: T[]) => found.every(f => same(f, found[0]))
  const per = splitSentences(text).filter(s => !NOT_OFFER.test(plain(s.text)))
    .map(s => ({ question: s.text.includes('?'), found: read(withoutRanges(s.text)) })).filter(s => s.found.length > 0)
  const all = per.flatMap(s => s.found)
  if (all.length > 0 && single(all)) return all
  const last = per[per.length - 1]
  return last?.question && single(last.found) ? last.found : []
}

/** Строки агента, на которые клиент следом ответил согласием или данными. */
function accepted(w: DialogWords): DialogLine[] {
  return w.lines.filter((l, i) => {
    if (l.from !== 'agent') return false
    const answer = w.lines.slice(i + 1).find(n => n.from === 'client')
    return !!answer && !refuses(answer.text) && !(asksBack(answer.text) && phonesIn(answer.text).length === 0)
  })
}

/** Все дни и время, которые можно считать словом клиента: сказанные им и предложенные агентом с его согласия. */
export function agreedDays(w: DialogWords, now = Date.now()): string[][] {
  return [
    ...w.lines.filter(l => l.from === 'client').flatMap(l => mentionedDays(l.text, l.at ?? now)),
    ...accepted(w).flatMap(l => offered(l.text, s => mentionedDays(s, l.at ?? now), sameDay)),
  ]
}
export function agreedTimes(w: DialogWords): TimeMention[] {
  return [
    ...clientTexts(w).flatMap(t => mentionedTimes(t, 'client')),
    ...accepted(w).flatMap(l => offered(l.text, s => mentionedTimes(s, 'agent'), sameTime)),
  ]
}

// «Маникюр 31 в 12:00»: число месяца без месяца и переписка, в которой оно уже не час.
function numberDays(w: DialogWords, now: number): { date: string; words: DialogWords }[] {
  return w.lines.flatMap((l, i) => (l.from !== 'client' ? [] : dayNumbers(l.text, w.lines[i - 1]?.from === 'agent' && asksDay(w.lines[i - 1].text), l.at ?? now)
    .map(({ date, rest }) => ({ date, words: { lines: w.lines.map(x => (x === l ? { ...l, text: rest } : x)) } }))))
}

/** День и время прозвучали: инструменту есть с чем работать. Какой это день, решает модель. */
export const slotNamed = (w: DialogWords, now = Date.now()) =>
  (agreedDays(w, now).length > 0 && agreedTimes(w).length > 0) || numberDays(w, now).some(d => agreedTimes(d.words).length > 0)

// ── мастер и пожелания: модель любит дописать своё ──

// «Динара завтра не работает», «у Ларисы занято»: этого мастера агент не предлагает.
const NOT_FREE = foldRe(/занят|заброниров|недоступ|отдыха|выходн|отпуск|уже\s+(?:есть|назначен\p{L}*)\s+запис|(?<!\p{L})(?:не|нет|жоқ|not|off|busy|taken|booked)(?!\p{L})|бос\s+емес|істемей|n't|unavailable/u)
const CLAUSE = foldRe(/[,;]|:\s|\s[—–-]\s|(?<!\p{L})(?:но|а|зато|или|либо|немесе|but|or)(?!\p{L})/u)

// Как зовут саму клиентку: «меня зовут Динара» и ответ на вопрос об имени. Мастера могут звать так же.
// «Я Динару хочу» это выбор мастера, а в вопросе, где названы мастера, отвечать могут и о них.
const CALLS_SELF = foldRe(/(?<!\p{L})(?:зовут|мо[её]\s+имя|имя|я(?=[\s:,-]+\p{L}+\s*(?:$|[^\p{L}\s]))|это|атым|есімім|name\s+is|i'm|i\s+am)[\s:,-]+(\p{L}{2,})/gu)
const ASKS_NAME = foldRe(/зовут|(?<!\p{L})имя|(?<!\p{L})аты(?:ңыз|\s)|есім|(?<!\p{L})name/u)
const saidNames = (w: DialogWords, masters: string[]) => w.lines.flatMap((l, i) => {
  if (l.from !== 'client') return []
  const t = plain(l.text)
  const asked = w.lines[i - 1]?.from === 'agent' ? plain(w.lines[i - 1].text) : ''
  const answer = ASKS_NAME.test(asked) && !/мастер|шебер|master|stylist/u.test(asked) && mastersIn(asked, masters).length === 0 ? t.match(/^[^\p{L}]*(\p{L}+(?:\s\p{L}+)?)\s*(?:$|[^\p{L}\s])/u)?.[1] : undefined
  return [...[...t.matchAll(CALLS_SELF)].map(m => m[1]), ...(answer ? [answer] : [])]
})

/**
 * Кого из мастеров клиент выбрал. last: сказал «к Ларисе», ответил именем на вопрос о мастере или
 * согласился на единственного предложенного. allowed: кого может передать модель, даже если сам клиент имени
 * не произнёс («Лариса отдыхает, работает Динара» «Хорошо»). «Другой мастер» прежний выбор снимает.
 */
function chosenMasters(w: DialogWords, masters: string[], own: string, time: string, requested: string): { refused: Set<string>; allowed: (name: string) => boolean; last: string | null; doubt: boolean } {
  const agreed = new Set(accepted(w))
  const ownNames = mastersIn(own, masters)
  const isOwn = (name: string) => ownNames.includes(name)
  // «Спасибо, Динара!» это обращение к клиентке. «Свободны Лариса и Динара» и «к Динаре» всё же мастера.
  const offers = (p: string, listed: boolean) => [...new Set(masterMentions(p, masters).filter(m => m.to || listed || !isOwn(m.name)).map(m => m.name))]
  const named = new Set<string>()
  const offeredBy = new Set<string>()
  const refused = new Set<string>()
  let last: string | null = null
  // Кто был выбран до предложения из двух мастеров: «к другой» отказывает ему, а не предложенному.
  let former: string | null = null
  // Выбор отдан салону: «любой», «другой».
  let anyone = false
  // Клиент просил о мастере то, чего точно не разобрать: «к другому», «не к Ларисе», «к Тане».
  let doubt = false
  let asked: string[] = []
  // Все, кого агент называл мастерами. Клиентка-тёзка назвала такое имя, а модель передала мастера: верим ей.
  const shown = new Set<string>()
  for (const l of w.lines) {
    if (l.from === 'agent') {
      former = null
      const parts = splitSentences(l.text).map(s => ({ question: s.text.includes('?'), free: plain(s.text).split(CLAUSE).filter(p => !NOT_FREE.test(p)).map(p => ({ p, who: offers(p, masterMentions(s.text, masters).some(m => !m.to && !isOwn(m.name))) })).filter(p => p.who.length > 0) })).filter(s => s.free.length > 0)
      const free = parts.flatMap(s => s.free)
      const all = [...new Set(free.flatMap(p => p.who))]
      asked = all
      for (const name of all) shown.add(name)
      if (!agreed.has(l)) continue
      const end = parts[parts.length - 1]
      const final = end?.question ? [...new Set(end.free.flatMap(p => p.who))] : []
      const one = all.length === 1 ? all[0] : final.length === 1 ? final[0] : null
      if (one) {
        offeredBy.add(one)
        // «Лариса работает?» «Да. Есть и Динара»: предложен один, но спрашивали о другом, и ему не отказано.
        const denied = plain(l.text).split(CLAUSE).filter(p => NOT_FREE.test(p)).flatMap(p => mastersIn(p, masters))
        if (final.length === 1 || [...named].every(n => n === one || denied.includes(n))) last = one
        else if (NOT_FREE.test(plain(l.text))) last = null
      }
      const slots = all.filter(name => free.some(p => p.who.length === 1 && p.who[0] === name && !!time && mentionedTimes(withoutRanges(p.p), 'agent').some(x => timeMatches(x, time))))
      for (const name of all) if (slots.includes(name) || all.every(n => n === name || named.has(n))) offeredBy.add(name)
      // «В 15:00 свободна Динара, в 16:00 Лариса» «В 15:00 пойдёт».
      if (all.length > 1 && slots.length === 1) [former, last] = [last, slots[0]]
      continue
    }
    const t = plain(l.text)
    const other = t.search(OTHER_MASTER)
    if (other >= 0 || ANY_MASTER.test(t)) {
      const old = former ?? last
      if (other >= 0 && old) refused.add(old)
      last = null
      anyone = true
    }
    const denied = mastersDenied(l.text, masters)
    for (const name of denied) refused.add(name)
    const stranger = asksStranger(l.text, masters, requested)
    const mentions = masterMentions(l.text, masters)
    for (const m of mentions) if (shown.has(m.name) && m.at > other) offeredBy.add(m.name)
    const said = mentions.filter(m => m.to || !isOwn(m.name))
    // «К Татьяне больше не хочу», «у неё не понравилось»: отказ это или нет, решит сотрудник.
    const unsure = said.filter(m => m.doubts).map(m => m.name)
    if (stranger || (last && [...denied, ...unsure].includes(last))) last = null
    for (const m of said) {
      if (m.at < other) refused.add(m.name)
      else { named.add(m.name); refused.delete(m.name) }
    }
    const picked = [...new Set(said.filter(m => m.at > other && !m.doubts && (m.to || (asked.includes(m.name) && !l.text.includes('?')))).map(m => m.name))]
    if (picked.length > 0) last = picked.length === 1 ? picked[0] : null
    if (picked.length === 1) doubt = false
    else if (picked.length > 1 || other >= 0 || denied.length > 0 || unsure.length > 0 || stranger) doubt = true
    asked = []
  }
  return { refused, allowed: name => !refused.has(name) && (anyone || named.has(name) || offeredBy.has(name)), last, doubt }
}

const NOT_RUSSIAN = /[әғқңөұүһі]|(?:[a-z]+[^a-zа-яё]+){3}/iu
/** Пожелания, которых клиент не говорил, в заявку не идут. Если он писал не по-русски, сверить их нечем. */
function saidNotes(notes: string, client: string[]): string {
  if (client.some(t => NOT_RUSSIAN.test(t))) return notes
  const said = client.flatMap(tokens)
  const parts = notes.split(/[,;.\n]+/).filter(p => p.trim())
  const kept = parts.filter(p => {
    const long = tokens(p).filter(t => t.length >= 4)
    return long.length > 0 && long.filter(t => said.some(s => s.startsWith(t.slice(0, 4)))).length * 2 >= long.length
  })
  return kept.length === parts.length ? notes : kept.map(p => p.trim()).join(', ')
}

// ── Услуга ──

// Прайс обычно на русском, а клиент пишет «ногти», «шаш қию», «haircut». Первое: как услуга названа в
// прайсе, второе: как её называют люди.
const FAMILIES: [RegExp, RegExp][] = ([
  [/маник|manicur|ногт|nail/u, /маник|manicur|(?<!\p{L})(?:ногт|ногот)|тырнақ|(?<!\p{L})nails?(?!\p{L})|шеллак|shellac|гель.?лак/u],
  [/педик|pedicur/u, /педик|pedicur|аяқ\p{L}*\s+тырнақ/u],
  [/стриж|haircut|шаш\p{L}*\s+қи/u, /стриж|(?:под|по)стри|(?<!\p{L})стричь|hair\s?cut|(?<!\p{L})trim|шаш\p{L}*\s+(?:қи|қы|алдыр|ал)/u],
  [/окраш|покрас|colou?r|бояу/u, /окра[шс]|покрас|(?<!\p{L})(?:краск|красить|крашу)|мелир|балаяж|тонир|шаш\p{L}*\s+боя|colou?r|(?<!\p{L})dye|highlight/u],
  [/уклад|причес|styling/u, /уклад|прическ|styling|blow.?dr|сәндеу/u],
  [/бров|brow/u, /бров|brow|(?<!\p{L})қас(?:тар|ты|ым|қа)?(?!\p{L})/u],
  [/ресни|lash/u, /ресни|lash|кірпік/u],
  [/массаж|massage/u, /массаж|massage|уқалау/u],
  [/эпил|шугар|восков|wax/u, /эпил|шугар|(?<!\p{L})воск|(?<!\p{L})wax|sugaring|түк\s+жұл/u],
  [/чистк|facial/u, /чистк|facial|бет\p{L}*\s+тазала/u],
  [/макияж|визаж|make.?up/u, /макияж|визаж|мейк|make.?up|бояну/u],
] as [RegExp, RegExp][]).map(([list, said]) => [foldRe(list), foldRe(said)])

// Названия услуг сравниваем по началу слов: «маникюр», «на маникюре», «manicure». Приставка не мешает.
// «Женская» и «детская» услугу не называют: «нужен маникюр» совпадало со «Стрижкой женской».
const FOR_WHOM = /^(?:zhen|muzh|dets|vzro)/
function serviceStems(service: string): string[] {
  const long = tokens(service).filter(t => t.length >= 4)
  const own = long.filter(t => !FOR_WHOM.test(t))
  return (own.length ? own : long).map(t => t.slice(0, 4))
}
const PREFIX = '(?:po|pod|pere|za|na|ob|o|vi|u|s|do)?'

export function mentionsService(text: string, service: string): boolean {
  const said = plain(text)
  const listed = plain(service)
  if (FAMILIES.some(([list, people]) => list.test(listed) && people.test(said))) return true
  const stems = serviceStems(service)
  if (stems.length > 0) {
    const starts = new RegExp(`^${PREFIX}(?:${stems.join('|')})`)
    return tokens(text).some(t => starts.test(t))
  }
  const words = new Set(tokens(text))
  const short = tokens(service)
  return short.length > 0 && short.every(t => words.has(t))
}

// «Запишите на гель», «хочу каре», «коррекцияға жазыңыз»: услугу клиент назвал словом, которого нет ни в
// прайсе, ни в списке выше. Сопоставить её с прайсом умеет только модель.
const OBJECT = [
  /(?<!\p{L})(?:на|хочу|хотела|хотел|сделать|нужн\p{L}{1,2}|надо|for|an?|get|my)\s+(?:(?:бы|мне|сделать|на|a|an|the)\s+)*(\p{L}{3,})/gu,
  /(?<!\p{L})(\p{L}{3,}(?:га|ге|ка|ке|на|не))\s+(?:\S+\s+){0,4}жаз/gu,
]
const NOT_OBJECT = foldRe(/^(?:завтр|послезавтр|сегодн|понедел|вторн|сред[уыа]|четверг|пятниц|суббот|воскрес|январ|феврал|март|апрел|ма[йя]|июн|июл|август|сентяб|октяб|ноябр|декабр|врем|час|запис|запиш|удобн|любо|обед|утр|вечер|днев|день|недел|выходн|свободн|ближайш|имя|номер|услуг|процедур|прийти|приехать|попасть|узнать|спросить|уточнить|друг|ваш|перв|втор|трет|два|три|четыр|пят|шест|сем|восем|девят|десят|одиннадц|двенадц|полов|полдень|это|тот|мене|маған|бізге|ертең|бүгін|бүрсігүн|сағат|күн|уақыт|дүйсенбі|сейсенбі|сәрсенбі|бейсенбі|жұма|сенбі|жексенбі|tomorrow|today|appointment|booking|reservation|visit|time|slot|monday|tuesday|wednesday|thursday|friday|saturday|sunday|name|phone|number|january|february|march|april|may|june|july|august|september|october|november|december)/u)
const namesUnknownService = (text: string) =>
  OBJECT.some(re => [...plain(text).matchAll(re)].some(m => !NOT_OBJECT.test(m[1]) && mentionedDays(m[1]).length === 0 && mentionedTimes(m[1], 'client').length === 0))

function serviceAgreed(service: string, w: DialogWords, services: string[]): boolean {
  const client = clientTexts(w)
  if (client.some(t => mentionsService(t, service))) return true
  // Агент перечислил прайс: это не выбор клиента.
  const others = (text: string) => services.filter(s => mentionsService(text, s) && !mentionsService(s, service))
  if (accepted(w).some(l => mentionsService(l.text, service) && others(l.text).length === 0)) return true
  return services.some(s => plain(s) === plain(service)) && !client.some(t => others(t).length > 0) && client.some(namesUnknownService)
}

// «Запишите ещё второй номер мужа»: заявка остаётся на прежнем номере.
const SPARE_PHONE = foldRe(/(?<!\p{L})(?:втор\p{L}*|запасн\p{L}*|дополнительн\p{L}*|second|another)\s+(?:номер|телефон|phone|number)/u)

const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '')

export interface Grounded {
  input: BookingToolInput
  missing: BookingField[]
  // День или время клиент как-то назвал, но разобрать не вышло: модель их поняла, осталось переспросить.
  confirm: boolean
  // Запись для другого человека: сохранённое имя собеседника не подставлять.
  forOther: boolean
  master: SaidMaster
}

/** last: кого клиент выбрал последним. doubt: просил о мастере, но кого, точно не понять. words: его слова об этом. */
export interface SaidMaster { last: string | null; doubt: boolean; words: string }

/**
 * Оставляет в аргументах инструмента только то, что прозвучало, и называет недостающее из услуги, дня и
 * времени. Имя и телефон решает исполнитель: у него есть ещё сохранённые контакты и номер WhatsApp.
 * since: когда создана последняя заявка, мастер из прежней просьбы на новую не переходит. knownName: имя
 * клиента, сохранённое раньше.
 */
export function groundBookingInput(raw: BookingToolInput, words: DialogWords, services: string[] = [], now = Date.now(), o: { masters?: string[]; since?: number; knownName?: string | null } = {}): Grounded {
  const client = clientTexts(words)
  const input: BookingToolInput = { ...raw }
  const missing: BookingField[] = []
  const { masters = [], since = -Infinity } = o

  const service = text(raw.service_name)
  if (!service || !serviceAgreed(service, words, services)) { delete input.service_name; missing.push('service_name') }

  // «Завтра» отсчитывается от дня, когда это написано, а не от сегодняшнего.
  const date = text(raw.requested_date)
  const days = agreedDays(words, now)
  const said = !!date && days.some(d => d.includes(date))
  const byNumber = said ? undefined : numberDays(words, now).find(d => d.date === date)
  const dayKnown = said || !!byNumber
  if (!dayKnown) delete input.requested_date

  const time = text(raw.requested_time)
  const times = agreedTimes(byNumber?.words ?? words)
  const timeKnown = !!time && times.some(m => timeMatches(m, time))
  if (!timeKnown) delete input.requested_time
  const recent = client.slice(-3).filter(t => !refuses(t))
  const dayUnclear = !dayKnown && days.length === 0 && recent.some(hintsDay)
  // minute -1: часы разобраны, минуты нет («без пятнадцати три» это 14:45).
  const timeUnclear = !timeKnown && times.every(m => m.minute === -1) && recent.some(hintsTime)
  const confirm = !!date && !!time && (dayUnclear || timeUnclear) && (dayKnown || dayUnclear) && (timeKnown || timeUnclear)
  if (!dayKnown && !confirm) missing.push('requested_date')
  if (!timeKnown && !confirm) missing.push('requested_time')

  const fresh = words.lines.filter((l, i) => i === words.lines.length - 1 || l.at === undefined || l.at > since)
  const own = [text(raw.customer_name), o.knownName ?? '', ...(masters.length ? saidNames(words, masters) : [])].join(', ')
  const asked = text(raw.master_name).replace(/^(?:мастер|шебер|master)\p{L}*\s+/iu, '')
  const chosen = chosenMasters({ lines: fresh }, masters, own, time, asked)
  let { last, doubt } = chosen
  if (asked) {
    const exact = resolveAgainstList(asked, masters)
    const heard = mastersIn(asked, masters)
    const known = masters.includes(exact) ? [exact] : heard
    // «К ней же»: мастер назван до последней заявки.
    const earlier = client.flatMap(t => masterMentions(t, masters)).filter(m => m.to || !mastersIn(own, masters).includes(m.name)).map(m => m.name)
    const isSaid = heard.length > 0 ? known.some(m => chosen.allowed(m) || (!chosen.refused.has(m) && earlier.includes(m))) : saidName(asked, client) !== ''
    // Имя, которого в салоне нет: «Таня», «Саша». «Любой», «мастер маникюра» и имя самой клиентки не выбор.
    const isName = heard.length > 0 || (/^\p{Lu}/u.test(asked) && !ANY_MASTER.test(plain(asked)) && !tokens(own).some(t => t === tokens(asked)[0]))
    if (isSaid && isName && (known.length === 1 || masters.length === 0)) input.master_name = known[0] ?? asked
    else {
      delete input.master_name
      if (isSaid && isName) [last, doubt] = [null, true]
    }
  }
  // Мастера назвали, а модель его не передала. В сообщении о двоих неясно, чей он.
  const current = currentText(words)
  const several = (booksPerson(current) && booksSelf(current)) || services.filter(s => mentionsService(current, s)).length > 1
  if (!input.master_name && last) {
    if (several) doubt = true
    else input.master_name = last
  }
  const about = (s: string) => masterMentions(s, masters).length > 0 || OTHER_MASTER.test(plain(s)) || mastersDenied(s, masters).length > 0 || asksStranger(s, masters, asked) || (doubt && !!asked && saidName(asked, [s]) !== '')
  let quote = ''
  if (doubt || input.master_name) for (let i = fresh.length - 1; i >= 0 && !quote; i--) if (fresh[i].from === 'client') quote = splitSentences(fresh[i].text).map(s => s.text.trim()).filter(about).join(' ')
  const master: SaidMaster = { last, doubt: doubt && !input.master_name, words: (quote || asked).slice(0, 120) }

  const notes = text(raw.notes)
  if (notes) input.notes = saidNotes(notes, client)

  const other = forPerson(clientTexts({ lines: fresh }))
  const name = saidName(text(raw.customer_name), other && !other.mixed ? other.lines : client)
  if (name) input.customer_name = name
  else delete input.customer_name
  const phone = text(raw.customer_phone)
  if (!saidPhone(phone, client)) delete input.customer_phone
  else if (SPARE_PHONE.test(plain(currentText(words)))) {
    const first = client.flatMap(phonesIn)[0]
    if (first && !saidPhone(phone, [first])) input.customer_phone = first
  }
  return { input, missing, confirm, forOther: !!other, master }
}
