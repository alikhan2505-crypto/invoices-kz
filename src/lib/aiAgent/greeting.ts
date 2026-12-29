// Стартовый сценарий агента (is_start) заменяет ответ только на пустое приветствие. Если клиент
// первым же сообщением о чём-то спросил, кнопки вместо ответа выглядят как «меня не услышали»
// (живой случай 29.12.2026: «Есть у вас маникюр, сколько стоит?» и в ответ «Хотите записаться?»).
//
// Правило: сообщение целиком состоит из слов приветствия (ru, kk, en, в том числе латиницей и без
// казахских букв), знаки и эмодзи не важны. Любое незнакомое слово, цифра или вопрос без слов
// означает «не приветствие»: сомнительный случай отдаём ИИ, он поздоровается и сам.
//
// Разбор по словам через \p{L}, а не через \b: \b в JS не видит границ кириллических слов.

const GREETINGS = [
  // русский
  'здравствуйте', 'здравствуй', 'здраствуйте', 'здраствуй', 'здравствуте', 'здрасте', 'здрасьте',
  'здравия желаю', 'привет', 'приветик', 'приветствую', 'приветствуем', 'здарова', 'здаров',
  'добрый день', 'добрый вечер', 'доброе утро', 'доброй ночи', 'доброго дня', 'доброго вечера', 'доброго утра',
  'день добрый', 'вечер добрый', 'утро доброе', 'доброго времени суток', 'доброго времени', 'доброго здоровья',
  'хай', 'хелло', 'хеллоу', 'алло', 'алло здравствуйте',
  // казахский
  'сәлем', 'сәлеметсіз бе', 'сәлеметсізбе', 'сәлеметсіздер ме', 'сәлеметсің бе', 'сәлеметпісіз', 'сәлеметпісіздер',
  'саламатсыз ба', 'саламатсызба', 'саламатсыздар ма', 'саламатсың ба', 'амансыз ба', 'амансыздар ма',
  'қайырлы таң', 'қайырлы күн', 'қайырлы кеш', 'қайырлы түн', 'армысыз', 'армысыздар', 'салам',
  'ассалаумағалейкум', 'ассалаумағалейкүм', 'ассаламуалейкум', 'ассаламалейкум', 'ассаламу алейкум', 'ассалам алейкум',
  'ассалаума алейкум', 'ассалаумаалейкум', 'салам алейкум', 'салам алейкүм', 'саламалейкум',
  // английский и латиница
  'hi', 'hello', 'hey', 'hiya', 'greetings', 'good morning', 'good day', 'good afternoon', 'good evening',
  'salem', 'salam', 'salemetsiz be', 'salamatsyz ba', 'salamatsiz ba', 'assalamu alaikum', 'assalamualaikum',
  'assalamu aleikum', 'salam aleikum', 'privet', 'zdravstvuyte', 'zdravstvuite',
  'dobryi den', 'dobryy den', 'dobriy den', 'dobryi vecher', 'dobryy vecher', 'dobriy vecher', 'dobroe utro',
  // просят само меню, и готовая фраза, которую Meta подставляет клиенту из рекламы: сути в ней нет
  'меню', 'каталог', 'начать', 'старт', 'можно узнать об этом подробнее',
]

// Слова, которые бывают рядом с приветствием и ничего не спрашивают.
const FILLERS = ['всем', 'вам', 'вас', 'еще раз', 'снова', 'there', 'everyone', 'again', 'баршаңызға', 'сіздерге', 'сізге']

// Казахские буквы на клавиатуре часто заменяют русскими («салеметсиз бе», «кайырлы кун»).
const PLAIN: Record<string, string> = { ё: 'е', ә: 'а', і: 'и', ы: 'и', қ: 'к', ғ: 'г', ң: 'н', ө: 'о', ұ: 'у', ү: 'у', һ: 'х' }

function words(text: string): string[] {
  const plain = text.normalize('NFC').toLowerCase().replace(/[ёәіықғңөұүһ]/g, c => PLAIN[c])
    // «приветттт», «хаааай»
    .replace(/(\p{L})\1{2,}/gu, '$1')
  return plain.match(/[\p{L}\p{N}]+/gu) ?? []
}

const toSet = (list: string[]) => new Set(list.map(p => words(p).join(' ')))
const GREETING_SET = toSet(GREETINGS)
const FILLER_SET = toSet(FILLERS)
const MAX_PHRASE_WORDS = 5

const START_COMMAND = /^\/(?:start|menu)(?:@[a-z0-9_]+)?(?:\s+[a-z0-9_-]+)?$/i
const QUESTION_MARK = /[?？❓❔⁉]/u

export function isGreetingOnly(text: string): boolean {
  const trimmed = text.trim()
  if (START_COMMAND.test(trimmed)) return true

  const list = words(trimmed)
  // Ни букв, ни цифр: пусто, «👋», «))». Отвечать не на что, кнопки уместны. Но «?» это уже вопрос.
  if (list.length === 0) return !QUESTION_MARK.test(trimmed)

  let greeted = false
  let i = 0
  while (i < list.length) {
    let taken = 0
    for (let len = Math.min(MAX_PHRASE_WORDS, list.length - i); len > 0 && !taken; len--) {
      const phrase = list.slice(i, i + len).join(' ')
      if (GREETING_SET.has(phrase)) { greeted = true; taken = len }
      else if (FILLER_SET.has(phrase)) taken = len
    }
    if (!taken) return false
    i += taken
  }
  return greeted
}
