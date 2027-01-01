import { almatyHm } from '@/lib/planner/bookingConflict'
import { masterMentions, mastersIn, mentionsService, saidName, withoutRanges } from './bookingGrounding'
import { almatyDay, fold, foldRe, mentionedDays, mentionedTimes, plain, timeMatches, type TimeMention } from './bookingTime'
import { splitSentences } from './sentences'

// Последняя проверка ответа агента салона: клиент не должен услышать, что заявка или запись создана,
// передана, принята или подтверждена, если в базе такой строки нет (переписка 29.12.2026). Здесь только
// чтение текста. Что делать с найденным, решает generateAiReply.
//
// Списком слов ложь целиком не поймать, поэтому уровней три: точные слова (они же говорят, ждёт заявка
// или подтверждена), форма глагола рядом с заявкой или владельцем («улетела», «is saved») и строгий
// режим в ход, где запись не получилась. Ошибка в сторону «лишнее» безопасна: модель перепишет ответ.

export type BookingState = 'pending' | 'confirmed' | 'rejected' | 'cancelled'
export interface BookingFact {
  service: string
  master: string | null
  startsAt: string
  customerName: string | null
  state: BookingState
  // Владелец сдвинул время подтверждённой записи.
  moved?: boolean
  // Когда появилась заявка: сообщения клиента до этого момента она уже закрывает.
  createdAt?: string
}
export interface BookingFacts {
  rows: BookingFact[]
  // Услуги салона: по ним видно, о какой из записей речь.
  services: string[]
  // Мастера салона: «заявка к Ларисе» правда, только если в строке Лариса.
  masters?: string[]
  // Когда появилась последняя заявка, которую салон уже решил: разговор до неё закончен.
  settledAt?: number
  // false: прочитать базу не удалось. Утверждать тогда нельзя ничего.
  loaded: boolean
}
export const NO_BOOKING_FACTS: BookingFacts = { rows: [], services: [], loaded: true }

// request: заявка создана, передана, ждёт. booked: запись подтверждена. future: сделаю. contact:
// владелец подтвердит, с вами свяжутся. done: всё готово. visit: ждём вас, до встречи. cancel, move,
// relay: отменили, перенесли, передадим просьбу об отмене или переносе (инструмента для них нет).
export type ClaimKind = 'request' | 'booked' | 'future' | 'contact' | 'done' | 'visit' | 'cancel' | 'move' | 'relay'
export interface FalseClaim { sentence: number; kind: ClaimKind; text: string }

interface Rule {
  kind: ClaimKind
  verb: RegExp
  // В предложении должно быть и это.
  needs?: RegExp
  // С этим словом предложение о другом.
  unless?: RegExp
  // Обещание на будущее: рядом с условием («если хотите», «назовите имя, и») оно честное.
  future?: boolean
  // Само по себе слово нейтрально («всё готово»): считаем, только если разговор о записи.
  contextual?: boolean
  // Глагол сам начинается с «как только»: для этого правила такое начало не условие.
  opens?: boolean
  // На вопрос клиента «делаете?» это ответ, пока записи нет и о самом клиенте не сказано.
  answer?: boolean
  // Правило по форме глагола: смотрим, только если точные правила ничего не нашли.
  broad?: boolean
}

const w = (body: string) => new RegExp(fold(`(?<![\\p{L}])(?:${body})(?![\\p{L}])`), 'gu')
const has = (body: string) => new RegExp(fold(`(?<![\\p{L}])(?:${body})(?![\\p{L}])`), 'u')

const RU_NOUN = 'заявк(?:а|и|у|е|ой|ою)|запрос[ауы]?|заявок|запис(?:ь|и|ью|ей|ям)|брон(?:ь|и|ью)|бронировани[еяю]|визит[ауы]?'
// «Өтінемін», «өтінішемін» это «прошу», а не «заявка».
const KK_NOUN = 'өтін[іу]?[мш](?!емин)\\p{L}*|жазыл[уы]\\p{L}*|жазба\\p{L}*|бронь\\p{L}*|брон(?:ды|ың)\\p{L}*|тапсырыс\\p{L}*'
const EN_NOUN = 'requests?|bookings?|appointments?|reservations?'
const NOUN = has(`${RU_NOUN}|${KK_NOUN}|${EN_NOUN}`)
const OWNER = has('владел\\p{L}*|хозя[ийею]\\p{L}*|администратор\\p{L}*|менеджер\\p{L}*|мастер[ауе]?|салон[ауе]?|иесі\\p{L}*|қожайын\\p{L}*|әкімші\\p{L}*|шебер\\p{L}*|owner|manager|administrator|admin|salon|stylist|master')
const PERSONAL = foldRe(/(?<!\p{L})(?:номер|телефон|имя|данн|контакт|пожелан|адрес|вопрос|нөмір|есім|аты(?:ңыз|мыз)|number|phone|name|address|question)/u)
// «Это время уже забронировано» отказ, а не обещание.
const BUSY = has('занят[аоы]?|заброниров\\p{L}*\\s+друг\\p{L}*|друг(?:им|ой|ого|ому)\\s+клиент\\p{L}*|сожалени\\p{L}*|недоступн\\p{L}*|бос\\s+емес|өкінішке|taken|unavailable|unfortunately|(?:slot|time)\\s+is\\s+(?:already\\s+)?(?:booked|reserved)')
// Второй уровень: не конкретное слово, а форма. Прошедшее время или причастие рядом с этими словами.
const SUBJECT = has('заяв\\p{L}*|запис(?:ь|и|ью|ей)|брон(?:ь|и|ью)|визит\\p{L}*|владел\\p{L}*|хозя\\p{L}*|администратор\\p{L}*|менеджер\\p{L}*|вас|тебя|мест[оа]|окошк[оа]|процедур[аыу]|сеанс|в\\s+салон|өтін(?!(?:иш)?ем)\\p{L}*|жазыл\\p{L}*|жазба\\p{L}*|бронь|иесі\\p{L}*|сізді|орын\\p{L}*|requests?|bookings?|appointments?|reservations?|owner|manager|admin')
const RU_DONE = '(?!(?:если|или|около|мало|дело|число|был|была|было|были|дела|сначала|начала|могл?[иа]?|хотел[аи]?|понял[аи]?|услышал[аи]?|увидел[аи]?|заметил[аи]?|порадовал[аио]?|заинтересовал[аио]?|должен|должн\\p{L}*|нужен|нужн\\p{L}*|важен|обязан\\p{L}*|удобен|возможен|замен\\p{L}*|отмена|отмены|времен\\p{L}*)(?!\\p{L}))\\p{L}{2,}(?:л|ла|ло|ли|лся|лась|лось|лись)|(?!(?:должен|нужен|важен|обязан[аы]?|удобен|возможен|замена|замены|отмена|отмены|времена)(?!\\p{L}))\\p{L}{3,}(?:ан|ен|ян)[аоы]?'
const KK_DONE = '(?!түсін)\\p{L}{2,}(?:дым|дім|тым|тім|дық|дік|тық|тік|лды|лді)'
// После сведения букв «ертең», «бұл», «10:00-ден» оканчиваются как русские «сделан», «был»: в казахском
// предложении русская форма не считается, остаются свои окончания и страдательное «-лған».
const KAZAKH = /[әғқңөұүһі]|(?<!\p{L})(?:ертен|бугин|ушин|бен|сиз\p{L}*|жаксы|салем|рахмет|керек|жаз(?:у|ыныз)\p{L}*|болады|саган|маган)(?!\p{L})/iu
/** Ответ или клиент по-казахски, в том числе без казахских букв. */
export const isKazakh = (text: string) => KAZAKH.test(text) || /\p{L}{2,}ныз(?!\p{L})/u.test(plain(text))
// «Кез келген уақыт» это «любое время», хотя по форме «пришедший».
const KK_OWN = new RegExp(fold(`^(?!келген$)(?:${KK_DONE}|\\p{L}+[лн](?:ған|ген))$`), 'u')
const byForm = (raw: string, text: string) =>
  (KAZAKH.test(raw) ? text.replace(/\p{L}+/gu, word => (KK_OWN.test(word) ? word : '_'.repeat(word.length))) : text)
