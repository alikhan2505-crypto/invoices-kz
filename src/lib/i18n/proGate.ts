import type { Lang } from '@/components/LanguageProvider'

// Стена «Доступно на тарифе Про» для Kaspi Bot (17.10.2026). Для AI-агента
// такая же стена живёт в aiAgent.ts / aiAgentSetup.ts; общий вид -- ProGateCard.
export type ProGateDict = {
  title: string
  text: string
  cta: string
  lapsedTitle: string
  lapsedText: string
  lapsedCta: string
  // Ссылка под карточкой на лендинг Kaspi Bot (D8, 16.11.2026): что именно входит в Про.
  whatIncluded: string
  // Что человек получает и что будет дальше (07.11.2026, прогон воронки Kaspi: на стене не было ни цены,
  // ни слова про кошелёк и следующий шаг). Цену подставляет вызывающий из PLAN_PRICES.
  facts: (price: string) => string[]
}

export const kaspiProGateDict: Record<Lang, ProGateDict> = {
  ru: {
    title: 'Доступно на тарифе Про',
    text: 'Kaspi Bot следит за ценами конкурентов и сам подстраивает цены в вашем Kaspi Магазине, а ещё собирает заказы, возвраты, финансы и ниши в одном месте. Перейдите на Про, чтобы подключить магазин.',
    cta: 'Перейти на Про',
    lapsedTitle: 'Продлите Про, чтобы Kaspi Bot снова работал',
    lapsedText: 'Пока тариф не продлён, Kaspi Bot не меняет цены в вашем магазине, а разделы закрыты. После продления доступ вернётся.',
    lapsedCta: 'Продлить Про',
    whatIncluded: 'Что входит в Про',
    facts: (price) => [
      `Тариф Про: ${price} в месяц. В него входит весь кабинет магазина Kaspi.`,
      'Проверки цен бесплатны. 5 ₸ из кошелька берётся только за каждое изменение цены ботом.',
      'После оплаты подключите магазин по SMS от Kaspi: пароль от кабинета мы не видим.',
    ],
  },
  kk: {
    title: 'Про тарифінде қолжетімді',
    text: 'Kaspi Bot бәсекелестердің бағасын қадағалап, Kaspi Магазиндегі бағаларыңызды өзі түзетеді, сонымен қатар тапсырыстарды, қайтарымдарды, қаржы мен ништерді бір жерге жинайды. Дүкенді қосу үшін Про тарифіне өтіңіз.',
    cta: 'Про тарифіне өту',
    lapsedTitle: 'Kaspi Bot қайта жұмыс істеуі үшін Про тарифін ұзартыңыз',
    lapsedText: 'Тариф ұзартылмайынша, Kaspi Bot дүкеніңіздегі бағаларды өзгертпейді, ал бөлімдер жабық болады. Ұзартқаннан кейін қолжетімділік қайтады.',
    lapsedCta: 'Проны ұзарту',
    whatIncluded: 'Про тарифіне не кіреді',
    facts: (price) => [
      `Про тарифі: айына ${price}. Kaspi дүкенінің бүкіл кабинеті кіреді.`,
      'Баға тексеру тегін. Әмияннан 5 ₸ тек бот бағаны әр өзгерткенде алынады.',
      'Төлегеннен кейін дүкенді Kaspi SMS-і арқылы қосасыз: кабинет құпиясөзін біз көрмейміз.',
    ],
  },
  en: {
    title: 'Available on the Pro plan',
    text: 'Kaspi Bot watches competitor prices and adjusts the prices in your Kaspi store for you, and keeps orders, returns, finances and niches in one place. Upgrade to Pro to connect your store.',
    cta: 'Upgrade to Pro',
    lapsedTitle: 'Renew Pro to get Kaspi Bot working again',
    lapsedText: 'Until the plan is renewed, Kaspi Bot does not change the prices in your store and the sections are closed. Access returns once you renew.',
    lapsedCta: 'Renew Pro',
    whatIncluded: 'What the Pro plan includes',
    facts: (price) => [
      `Pro plan: ${price} per month. It includes the whole Kaspi store cabinet.`,
      'Price checks are free. 5 ₸ is taken from the wallet only for each price change made by the bot.',
      'After paying, connect your store with an SMS code from Kaspi: we never see your cabinet password.',
    ],
  },
}

