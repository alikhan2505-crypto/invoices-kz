// Тексты напоминания об окончании тарифа: письмо и колокольчик.
//
// Русские письма «за 3 дня», «накануне» и «в день окончания» утверждены основателем
// 29.12.2026: менять можно только название тарифа, дату и время. Последний абзац для
// Про другой, тоже дословно его: КП, АВР и накладные хранятся, но страница
// /profile/documents без Про закрыта. Вставки про бонусные дни и пробный период и
// тексты колокольчика составлены по образцу писем. Длинных тире в текстах нет.
//
// kk писем и колокольчика НЕ ВЫЧИТАН основателем (KK_REVIEWED = false): до вычитки уходит русский.
// Язык пользователя проект на сервере не хранит (он только в куке и в
// localStorage браузера), поэтому сейчас все получают русский в любом случае.

import type { FollowOn, ReminderStage } from './stage'

export type PlanExpiryLang = 'ru' | 'kk'
export const KK_REVIEWED: boolean = false

/** Язык письма по языку пользователя (null: неизвестен). */
export function planExpiryLang(userLang: string | null | undefined): PlanExpiryLang {
  return userLang === 'kk' && KK_REVIEWED ? 'kk' : 'ru'
}

export type PaidPlan = 'basic' | 'pro'

export interface PlanExpiryTextInput {
  stage: ReminderStage
  plan: PaidPlan
  expiresAt: Date
  followOn: FollowOn | null
}

export interface PlanExpiryTexts {
  subject: string
  /** Абзацы письма по порядку. */
  paragraphs: string[]
  button: string
  footer: string
  footerLink: string
  bellTitle: string
  bellBody: string
}

const ALMATY = 'Asia/Almaty'
const ruDate = (d: Date) => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: ALMATY })
const clock = (d: Date) => d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', timeZone: ALMATY })

// Месяцы с падежными окончаниями: «14 қаңтарда» (когда) и «20 қаңтарға дейін» (до какого).
const KK_MONTHS: ReadonlyArray<readonly [on: string, until: string]> = [
  ['қаңтарда', 'қаңтарға'], ['ақпанда', 'ақпанға'], ['наурызда', 'наурызға'], ['сәуірде', 'сәуірге'],
  ['мамырда', 'мамырға'], ['маусымда', 'маусымға'], ['шілдеде', 'шілдеге'], ['тамызда', 'тамызға'],
  ['қыркүйекте', 'қыркүйекке'], ['қазанда', 'қазанға'], ['қарашада', 'қарашаға'], ['желтоқсанда', 'желтоқсанға'],
]
function kkDate(d: Date, form: 'on' | 'until'): string {
  const [month, day] = d.toLocaleDateString('en-US', { month: 'numeric', day: 'numeric', timeZone: ALMATY }).split('/')
  return `${day} ${KK_MONTHS[Number(month) - 1][form === 'on' ? 0 : 1]}`
}

function ru({ stage, plan, expiresAt, followOn }: PlanExpiryTextInput): PlanExpiryTexts {
  const name = plan === 'pro' ? 'Про' : 'Базовый'
  const subjectName = plan === 'pro' ? 'Тариф Про' : 'Базовый тариф'
  const date = ruDate(expiresAt)
  const time = clock(expiresAt)
  const ends = stage === 'before' ? `${date} заканчивается` : `${stage === 'eve' ? 'Завтра' : 'Сегодня'}, ${date}, в ${time} заканчивается`

  // После платного тарифа ещё идут бонусные дни или пробный: Базовый не закроется.
  const source = followOn?.kind === 'trial' ? 'пробного периода' : 'бонусных дней'
  const after = !followOn ? '' : plan === 'pro'
    ? `После этого до ${ruDate(followOn.until)} у вас будет Базовый за счёт ${source}.`
    : `После этого до ${ruDate(followOn.until)} он продолжит работать за счёт ${source}.`
  // Базовый и так продолжится, поэтому «без перерыва» здесь было бы неправдой.
  const why = followOn && plan === 'basic' ? 'Чтобы Базовый остался и дальше' : `Чтобы пользоваться ${followOn ? 'Про' : 'им'} без перерыва`
  const action = stage === 'before'
    ? `${why}, продлите ${followOn && plan === 'basic' ? 'тариф' : 'его'} заранее: оставшиеся дни не сгорят.`
    : followOn && plan === 'basic' ? `${why}, продлите тариф.` : `${why}, продлите его до этого времени.`

  return {
    // «Завтра» могут прочитать и на следующий день, поэтому с числом.
    subject: `${subjectName} заканчивается ${{ before: date, eve: `завтра, ${date}`, today: 'сегодня' }[stage]}`,
    paragraphs: [
      'Здравствуйте!',
      [`${ends} ваш ${followOn ? 'оплаченный ' : ''}тариф ${name} на invoices.kz.`, after, action].filter(Boolean).join(' '),
      plan === 'pro'
        ? 'Счета останутся в кабинете, даже если вы не продлите. КП, АВР и накладные тоже сохранятся, открыть их можно будет после продления.'
        : 'Счета и документы останутся в кабинете, даже если вы не продлите.',
    ],
    button: 'Продлить тариф',
    footer: 'Вы получили это письмо, потому что на invoices.kz у вас подключён платный тариф.',
    footerLink: 'Настроить уведомления',
    // Колокольчик читают и на следующий день, поэтому в «сегодня» есть число.
    bellTitle: `${subjectName} заканчивается ${{ before: date, eve: `завтра, ${date}`, today: `сегодня, ${date}` }[stage]}`,
    bellBody: [{ before: '', eve: `Тариф действует до ${time} ${date}.`, today: `Тариф действует до ${time}.` }[stage], after, action].filter(Boolean).join(' '),
  }
}