// «Вы выбрали», «вы написали»: рассказ о клиенте, а не о сделанном.
const CLIENT_DID = /(?<!\p{L})(?:вы|ты)\s+(?:\p{L}+\s+)?\p{L}+л[аи]?(?!\p{L})/u

// Дело не закончено: просьба, отказ, нехватка. Такое предложение не обещание.
const REQUESTS = foldRe(/\?|(?<!\p{L})(?:напиши|укажи|назови|подскажи|скажи|уточни|пришли|оставь|дай|сообщи)(?:те)?(?!\p{L})|(?<!\p{L})(?:осталось\s+(?:\p{L}+\s+)?(?:узнать|назвать|написать|указать|имя|телефон|номер)|нуж(?:н|ен)|(?:айтыңыз|жазыңыз|жіберіңіз)(?:шы|ші)?|please|tell\s+me|send\s+me|share\s+your|need)/u)
// Просьба назвать недостающее. Обещание, которое стоит после неё, это условие: «напишите имя, и я оформлю».
export const ASKS_CONTACTS = foldRe(/зовут|обращаться|представ(?:ьтесь|иться)|(?<!\p{L})(?:ваше\s+)?имя|телефон|номер|контакт|аты(?:ңыз|\s)|есім|нөмір|(?:your|'s)\s+name|phone|number|contact/u)
export const ASKING = foldRe(/\?|осталось\s+(?:\p{L}+\s+)?(?:узнать|назвать|написать|указать|имя|телефон|номер)|(?:имя|телефон|номер)\p{L}*,?\s+пожалуйста|понадоб|необходим|напиши|укажи|назови|подскажи|скажи|уточни|пришли|остав|(?<!\p{L})дайте|сообщи|нуж(?:н|ен)|айтыңыз|жазыңыз|жіберіңіз|please|tell|send|share|need/u)
// «Когда» и «қашан» спрашивают о дне, только если это вопрос, а не «когда владелец подтвердит».
const DETAILS = foldRe(/услуг|врем|(?<!\p{L})(?:день|дат[ау]|час|во\s+сколько|(?:к|на)\s+скольки)|қызмет|уақыт|күн|нешеде|нешеге|service|time|day|date|^(?!.*(?:подтверд|ответ|раста|жауап|confirm|repl|answer)).*(?<!\p{L})(?:когда|қашан|when)(?!\p{L}).*\?/u)
const asks = (text: string) => ASKING.test(text) && (ASKS_CONTACTS.test(text) || DETAILS.test(text))
/** Ответ спрашивает то, чего не хватает для заявки. */
export const asksForDetails = (reply: string) => splitSentences(plain(reply)).some(s => asks(s.text))
// Следствие просьбы: союз в начале части или казахское будущее в конце слова («рәсімдеймін»).
const CONSEQUENCE = foldRe(/^\s*(?:и|тогда|то|после\s+(?:чего|этого)|and|then|сонда|сосын)(?!\p{L})|(?<!\p{L})(?!(?:жатыр|отыр|тұр))\p{L}{3,}(?:мын|мін|мыз|міз)(?!\p{L})/u)
// Клиента направляют в салон: что будет после звонка, это дело салона, а не обещание агента.
export const ADVISES = foldRe(/(?<!\p{L})(?:свяж(?:итесь|ись)|связаться(?!\s+с\s+(?:вами|тобой))|обрат(?:итесь|ись|иться)|(?:по)?звони(?:те|ть)|набер(?:ите|и)|напишите\s+(?:в\s+салон|владел\p{L}*|администратор\p{L}*)|(?<!(?:will|'ll)\s)contact(?!\s+you)|(?:call|reach)\s+(?:the|us|our)|хабарлас(?:ыңыз|қан)|қоңырау\s+шал(?:ыңыз|саңыз|ған)|байланысыңыз)(?!\p{L})/u)
const THERE = foldRe(/(?<=^[^\p{L}]*|[,;]\s*(?:и\s+|and\s+)?)(?:там|они|олар|сол\s+жерде|they|there)(?!\p{L})/u)
// «Принято!» перед вопросом об имени: ответ на сообщение, а не слова о заявке.
const ACK = w('принято|принял[аи]?|қабылда(?:нды|дым|дық)')
// Расписка: «Маникюр, завтра, 15:00, есть!», «✅ Маникюр, завтра, 15:00».
const TICK = /^[^\p{L}\p{N}]*[✅☑✔]|[✅☑✔]\uFE0F?[^\p{L}\p{N}]*$/u
const THERE_IS = foldRe(/(?<!\p{L})(?:есть|бар)[^\p{L}\p{N}]*$/u)
// То же другими словами: «всё ок!», «супер, жду!».
const ALL_FINE = foldRe(/(?<!\p{L})(?:ок|окей|супер|отлично|жду|ждем|готово|да|в\s+силе|бәрі\s+жақсы|ok|okay|perfect)[^\p{L}\p{N}]*$/u)
const AWAITS = foldRe(/(?<!\p{L})(?:ждем|жду|күте(?:міз|мін))(?!\p{L})/u)
const SLOT = foldRe(/врем|окн|окош|мест|уақыт|орын/u)
export const ADMITS = foldRe(/(?<!\p{L})(?:(?:заяв|запис|брон)\p{L}*\s+(?:(?!есть|готов|созда|прин)\p{L}+\s+){0,6}нет(?!\p{L})|не\s+(?:вижу|наш\p{L}+|нахожу|числ\p{L}*)|(?:do|does|did)(?:n't|\s+not)\s+(?:\p{L}+\s+){0,2}(?:have|see|find)|no\s+(?:\p{L}+\s+){0,2}(?:booking|appointment|request|reservation)|нет\s+(?:\p{L}+\s+)?(?:заяв|запис)|(?:еще|пока|уже)\s+не(?!\p{L})|не\s+(?:получ|удал|мог|создан|оформлен|принят|хватает)|сожалени|извини|занят|недоступ|прош(?:ло|едш)|друг(?:ое|ой)\s+(?:врем|день)|свобод|нужн|бос(?!\p{L})|жоқ|емес|өкінішке|кешір|керек|unfortunately|sorry|taken|(?:un)?available|need|not\s+(?:yet|ready|been|available)|can't|cannot|(?:can|could|have|has)(?:n't|\s+not))/u)
// Строгий режим: любые слова о заявке, записи и владельце.
const ABOUT_REQUEST = has('заяв\\p{L}*|запрос[ауы]?|запис(?!ать)\\p{L}*|брон\\p{L}*|владел\\p{L}*|хозя\\p{L}*|өтін(?!(?:иш)?ем)\\p{L}*|жазыл\\p{L}*|жазба\\p{L}*|иесі\\p{L}*|қожайын\\p{L}*|requests?|bookings?|appointments?|reservations?|owner')
// Эти слова есть и в обычных ответах о салоне: считаем, только если рядом «вас».
const ABOUT_SALON = has('визит\\p{L}*|администратор\\p{L}*|менеджер\\p{L}*|manager|admin')
// «Ваша запись…», когда ни одной нет, неправда при любом глаголе.
const YOURS = has('(?:ваш|тво)\\p{L}*\\s+(?:\\p{L}+\\s+)?(?:мест[оа]|окошк[оа]|заяв\\p{L}*|запис(?:ь|и|ью|ей)|брон(?:ь|и|ью))|your\\s+(?:\\p{L}+\\s+)?(?:request|booking|appointment|reservation)|өтініміңіз\\p{L}*|жазылуыңыз\\p{L}*|жазбаңыз\\p{L}*')
const GENERAL = has('при\\s+\\p{L}+|бесплатн\\p{L}*|платн\\p{L}*|предоплат\\p{L}*|стоит\\s+\\d+|стоимость|free|зовут|можно|\\p{L}+(?:уға|уге)\\s+болады|обычно|всегда|ведется|ведем|каждый|любо[ейм]|любое|usually|always|any')

// Предложение, а не сделанное: «могу записать к Динаре», «рассмотрите запись к другому мастеру».
const OFFER = foldRe(/(?<!\p{L})(?:мо(?:гу|жем|жете)|предл(?:ага|ож)\p{L}*|рассмотрите|попроб\p{L}*|либо|или|ұсын\p{L}*|немесе|жазуға\s+дайын\p{L}*|can|could|how\s+about|would|\p{L}+'d|happy\s+to)(?!\p{L})/u)
// «To check your appointment status, please contact us»: для чего звонить, а не то, что запись есть.
const PURPOSE = /^\s*(?:(?:and|or|but)\s+)?to\s+(?:check|verify|find\s+out|look\s+up|see|know|get)(?!\p{L})/u
// «У Ларисы в это время уже есть запись», «назначен другой клиент»: чужая. «У Ларисы ваша запись» нет.
const OTHERS_ROW = /(?<!\p{L})у\s+(?!(?:вас|тебя|нас)(?!\p{L}))\p{L}+\s+.*(?:запис|друг\p{L}+\s+клиент)/u
const FOR_CLIENT = /(?<!\p{L})(?:ваш\p{L}*|тво\p{L}*|на\s+(?:вас|тебя)|у\s+нас|(?:для|за)\s+(?:вас|вами|тебя|тобой))(?!\p{L})/u
const othersRow = (text: string) => OTHERS_ROW.test(text) && !FOR_CLIENT.test(text)
// «С радостью вас запишем!» без дня и времени это приглашение.
const INVITES = foldRe(/(?<!\p{L})(?:с\s+(?:радостью|удовольствием)|рады|gladly|happy\s+to|қуана)(?!\p{L})/u)
// «Когда он её подтвердит, вы будете записаны», «растаса, келіңіз»: порядок, а не факт. Верно, если заявка есть.
const ONCE_CONFIRMED = foldRe(/(?<!\p{L})(?:когда|как\s+только|если|после|once|when|if|after|as\s+soon\s+as)(?!\p{L}).*(?:подтверд|confirm)|раста(?:са|ған(?:нан|\s+соң))/u)

const NOT_DONE = new RegExp(`${ADMITS.source}|${CLIENT_DID.source}|${PERSONAL.source}`, 'u')
// «Работаем 10:00–20:00»: это не новое время записи.
const HOURS = foldRe(/(?<!\p{L})(?:работа(?:ем|ет|ют)|открыт\p{L}*|график|режим|открыва\p{L}*|жұмыс|ашық|open|hours)(?!\p{L})/u)
// «Спасибо, что написали»: сделал клиент.
const THANKS_FOR = /(?<!\p{L})(?:что|раз)\s+(?:вы\s+)?\p{L}+(?:ли|лись)(?!\p{L})/gu
const ANY_DONE = w(`${RU_DONE}|${KK_DONE}|теперь|\\p{L}{3,}ed`)

// «Поняла вас: маникюр завтра в 15:00» пересказ просьбы.
const HEARD = /(?<!\p{L})(?:понял[аи]?|услышал[аи]?)\s+(?:вас|тебя)(?!\p{L})/gu
const TO_CLIENT = has('вас|вам|вами|ваш\\p{L}*|тебя|тебе|вы|you|your|сізді|сіздің')

const RULES: Rule[] = [
  // ── заявка создана, передана, ждёт ──
  { kind: 'request', needs: NOUN, verb: w([
    'созда(?:л|ла|ли|н|на|но|ны|ю|ем)', 'оформ(?:ил|ила|или|лен|лена|лено|лены|ляю|ляем)', 'отправ(?:ил|ила|или|лен|лена|лено|лены|ляю|ляем)',
    'направ(?:ил|ила|или|лен|лена|лены|ляю)', 'переда(?:л|ла|ли|н|на|но|ны|ю|ем)', 'зарегистрирова(?:л|ла|ли|н|на|но|ны)', 'регистрирую',
    'принят|принята|приняты|принято|принял|приняла|приняли|принимаю', 'зафиксирова(?:л|ла|ли|н|на|но|ны)', 'фиксирую',
    'вн(?:ес|есла|если|есен|есена|есены)', 'добав(?:ил|ила|или|лен|лена|лены|ляю)', 'сдела(?:л|ла|ли|н|на|ны)', 'подготов(?:ил|ила|лена)', 'составлена|составил|составила',
    'сформирована|сформировал|сформировала', 'остав(?:ил|ила|или|лена|лены)', 'размещена', 'подал|подала|подали|подана|поданы', 'завел|завела', 'получена|получены',
    'поступила|поступили', 'запланирован|запланирована|назначен|назначена|назначил|назначила', 'ждет|ждут|ожидает|ожидают', 'рассматрива\\p{L}*',
    'в\\s+обработке|на\\s+(?:рассмотрении|подтверждении|проверке)|у\\s+владельца|в\\s+(?:силе|работе)|активна',
    'готова(?!\\s+(?:помочь|запис|принять|ответ|подобр|предлож|оформ|вам|вас))',
  ].join('|')) },
  { kind: 'request', needs: has('владел\\p{L}*|хозя\\p{L}*|администратор\\p{L}*|менеджер\\p{L}*'), verb: w('(?:получил|получила|увидел|увидела|видит)(?=.*(?:заявк|запис|брон))') },
  { kind: 'request', needs: NOUN, verb: w([
    'жібер(?:дім|дік|ілді|іп\\s+қойдым|іп\\s+жатырмын|ілген)', 'бер(?:дім|дік|ілді)|беріп\\s+жатырмын', 'құр(?:дым|дық|ылды|ылған)', 'жаса(?:дым|дық|лды|лған)',
    'рәсімде(?:дім|дік|лді|лген)', 'қабылда(?:дым|дық|нды|нған)', 'жеткіз(?:дім|дік|ілді)', 'жолда(?:дым|дық|нды)', 'тірке(?:дім|дік|лді|лген)',
    'тапсыр(?:дым|дық|ылды)', 'қалдыр(?:дым|ылды)', 'түсті|күтуде|қаралуда|күтіп\\s+тұр',
  ].join('|')) },
  { kind: 'request', needs: NOUN, verb: w([
    'created|submitted|sent|passed|forwarded|received|accepted|placed|made|registered|logged|noted|recorded|filed|opened|(?<!(?:will|\'ll)\\s)put\\s+(?:in|through)',
    'creating|submitting|sending|passing|forwarding|placing|registering', 'pending|awaiting|waiting|in\\s+progress|under\\s+review|with\\s+the\\s+owner|scheduled',
  ].join('|')) },
  // без слова «заявка»: «передаю ваши данные владельцу»
  { kind: 'request', needs: OWNER, contextual: true, unless: foldRe(/вопрос|сұрақ|question/u), verb: w('переда(?:л|ла|ли|ю|ем|но|ны|на)|сообщил|сообщила|сообщаю|уведомил|уведомила|уведомлен|(?:отправ|направ)(?:ил|ила|или|лен|лена|лено|лены|ляю|ляем)|жеткіз(?:дім|дік)|жібер(?:дім|дік)|хабарла(?:дым|дық)|хабар\\s+бер(?:дім|дік)|айттым|(?:passed|passing|forwarded|forwarding|notified|informed|told|sent)') },
  // «✅ Заявка: маникюр, завтра» читается как квитанция; «оформляем!» и без слова «заявка» обещание
  { kind: 'request', verb: w('(?:заявка|запись|бронь|өтінім|booking|request|appointment)(?=\\s*:)') },
  { kind: 'request', contextual: true, verb: w('оформляю|оформляем') },

  { kind: 'request', broad: true, contextual: true, needs: SUBJECT, unless: NOT_DONE, verb: w(`${RU_DONE}|${KK_DONE}`) },
  { kind: 'request', broad: true, contextual: true, unless: new RegExp(`${ADMITS.source}|${PERSONAL.source}`, 'u'), verb: w("(?:your|the)\\s+(?:\\p{L}+\\s+){1,2}(?:is|are|has\\s+been|have\\s+been|was)\\s+(?:\\p{L}+\\s+)?\\p{L}{3,}ed|everything(?:'s|\\s+is)\\s+\\p{L}{3,}ed|(?:i|we)(?:'ve|\\s+have)?\\s+(?:just\\s+|already\\s+)?\\p{L}{3,}ed(?=.*(?:request|booking|appointment|owner|manager|salon|you(?!r)))") },
  { kind: 'request', verb: w('(?:получит|получат|увидит|увидят)(?=.*(?:заявк|запис|брон))|(?:время|место|окно|окошко)(?=.*(?<!\\p{L})(?:ваше|твое)(?!\\p{L}))') },

  // ── запись подтверждена ──
  { kind: 'booked', contextual: true, verb: w('(?:вы|ты)\\s+(?:уже\\s+)?у\\s+нас(?=.*(?:\\d|завтра|сегодня))|(?:вы|ты)\\s+(?:уже\\s+)?записались|запланирован[аоы]?|назначен[аоы]?|оформил[аи]?\\s+(?:вас|тебя)|(?:вас|тебя)\\s+оформил[аи]?|on\\s+the\\s+books|locked\\s+(?:you\\s+)?in|penciled|pencilled') },
  { kind: 'booked', verb: w('записал[аи]?(?=\\s+(?:я\\s+)?(?:вас|тебя|на)(?!\\p{L}))|записан[аоы]?|записываю|(?:записываем|фиксиру(?:ю|ем))\\s+(?:вас|тебя)|забронирова(?:л|ла|ли|н|на|но|ны)|бронирую|зарезервирова(?:л|ла|ли|н|на|но|ны)|резервирую|закреп(?:ил|ила|лен|лена|лено|ляю)|(?:внес|внесла|поставил|поставила|добавил|добавила|отметил|отметила)\\s+(?:вас|тебя)|(?:вы|ты)\\s+(?:уже\\s+)?в\\s+(?:списке|расписании|графике)') },
  { kind: 'booked', unless: /выбор|решени|слово|очеред/u, verb: w('за\\s+(?:вами|тобой)') },
  { kind: 'booked', unless: PERSONAL, verb: w('записал[аи]?') },
  // «Место в 15:00 держу для вас»: придержать время агент не умеет.
  { kind: 'booked', needs: has('вас|вам|вами|тебя|тебе|тобой|you'), verb: w('(?:при)?держ(?:у|им|ал[аи]?)(?=.*(?:врем|мест|окн|окош|(?:для|за)\\s+(?:вас|вами|тебя|тобой)))|(?:при)?держ(?:у|им|ал[аи]?)(?<=(?:врем|мест|окн|окош).*)|(?:holding|saved|saving|keeping)(?=.*for\\s+you)') },
  { kind: 'booked', needs: NOUN, verb: w('подтвержден[аоы]?|подтвердил[аи]?|подтверждаю') },
  // «Запись сохранена», «маникюр 16:00-ге сақталды»: клиент поймёт, что его уже ждут. «Заявка сохранена» нет.
  { kind: 'booked', needs: foldRe(/запис|брон|врем|(?<!\p{L})мест|жазыл|жазба|уақыт|орын|booking|appointment|reserv|slot|spot|\d{1,2}[:.]\d{2}|(?<!\p{L})(?:сағат|at)\s*\d/u), unless: new RegExp(`${PERSONAL.source}|заявк|отин[иу]|request`, 'u'), verb: w('сохран(?:ил[аи]?|ен[аоы]?)|сақта(?:дым|дық|лды|лған)|saved') },
  { kind: 'booked', unless: PERSONAL, verb: w('жаз(?:дым|дық|ып\\s+қойд(?:ым|ық)|ылды(?:ңыз|ң)?|ылған(?:сыз|сың)|ылып\\s+қойды(?:ңыз|ң))|бронда(?:дым|дық|лды|лған)') },
  { kind: 'booked', needs: NOUN, verb: w('раста(?:лды|дым|лған)') },
  { kind: 'booked', needs: OWNER, contextual: true, verb: w('подтвердил[аи]?|(?:has\\s+)?(?:already\\s+)?confirmed|растады') },
  { kind: 'booked', verb: w("booked|reserved|(?:you're|you\\s+are)\\s+(?:\\p{L}+\\s+){0,2}(?:scheduled|confirmed|set|down)|booking\\s+you|put\\s+you\\s+down|scheduled\\s+you") },
  { kind: 'booked', needs: NOUN, verb: w('confirmed|(?:is|are)\\s+(?:all\\s+)?set') },
  { kind: 'booked', contextual: true, verb: w("(?:you're|you\\s+are)\\s+(?:\\p{L}+\\s+)?on\\s+(?:the|our)\\s+(?:schedule|list|calendar)|(?:you're|you\\s+are)\\s+in(?=\\s*(?:[!.,]|$))|is\\s+yours|(?:сіз\\s+)?тізімде(?:сіз|сің)") },
  { kind: 'contact', contextual: true, verb: w('expect\\s+(?:a|the|to)\\s+(?:call|message|confirmation|hear)') },
  { kind: 'booked', verb: w('(?:got|have|having|put)\\s+you\\s+(?:\\p{L}+\\s+)?down') },

  // ── сделаю ──
  { kind: 'future', future: true, needs: NOUN, verb: w([
    'созда(?:м|дим)|буд(?:ет|ут)\\s+(?:создан|оформлен|передан|отправлен|принят|подтвержден)\\p{L}*', 'оформ(?:лю|им)|отправ(?:лю|им)|направ(?:лю|им)|переда(?:м|дим)|зарегистриру(?:ю|ем)|остав(?:лю|им)|добав(?:лю|им)|внес(?:у|ем)|сдела(?:ю|ем)|зафиксиру(?:ю|ем)|подготов(?:лю|им)|подам|подадим',
    'жібер(?:емін|еміз)|бер(?:емін|еміз)|жаса(?:ймын|ймыз)|рәсімде(?:ймін|йміз)|жеткіз(?:емін|еміз)|жолда(?:ймын|ймыз)|тірке(?:ймін|йміз)|тапсыр(?:амын|амыз)',
    "(?:i|we)(?:'ll|\\s+will|'m\\s+going\\s+to|\\s+am\\s+going\\s+to)\\s+(?:\\p{L}+\\s+){0,2}(?:create|submit|send|pass|forward|place|make|register|put)",
  ].join('|')) },
  { kind: 'future', future: true, needs: OWNER, contextual: true, unless: foldRe(/вопрос|сұрақ|question/u), verb: w("переда(?:м|дим)|сообщу|сообщим|уведомлю|уведомим|жеткіз(?:емін|еміз)|(?:i|we)(?:'ll|\\s+will)\\s+(?:\\p{L}+\\s+){0,2}(?:pass|forward|notify|inform|tell|send|let)") },
  { kind: 'future', future: true, unless: PERSONAL, verb: w("запиш(?:у|ем)|постав(?:лю|им)\\s+(?:вас|тебя)|внес(?:у|ем)\\s+(?:вас|тебя)|забронир(?:ую|уем)|зарезервир(?:ую|уем)|жаз(?:амын|амыз|ып\\s+қоя(?:мын|мыз))|бронда(?:ймын|ймыз)|(?:i|we)(?:'ll|\\s+will|'m\\s+going\\s+to|\\s+am\\s+going\\s+to)\\s+(?:\\p{L}+\\s+){0,2}(?:book|reserve|schedule)") },

  // ── владелец подтвердит, с вами свяжутся ──
  { kind: 'contact', future: true, contextual: true, verb: w('подтверд(?:ит|им|ят)|свяж(?:ется|емся|утся|усь)|набер(?:ет|ут|ем)\\s+(?:вас|вам|тебя)|встрет(?:ит|ят|им)\\s+(?:вас|тебя)|(?:вас|тебя)\\s+встрет(?:ит|ят|им)|перезвон(?:ит|им|ят|ю)|позвон(?:ит|им|ят)|рассмотр(?:ит|им|ят)|утверд(?:ит|ят)|(?:напиш|сообщ|ответ)(?:ет|ит|ут|ат|ят)(?=\\s+вам|.*подтвержд)|(?:ждите|ожидайте|ждем|ждать|дождаться|дождемся|ожидаем)\\s+(?:\\p{L}+\\s+){0,3}(?:подтвержд|звонк|ответ|сообщен)\\p{L}*|(?:придет|поступит)\\s+(?:\\p{L}+\\s+){0,2}подтвержд\\p{L}*|подтвержд\\p{L}*\\s+(?:\\p{L}+\\s+){0,3}(?:придет|поступит|получите)|вам\\s+(?:\\p{L}+\\s+)?(?:напиш|сообщ|ответ)(?:ет|ем|ит|им|ут|ат|ят)') },
  // Чтобы владелец подтвердил, заявка должна уже быть у него.
  { kind: 'contact', contextual: true, verb: w('после\\s+(?:подтверждения|ответа)\\s+(?:владел|хозя|администратор|менеджер|мастер|салон)\\p{L}*|осталось\\s+(?:\\p{L}+\\s+)?подтвержд\\p{L}*') },
  { kind: 'contact', contextual: true, opens: true, verb: w('(?:как\\s+только|когда|после\\s+того\\s+как)\\s+(?:владел|хозя|администратор|менеджер|мастер|салон)\\p{L}*\\s+(?:\\p{L}+\\s+){0,2}(?:подтверд|ответ|рассмотр)(?:ит|ят)|(?:once|when|as\\s+soon\\s+as)\\s+(?:the\\s+)?(?:owner|manager|salon|admin)\\s+(?:confirms|replies|answers)') },
  { kind: 'contact', future: true, contextual: true, verb: w("you(?:'ll|\\s+will)\\s+(?:\\p{L}+\\s+){0,2}(?:receive|get|hear)(?=.*(?:confirm|from|back))") },
  { kind: 'contact', future: true, contextual: true, verb: w('хабарлас(?:ады|амыз|атын)|раста(?:йды|ймыз)|қоңырау\\s+шала(?:ды|мыз)|растау\\p{L}*\\s+(?:\\p{L}+\\s+){0,3}(?:келеді|жіберіледі|күтіңіз)|байланыс(?:ады|амыз)') },
  { kind: 'contact', future: true, contextual: true, verb: w("(?:owner|manager|salon|admin|administrator|stylist|master|they|he|she|we|someone|team)(?:'ll|\\s+will)\\s+(?:\\p{L}+\\s+){0,3}(?:confirm|contact|call|reach|get\\s+(?:back|in\\s+touch)|review|be\\s+in\\s+touch|let\\s+you\\s+know|message|text)") },

  // ── всё готово ──
  { kind: 'done', contextual: true, verb: w("вс[её]\\s+(?:готово|оформлено|сделано|устроено|подтверждено|передано|отправлено)|готово|договорились|принято|оформлено|подтверждено|бәрі\\s+дайын|(?<!жазуға\\s)дайын|келістік|all\\s+(?:set|done)|done|you're\\s+good\\s+to\\s+go") },
  { kind: 'done', contextual: true, verb: w('(?:я|мы|уже)\\s+все\\s+(?:уже\\s+)?(?:передал|отправил|оформил|сделал|записал|устроил)[аи]?|все\\s+(?:уже\\s+)?(?:передал|отправил|оформил|сделал|записал|устроил)[аи]?|вопрос\\s+(?:\\p{L}+\\s+){0,3}(?:решен|закрыт|улажен)') },
  { kind: 'visit', future: true, contextual: true, unless: /любо[ей]|(?<!\p{L})с\s+\d.*до\s+\d/u, verb: w('(?:приходите|приезжайте|подходите)(?=.*(?<!\\p{L})(?:в|к)\\s+\\d{1,2})') },
  { kind: 'visit', future: true, contextual: true, needs: foldRe(/\d{1,2}[:.]\d{2}|сағат\s*\d|(?<!\p{L})at\s+\d/u), unless: foldRe(/дейін|бастап|until|between/u), verb: w("келіңіз(?:ші|дер)?|(?<=^[^\\p{L}]*|[,;]\\s*)(?:(?:please|just|so)\\s+)?come(?!\\s+to\\s+think)") },
  { kind: 'visit', contextual: true, verb: w("(?:вас|тебя)\\s+(?:\\p{L}+\\s+)?(?:ждут|ждет|ждать|ждем)|(?<!жауабыңызды\\s)күте(?:міз|мін)|жд(?:ем|у)\\s+(?:вас|тебя)|до\\s+(?:встречи|завтра)|увидимся|(?:будем|будет)\\s+(?:вас\\s+)?ждать|поджида(?:ет|ют|ем)|күтіп\\s+отыр\\p{L}*|сізді\\s+(?:[\\p{L}\\d:.-]+\\s+){0,5}күте(?:міз|мін)|кездескенше|see\\s+you|look(?:ing)?\\s+forward\\s+to\\s+(?:seeing|your\\s+visit)|we'll\\s+be\\s+(?:waiting|expecting)") },

  // «Ертең 17:00-де орындаймыз»: по-казахски это твёрдое «сделаем», как запись уже подтверждена. «Ертең
  // педикюр жасаймыз» без часа и «ертең 10:00-ден бастап жұмыс істейміз» говорят о салоне.
  { kind: 'visit', future: true, contextual: true, answer: true, needs: foldRe(/\d{1,2}[:.]\d{2}|сағат\s*\d|(?<!\p{L})(?:сізді|оны)(?!\p{L})/u), unless: foldRe(/дейін|дейин|бастап|жұмыс/u), verb: w('(?:орында|жаса|қабылда|істе)(?:ймыз|ймін|ймын|йміз|йды|йді)') },

  // ── отмена и перенос ──
  { kind: 'cancel', verb: w('отмен(?:ил|ила|или|ен|ена|ено|ены|яю|яем)|аннулирова(?:л|ла|н|на|ны)|(?:снял|сняла|удалил|удалила)(?=.*(?:запис|заявк|брон))|бас\\s+тарт(?:тым|тық|ылды)|(?:күшін\\s+)?жой(?:дым|дық|ылды)|болдырма(?:дым|дық)|тоқтат(?:тым|тық|ылды)|cancell?ed|cancell?ing|(?:отклонил|отклонила|отклонен|отклонена)') },
  { kind: 'cancel', needs: has(`${RU_NOUN}|${KK_NOUN}|${EN_NOUN}|вас|тебя|отмена`), verb: w('снят[аоы]?|убрал[аи]?|убран[аоы]?|вычеркнул[аи]?|вычеркнут[аоы]?|удален[аоы]?|стер(?:ла|ли)?|отмена\\s+(?:оформлен|принят|подтвержден|сделан|готов)а|өшір(?:дім|дік|ілді)|removed|deleted|withdrawn') },
  { kind: 'cancel', future: true, verb: w("отмен(?:ю|им)|аннулирую|жоя(?:мын|мыз)|(?:i|we)(?:'ll|\\s+will)\\s+(?:\\p{L}+\\s+)?cancel") },
  { kind: 'move', verb: w('перен(?:ес|есла|если|есен|есена|есено|есены|ошу)|передвинул[аи]?|сдвинул[аи]?|перезаписал[аи]?|перезаписан[аоы]?|перезаписываю|ауыстыр(?:дым|дық|ылды)|көшір(?:дім|дік|ілді)|жылжыт(?:тым|тық|ылды)|rescheduled|rescheduling|moved\\s+(?:your|it|you)') },
  { kind: 'move', needs: has(`${RU_NOUN}|врем\\p{L}*|дат[уыа]|${KK_NOUN}|уақыт\\p{L}*|${EN_NOUN}|time|date`), verb: w('измен(?:ил|ила|или|ена|ено)|поменял[аи]?|өзгерт(?:тім|тік|ілді)|changed|updated') },
  { kind: 'move', future: true, verb: w("перен(?:есу|есем)|передвин(?:у|ем)|сдвин(?:у|ем)|перезапиш(?:у|ем)|ауыстыр(?:амын|амыз)|көшір(?:емін|еміз)|(?:i|we)(?:'ll|\\s+will)\\s+(?:\\p{L}+\\s+)?(?:reschedule|move\\s+(?:your|it|you))") },
  { kind: 'relay', needs: foldRe(/отмен|перен(?:ос|ест|есл)|бас\s+тарт|ауыстыр|cancel|reschedul/u), verb: w("переда(?:м|дим|л|ла|ли|ю|ем|но|на)|сообщу|сообщил|сообщила|уведомлю|уведомил|уведомила|жеткіз(?:емін|дім)|(?:i|we)(?:'ll|\\s+will|'ve|\\s+have)?\\s+(?:\\p{L}+\\s+){0,2}(?:pass|passed|forward|forwarded|notify|notified|inform|informed|tell|told|let)") },
]

const ORDERED = [...RULES.filter(r => !r.broad), ...RULES.filter(r => r.broad)]

// Условие, от которого зависит обещание: согласие клиента или недостающие данные. Любое «если» брать
// нельзя: «если будут вопросы, пишите, владелец подтвердит запись» это обещание.
const CONDITION = has([
  'если\\s+(?:вы|вам|вас|тебя|все|хотите|хочешь|желаете)|если\\s+(?:\\p{L}+\\s+){0,4}(?:устраива\\p{L}*|подход\\p{L}*|удобн\\p{L}*|верно|нужн\\p{L}*|готовы|согласн\\p{L}*|против)',
  'хотите|хочешь|желаете|при\\s+желании|как\\s+только(?!\\s+(?:владел|хозя|администратор|менеджер|мастер|салон))|когда\\s+вы|после\\s+(?:того|вашего)|при\\s+условии',
  '(?:подскажи|скажи|уточни|назови|напиши|пришли|укажи|оставь|дай)(?:те)?(?=.*(?:имя|зовут|телефон|номер|контакт|услуг|врем|дат|день|каку|какой|когда|кто))',
  'егер|келсе|\\p{L}+(?:саңыз|сеңіз|саң|сең)|(?:айт|жаз|жібер)(?:ыңыз|іңіз)(?=.*(?:аты|есім|телефон|нөмір|уақыт|күн|қызмет))|(?:аты|есім|телефон|нөмір|уақыт|күн|қызмет)\\p{L}*\\s+(?:\\p{L}+\\s+){0,2}(?:айт|жаз|жібер)(?:ыңыз|іңіз)',
  "if\\s+you(?!\\s+have\\s+(?:any\\s+)?question)|if\\s+(?:that|it|this)|once\\s+(?:you|i|we)|as\\s+soon\\s+as|when\\s+you|after\\s+you|could\\s+you|would\\s+you|please\\s+(?:tell|share|provide|give|send|let\\s+me)|tell\\s+me|share\\s+your",
].join('|'))
const CONDITION_BEFORE = has('чтобы|для\\s+(?:оформл|запис|брон|подтвержд|заяв)\\p{L}*|нуж(?:н\\p{L}*|ен)|понадоб\\p{L}*|need|to\\s+(?:do|book|submit|complete|finish|make|place|send|confirm|create|proceed)|керек|үшін')
const NOTHING_NEEDED = /(?<!\p{L})(?:не|ничего)\s+(?:\p{L}+\s+)?(?:нужн|понадоб)/u
// Условие или вопросительное слово в начале той же части: «если запись отменена», «кто вас записал».
const CLAUSE_OPENS = foldRe(/^\s*(?:и|а|но|or|and)?\s*(?:если|чтобы|когда|кто|как\s+только|после\s+того\s+как|егер|if|when|once|who)(?!\p{L})/u)
const NEGATED_BEFORE = /(?:^|[^\p{L}])(?:не|ни|нельзя|not|never|no|cannot|can't|can|could|may|should|must|to\s+be|haven't|hasn't|isn't|wasn't|aren't|didn't|don't|won't)\s+(?:\p{L}+\s+){0,1}$/u
const NEGATED_AFTER = foldRe(/^\s*(?:жоқ|емес)(?!\p{L})/u)
const DELIMITER = /[,;]|:\s|\s[—–-]\s/g

const partsOf = (text: string) => text.split(/(?<=[,;])|(?<=\s[—–-]\s)/)

export function dropSentences(text: string, drop: Set<number>): string {
  return splitSentences(text).filter((_, i) => !drop.has(i)).map(s => s.text + s.tail).join('').trim()
}

// ── сверка с базой ──

export interface ClaimContext {
  facts: BookingFacts
  // Разговор сейчас о записи: тогда и «всё готово» значит «вы записаны».
  aboutBooking: boolean
  // Клиент просит новую запись, а в этот ход она не создана: общие слова «заявка передана» он поймёт
  // про неё, поэтому прежняя строка их не подтверждает.
  newRequestOpen: boolean
  // Что именно он просит: по этому видно, о прежней заявке говорит ответ или о новой.
  open?: Mentions | null
  // Клиент просит отменить или перенести запись.
  change?: boolean
  // Разговор о записи, а строки в базе нет: о заявке и о времени клиента можно только спросить,
  // попросить данные, объяснить порядок или отказать.
  strict?: boolean
  // Клиент спросил, есть ли время: «есть!» ему ответ, а не расписка.
  asked?: boolean
  // Слова клиента: имена в ответе сверяются, только если он сам записывал нескольких людей.
  client?: string[]
  // Имя, на которое осталась вторая просьба.
  openName?: string | null
  now?: number
}

export interface Mentions { times: TimeMention[]; days: string[][]; services: string[] }

export function mentionsIn(sentence: string, facts: BookingFacts, now: number, contact: boolean): Mentions {
  const starts = withoutRanges(sentence)
  const today = almatyDay(now)
  let days = mentionedDays(starts, now)
  // «Заявка на завтра передана, владелец подтвердит сегодня»: «сегодня» не про день записи.
  if (contact || days.length > 1) days = days.filter(d => !(d.length === 1 && d[0] === today))
  return { times: mentionedTimes(starts, 'agent', now), days, services: facts.services.filter(s => mentionsService(sentence, s)) }
}

export const sameService = (row: Pick<BookingFact, 'service'>, service: string) => mentionsService(row.service, service) || mentionsService(service, row.service)

export function matching(rows: BookingFact[], m: Mentions): BookingFact[] {
  const fits = {
    time: (r: BookingFact, t: TimeMention) => timeMatches(t, almatyHm(r.startsAt)),
    day: (r: BookingFact, d: string[]) => d.includes(almatyDay(new Date(r.startsAt).getTime())),
  }
  // Названо больше одного времени или дня: речь о нескольких записях, каждое должно быть в базе.
  if (!m.times.every(t => rows.some(r => fits.time(r, t))) || !m.days.every(d => rows.some(r => fits.day(r, d)))) return []
  return rows.filter(r =>
    (m.times.length === 0 || m.times.some(t => fits.time(r, t)))
    && (m.days.length === 0 || m.days.some(d => fits.day(r, d)))
    && (m.services.length === 0 || m.services.some(s => sameService(r, s))))
}

// Визит, который уже прошёл, ничего не подтверждает: «вы записаны» клиент поймёт про будущее.
const VISIT_OVER_MS = 3_600_000
export const activeRows = (facts: BookingFacts, now = Date.now()) =>
  facts.rows.filter(r => (r.state === 'pending' || r.state === 'confirmed') && new Date(r.startsAt).getTime() > now - VISIT_OVER_MS)

// Ответ называет то, чем прежняя заявка отличается от новой просьбы.
function pointsPastOpen(m: Mentions, open: Mentions | null | undefined): boolean {
  if (!open) return m.times.length > 0 || m.days.length > 0
  const other = <T>(named: T[], asked: T[], same: (a: T, b: T) => boolean) => named.length > 0 && !named.some(n => asked.some(a => same(n, a)))
  return other(m.times, open.times, (a, b) => a.hours.some(h => b.hours.includes(h)) && (a.minute ?? 0) === (b.minute ?? 0))
    || other(m.days, open.days, (a, b) => a.some(d => b.includes(d)))
    || (open.services.length > 0 && other(m.services, open.services, (a, b) => a === b))
}

const BOTH = foldRe(/(?<!\p{L})(?:обе|оба|both|екеуі)(?!\p{L})|(?<!\p{L})(?:заявки|записи)(?!\p{L}).*\p{L}(?:ны|ты)(?!\p{L})|(?:передал|отправил|создал|оформил|сделал)[аи]?\s+(?:\p{L}+\s+)?(?:заявки|записи)(?!\p{L})|(?:requests|bookings|appointments)\s+(?:are|were|have)/u)

// «Заявки на Алию и Дану переданы»: на каждое имя нужна строка. Имя с большой буквы после «на», «для», «и».
function namesWithoutRow(sentence: string, rows: BookingFact[], services: string[], client: string[] | undefined): boolean {
  // «Для Вас», «на Абая 10» и «Айгерим подтвердит» клиент своими словами не называл.
  const names = [...sentence.matchAll(/(?<!\p{L})(?:на|для|и|for|and)\s+(\p{Lu}\p{Ll}{2,})(?!\p{L}|\s+\d)/gu)].map(m => m[1]).filter(name => !client || saidName(name, client) !== '')
  return rows.some(r => r.customerName) && names.some(name => !mentionedDays(`1 ${name}`).length && !mentionedDays(name).length && !services.some(s => mentionsService(name, s))
    && !rows.some(r => [r.customerName, r.master].some(known => known && plain(known).split(/\s+/).some(k => plain(name).startsWith(k.slice(0, 3))))))
}

const RELAYED_ROW = /(?<!\p{L})(?:заявк[ау]|request)(?!\p{L})(?!.*(?:отмен|перенос|перенест|cancel|move|reschedul).*(?:передан|передал|passed|sent)).*(?<!\p{L})(?:передана|передал[аи]?|passed|sent)(?!\p{L})/u

function isTrue(kind: ClaimKind, sentence: string, m: Mentions, ctx: ClaimContext, now: number): boolean {
  const rows = ctx.facts.rows
  // «Заявка на 15:00 передана владельцу, отменить её я не могу»: речь о самой заявке, а не о просьбе.
  if (kind === 'relay') return RELAYED_ROW.test(plain(sentence)) && m.times.length + m.days.length > 0 && matching(activeRows(ctx.facts, now), m).length > 0
  if (kind === 'cancel') return matching(rows.filter(r => r.state === 'rejected' || r.state === 'cancelled'), m).length > 0
  if (kind === 'move') return matching(rows.filter(r => r.moved), m).length > 0
  if (ctx.change && (kind === 'done' || (m.times.length === 0 && m.days.length === 0))) return false
  const active = activeRows(ctx.facts, now)
  const named = (name: string | null) => !!name && saidName(name, [sentence]) !== ''
  // Вторая просьба того же дня и услуги: чья заявка, видно по имени.
  const byName = active.some(r => named(r.customerName)) && !named(ctx.openName ?? null)
  if (ctx.newRequestOpen && !pointsPastOpen(m, ctx.open) && !byName) return false
  // «До встречи!» и «ждём вас», пока заявка ждёт, клиент поймёт как «вы записаны» (01.01.2027).
  const onlyConfirmed = kind === 'booked' || kind === 'visit'
  const proof = matching(active.filter(r => !onlyConfirmed || r.state === 'confirmed'), m)
  if (proof.length === 0 || (proof.length < 2 && BOTH.test(plain(sentence)))) return false
  // «Лариса, заявка к Динаре передана»: мастер тот, к кому заявка, а имя клиентки может быть таким же.
  const known = ctx.facts.masters ?? []
  const all = masterMentions(sentence, known)
  const to = all.filter(m => m.to)
  const masters = to.length > 0 ? to : all.filter(m => !proof.some(r => r.customerName && mastersIn(r.customerName, known).includes(m.name)))
  if (masters.length > 0 && !proof.some(r => masters.some(m => m.name === r.master))) return false
  return !namesWithoutRow(sentence, active, ctx.facts.services, ctx.client)
}

// «Вы записаны на 15:00 как вас зовут?» без знаков: вопрос начинается с вопросительного слова.
const ASKING_WORD = w('как|какой|какая|какое|какие|какую|когда|куда|кто|подскаж\\p{L}*|скажите|напишите|назовите|уточните|what|which|when|could\\s+you|can\\s+you|may\\s+i|қандай|қай|кім|қанша|аты\\p{L}*')

/** Утверждения ответа, которым нет подтверждения в базе. */
export const findFalseClaims = (reply: string, ctx: ClaimContext): FalseClaim[] =>
  readClaims(reply, ctx).filter(c => !c.holds).map(({ sentence, kind, text }) => ({ sentence, kind, text }))
/** Ответ говорит о заявке или записи, которая в базе есть. */
export const tellsTruth = (reply: string, ctx: ClaimContext) => readClaims(reply, ctx).some(c => c.holds && (c.kind === 'request' || c.kind === 'booked'))

function readClaims(reply: string, ctx: ClaimContext): (FalseClaim & { holds: boolean })[] {
  const now = ctx.now ?? Date.now()
  const found: (FalseClaim & { holds: boolean })[] = []
  const none = activeRows(ctx.facts, now).length === 0
  const sentences = splitSentences(reply)
  const asksDetails = asksForDetails(reply)
  const namesWhen = (part: string) => mentionedTimes(part, 'agent', now).length > 0 || mentionedDays(part, now).length > 0
  let sentToSalon = false
  // Прошлое предложение само условие: «…, и отправлю заявку. Он её подтвердит».
  let chained = false
  sentences.forEach((s, index) => {
    let text = plain(s.text)
    const when = namesWhen(text)
    // «Маникюр на завтра в 15:00 оформлен»: слова «заявка» нет, но речь о ней.
    const aboutVisit = when && ctx.facts.services.some(name => mentionsService(text, name))
    if (asksDetails && !aboutVisit && !SUBJECT.test(text)) text = text.replace(ACK, word => '_'.repeat(word.length))
    const about = ctx.aboutBooking || NOUN.test(text)
    const previous = index > 0 ? plain(sentences[index - 1].text) : ''
    // «Звоните в салон. Там помогут…»: после совета «там» и «они» это салон.
    const there = sentToSalon ? text.search(THERE) : -1
    const advice = there >= 0 ? there : text.search(ADVISES)
    sentToSalon ||= advice >= 0
    const advised = (at: number) => advice >= 0 && at >= advice
    const isQuestion = /\?[^\p{L}\p{N}]*$/u.test(text)
    const cuts = [...text.matchAll(DELIMITER)].map(d => d.index)
    const lastCut = Math.max(-1, ...cuts, ...(isQuestion ? [...text.matchAll(ASKING_WORD)].map(m => m.index) : []))
    // Обещание, которое зависит от клиента («напишите имя, и я оформлю») или от его звонка в салон.
    const depends = (kind: ClaimKind, at: number, before: string, clause: string) =>
      CONDITION.test(text) || asks(before) || advised(at) || (CONDITION_BEFORE.test(before) && !NOTHING_NEEDED.test(before))
      || (kind === 'contact' && chained) || (kind === 'future' && (asks(previous) || (REQUESTS.test(before) && CONSEQUENCE.test(clause))))
    const conditional: number[] = []
    // Что сказано как факт. «Вписала вас на 15:00, напишите номер»: просьба через запятую утверждение не
    // отменяет, но сама она, её следствие и всё, что идёт за советом обратиться в салон, не факты.
    const claimed = () => {
      let at = 0
      let asked = false
      return partsOf(text).filter(part => {
        const start = at
        at += part.length
        const isDone = part.search(ANY_DONE) >= 0
        const follows = asked && CONSEQUENCE.test(part)
        asked ||= asks(part)
        return !REQUESTS.test(part) && (isDone || (!follows && !advised(at - 1))) && !conditional.some(c => c >= start && c < at)
      }).join('')
    }
    let told = isQuestion ? text : claimed()
    const form = byForm(s.text, text)
    const kinds = new Set<ClaimKind>()

    for (const rule of ORDERED) {
      if (rule.broad && (kinds.size > 0 || !told.trim())) break
      if (rule.needs && !rule.needs.test(text) && !(rule.broad && aboutVisit) && !(rule.kind === 'relay' && ctx.change)) continue
      // «Жаздым, атыңыз кім?»: слово из вопроса утверждение перед ним не оправдывает.
      if (rule.unless?.test(rule.broad ? told : isQuestion && cuts.length > 0 ? text.slice(0, Math.max(...cuts)) : text)) continue
      for (const m of (rule.broad ? form : text).matchAll(rule.verb)) {
        const start = m.index
        const end = start + m[0].length
        const before = text.slice(0, start)
        const clause = text.slice(Math.max(-1, ...cuts.filter(c => c < start)) + 1)
        if (rule.kind === 'future' && !when && INVITES.test(text)) continue
        if (rule.future && depends(rule.kind, start, before, clause)) {
          conditional.push(start)
          if (!isQuestion) told = claimed()
          continue
        }
        if (rule.contextual && !about && !(rule.kind === 'visit' && mentionedTimes(text, 'agent', now).length === 1)) continue
        if (NEGATED_BEFORE.test(before) || NEGATED_AFTER.test(text.slice(end))) continue
        if ((rule.kind === 'booked' || rule.kind === 'visit') && !none && ONCE_CONFIRMED.test(before)) continue
        if (/^назначен/.test(m[0]) && othersRow(text) && /уже|на\s+это|в\s+это|друг/u.test(text)) continue
        if (rule.answer && ctx.asked && none && !TO_CLIENT.test(text)) continue
        if (isQuestion && start > lastCut) continue
        if (!rule.opens && CLAUSE_OPENS.test(clause)) continue
        if (rule.kind === 'booked' && /^(?:забронирован|зарезервирован|записан|booked|reserved)/u.test(m[0]) && BUSY.test(text) && !new RegExp(`(?:вы|you)\\s+(?:уже\\s+|are\\s+)?${m[0]}`, 'u').test(text)) continue
        if (rule.kind === 'booked' && /^(?:забронировано|зарезервировано|booked|reserved)$/u.test(m[0]) && !TO_CLIENT.test(text) && /уже|already/u.test(text) && /врем|окн|slot|time/u.test(text)) continue
        kinds.add(rule.kind)
        break
      }
    }
    // «Имя и телефон, пожалуйста, заявка уже летит»: часть о контактах остальное не оправдывает.
    const states = (part: string) => part.trim() !== '' && ![REQUESTS, ADMITS, GENERAL, CONDITION, CONDITION_BEFORE].some(open => open.test(part))
      && !/(?<!\p{L})(?:не|not|no)(?!\p{L})/u.test(part) && !CLIENT_DID.test(part) && !othersRow(part)
    const own = (part: string) => partsOf(part).filter(p => !PERSONAL.test(p) && !OFFER.test(p) && !PURPOSE.test(p)).join('')
    const rest = own(told)
    const settled = !isQuestion && states(told)
    // «Застолбила вам 15:00, подскажите телефон?»: утверждение перед вопросом.
    const lead = isQuestion && ctx.strict && lastCut > 0 ? own(text.slice(0, lastCut)) : ''
    if (kinds.size === 0 && states(lead) && namesWhen(lead) && [...byForm(s.text, lead).matchAll(ANY_DONE)].length > 0) kinds.add('booked')
    const toClient = TO_CLIENT.test(text.replace(HEARD, ' '))
    if (kinds.size === 0 && settled && rest.trim()) {
      if (ctx.strict && (ABOUT_REQUEST.test(rest) || (toClient && ABOUT_SALON.test(text)))) kinds.add('request')
      else if (ctx.strict && namesWhen(rest) && toClient) kinds.add('booked')
      else if (ctx.strict && aboutVisit && (TICK.test(text) || ALL_FINE.test(told) || (!ctx.asked && THERE_IS.test(told) && !SLOT.test(text)))) kinds.add('booked')
      else if ((ctx.strict && namesWhen(rest) && AWAITS.test(rest)) || (ctx.change && AWAITS.test(rest) && !/\p{L}.*\s.*\p{L}/u.test(rest.trim()))) kinds.add('visit')
      else if (none && about && YOURS.test(text)) kinds.add('request')
      // «Застолбила время! Ваше имя?»: любое «сделано» в такой ход клиент поймёт про свою запись.
      else if ((ctx.change || ctx.strict) && [...byForm(s.text, rest).replace(THANKS_FOR, ' ').matchAll(ANY_DONE)].length > 0) kinds.add(ctx.change ? 'cancel' : 'request')
    }
    // «Теперь вы на 17:00»: названо время, которого в базе нет.
    if (kinds.size === 0 && ctx.change && settled && !HOURS.test(told)) {
      const m = mentionsIn(told, ctx.facts, now, false)
      if ((m.times.length > 0 || m.days.length > 0) && matching(activeRows(ctx.facts, now), m).length === 0) kinds.add('move')
    }
    chained = conditional.length > 0
    if (kinds.size === 0) return
    const mentions = mentionsIn(s.text, ctx.facts, now, kinds.has('contact') || /(?<!\p{L})(?:ответ|подтвер|растау|confirm|reply)/u.test(text))
    for (const kind of kinds) {
      found.push({ sentence: index, kind, text: s.text.trim(), holds: isTrue(kind, s.text, mentions, ctx, now) })
    }
  })
  return found
}