// Общие слова Про-замков кабинета (<ProGate>, <ProGateBanner>): ОДИН заголовок
// и ОДНА подпись кнопки вместо пяти разных у documents/templates/acquiring/
// contracts/signature. Пояснение страницы передаёт сама. Цена идёт отдельной
// приглушённой строкой и берётся из PLAN_PRICES (price подставляет вызывающий).
// lapsed* -- те же замки для того, у кого Про был и закончился (№ 43, 29.12.2026):
// ему не «Доступно на тарифе Про», а «Продлите Про», как на стене Kaspi Bot.
export type ProGateCtaDict = {
  title: string
  cta: string
  priceLine: (price: string) => string
  lapsedTitle: string
  lapsedCta: string
  /** Общее пояснение, когда у замка нет своего текста (окно на странице счёта). */
  lapsedText: string
}

export const proGateCtaDict: Record<Lang, ProGateCtaDict> = {
  ru: {
    title: 'Доступно на тарифе Про', cta: 'Перейти к тарифам', priceLine: (p) => `Про: ${p} в месяц`,
    lapsedTitle: 'Продлите Про', lapsedCta: 'Продлить Про',
    lapsedText: 'Тариф Про закончился. После продления функция снова откроется.',
  },
  kk: {
    title: 'Про тарифінде қолжетімді', cta: 'Тарифтерге өту', priceLine: (p) => `Про: айына ${p}`,
    // lapsedTitle и lapsedText на kk не вычитаны (№ 43); lapsedCta взят со стены Kaspi Bot.
    lapsedTitle: 'Про тарифін ұзартыңыз', lapsedCta: 'Проны ұзарту',
    lapsedText: 'Про тарифі аяқталды. Ұзартқаннан кейін бұл мүмкіндік қайта ашылады.',
  },
  en: {
    title: 'Available on the Pro plan', cta: 'View plans', priceLine: (p) => `Pro: ${p} per month`,
    lapsedTitle: 'Renew Pro', lapsedCta: 'Renew Pro',
    lapsedText: 'Your Pro plan has ended. This feature opens again once you renew.',
  },
}

// Одна строка «тариф закончился» на дашборде и в профиле (P2-16, 17.10.2026):
// у кого Про только что истёк, там раньше стояло просто «Бесплатный».
export type LapsedNoticeDict = {
  pro: (date: string) => string
  basic: (date: string) => string
  cta: string
  /** /upgrade: платный кончился, но Базовый ещё открыт бонусом или пробным (№ 43). */
  basicByBonus: (date: string) => string
  basicByTrial: (date: string) => string
}

export const lapsedNoticeDict: Record<Lang, LapsedNoticeDict> = {
  ru: {
    pro: (d) => `Про истёк ${d}`, basic: (d) => `Базовый тариф истёк ${d}`, cta: 'Продлить',
    basicByBonus: (d) => `Сейчас Базовый открыт по бонусу до ${d}.`,
    basicByTrial: (d) => `Сейчас Базовый открыт на пробный период до ${d}.`,
  },
  kk: {
    pro: (d) => `Про тарифі ${d} аяқталды`, basic: (d) => `Базалық тариф ${d} аяқталды`, cta: 'Ұзарту',
    // basicBy* на kk не вычитаны (№ 43).
    basicByBonus: (d) => `Қазір Базалық тариф бонус бойынша ${d} дейін ашық.`,
    basicByTrial: (d) => `Қазір Базалық тариф сынақ мерзімінде ${d} дейін ашық.`,
  },
  en: {
    pro: (d) => `Pro expired on ${d}`, basic: (d) => `Basic plan expired on ${d}`, cta: 'Renew',
    basicByBonus: (d) => `Basic is open until ${d} with your bonus days.`,
    basicByTrial: (d) => `Basic is open until ${d} on your trial.`,
  },
}