// kk не вычитан, в том числе последний абзац для Про (черновик 29.12.2026).
function kk({ stage, plan, expiresAt, followOn }: PlanExpiryTextInput): PlanExpiryTexts {
  const subjectName = plan === 'pro' ? 'Про тарифі' : 'Базалық тариф'
  const own = plan === 'pro' ? 'Про тарифіңіз' : 'Базалық тарифіңіз'
  const date = kkDate(expiresAt, 'on')
  const time = clock(expiresAt)
  const when = stage === 'before' ? date : `${stage === 'eve' ? 'ертең' : 'бүгін'}, ${date} (сағат ${time})`

  const source = followOn?.kind === 'trial' ? 'сынақ кезеңі' : 'бонустық күндер'
  const after = !followOn ? '' : plan === 'pro'
    ? `Одан кейін ${kkDate(followOn.until, 'until')} дейін ${source} есебінен сізде Базалық тариф болады.`
    : `Одан кейін ол ${kkDate(followOn.until, 'until')} дейін ${source} есебінен жұмысын жалғастырады.`
  const why = followOn && plan === 'basic' ? 'Базалық тариф әрі қарай да қалуы үшін' : `${followOn ? 'Про тарифін' : 'Оны'} үзіліссіз пайдалану үшін`
  const action = stage === 'before'
    ? `${why} тарифті алдын ала ұзартыңыз: қалған күндер жоғалмайды.`
    : followOn && plan === 'basic' ? `${why} тарифті ұзартыңыз.` : `${why} тарифті осы уақытқа дейін ұзартыңыз.`

  return {
    subject: `${subjectName} ${{ before: date, eve: `ертең, ${date}`, today: 'бүгін' }[stage]} аяқталады`,
    paragraphs: [
      'Сәлеметсіз бе!',
      [`invoices.kz сайтындағы ${followOn ? 'төленген ' : ''}${own} ${when} аяқталады.`, after, action].filter(Boolean).join(' '),
      plan === 'pro'
        ? 'Тарифті ұзартпасаңыз да, шоттар кабинетте қалады. КҰ, ОЖА және жүкқұжаттар да сақталады, оларды тарифті ұзартқаннан кейін ашуға болады.'
        : 'Тарифті ұзартпасаңыз да, шоттар мен құжаттар кабинетте қалады.',
    ],
    button: 'Тарифті ұзарту',
    footer: 'Бұл хат сізге invoices.kz сайтында ақылы тарифіңіз қосулы болғандықтан келді.',
    footerLink: 'Хабарландыруларды баптау',
    bellTitle: `${subjectName} ${{ before: date, eve: `ертең, ${date}`, today: `бүгін, ${date}` }[stage]} аяқталады`,
    bellBody: [stage === 'before' ? '' : `Аяқталу уақыты: ${time}.`, after, action].filter(Boolean).join(' '),
  }
}

export function planExpiryTexts(lang: PlanExpiryLang, input: PlanExpiryTextInput): PlanExpiryTexts {
  return lang === 'kk' ? kk(input) : ru(input)
}
