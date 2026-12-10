// Строки выбора способа оплаты и оплаты банковской картой на /upgrade (Freedom Pay).
// kk написан без носителя языка: до открытия карт всем он идёт на вычитку основателю
// (Вопросы к основателю/Оплата_картой_Freedom_Pay_после_ответа_2026-12-10.md).

export interface CardPayText {
  chooseTitle: string
  chooseFor: (plan: string, amount: string, period: 'monthly' | 'annual') => string
  kaspiTitle: string
  kaspiHint: string
  cardTitle: string
  cardHint: string
  cardSecure: string
  continueKaspi: string
  payCard: (amount: string) => string
  planBasic: string
  planPro: string
  autoLabel: string
  autoTerms: (amount: string, period: 'monthly' | 'annual') => string
  redirecting: string
  perMonth: string
  perYear: string
  errors: Record<string, string>
  subTitle: string
  subDetails: (plan: string, amount: string, period: 'monthly' | 'annual', pan: string | null) => string
  subOff: string
  subOffConfirm: string
  subOffYes: string
  subOffKeep: string
  subOffDone: string
  checking: string
  paidTitle: string
  paidBody: (plan: string) => string
  paidAuto: (pan: string | null) => string
  autoNotStarted: string
  goWork: string
  failedTitle: string
  failedBody: string
  retry: string
  timeoutTitle: string
  timeoutBody: string
  close: string
}

export const cardPayDict: Record<'ru' | 'kk' | 'en', CardPayText> = {
  ru: {
    chooseTitle: 'Способ оплаты',
    chooseFor: (plan, amount, period) => `Тариф «${plan}» · ${amount} ₸ ${period === 'annual' ? 'в год' : 'в месяц'}`,
    kaspiTitle: 'Kaspi Pay',
    kaspiHint: 'QR-код или запрос в приложение, оплата видна сразу',
    cardTitle: 'Банковская карта',
    cardHint: 'Visa, Mastercard и карты любых банков',
    cardSecure: 'Карту вводят на защищённой странице платёжной системы Freedom Pay: мы данные карты не получаем.',
    continueKaspi: 'Продолжить',
    payCard: amount => `Оплатить ${amount} ₸`,
    planBasic: 'Базовый',
    planPro: 'Про',
    autoLabel: 'Продлевать подписку автоматически',
    autoTerms: (amount, period) => `Каждый ${period === 'annual' ? 'год' : 'месяц'} за сутки до окончания тарифа мы будем списывать ${amount} ₸ с этой карты. Отключить можно в любой момент на странице «Тарифы», тариф доработает до конца оплаченного срока.`,
    redirecting: 'Переходим к оплате…',
    perMonth: 'в месяц',
    perYear: 'в год',
    errors: {
      provider_error: 'Платёжная система сейчас недоступна. Попробуйте через несколько минут.',
      rate_limited: 'Слишком много попыток. Подождите минуту.',
      downgrade_blocked: 'У вас уже действует тариф Про: Базовый поверх него не нужен.',
      card_unavailable: 'Оплата картой пока недоступна.',
      default: 'Не получилось начать оплату. Попробуйте ещё раз.',
    },
    subTitle: 'Автопродление включено',
    subDetails: (plan, amount, period, pan) => `Тариф «${plan}», ${amount} ₸ ${period === 'annual' ? 'в год' : 'в месяц'}${pan ? `, карта ${pan}` : ''}`,
    subOff: 'Отключить',
    subOffConfirm: 'Отключить автопродление? Тариф доработает до конца оплаченного срока.',
    subOffYes: 'Да, отключить',
    subOffKeep: 'Оставить',
    subOffDone: 'Автопродление отключено',
    checking: 'Проверяем оплату…',
    paidTitle: 'Оплата прошла',
    paidBody: plan => `Тариф «${plan}» активен.`,
    paidAuto: pan => `Автопродление включено${pan ? `, карта ${pan}` : ''}.`,
    autoNotStarted: 'Автопродление не включилось: банк не подтвердил сохранение карты. Тариф активен, продлить можно вручную.',
    goWork: 'Перейти к работе',
    failedTitle: 'Платёж не прошёл',
    failedBody: 'С карты ничего не списано. Попробуйте ещё раз или другую карту.',
    retry: 'Попробовать снова',
    timeoutTitle: 'Оплата ещё не подтвердилась',
    timeoutBody: 'Если деньги списались, тариф включится сам в течение нескольких минут. Обновите страницу чуть позже.',
    close: 'Закрыть',
  },
  kk: {
    chooseTitle: 'Төлем тәсілі',
    chooseFor: (plan, amount, period) => `«${plan}» тарифі · ${amount} ₸ ${period === 'annual' ? 'жылына' : 'айына'}`,
    kaspiTitle: 'Kaspi Pay',
    kaspiHint: 'QR-код немесе қосымшаға сұраныс, төлем бірден көрінеді',
    cardTitle: 'Банк картасы',
    cardHint: 'Visa, Mastercard және кез келген банктің карталары',
    cardSecure: 'Картаны Freedom Pay төлем жүйесінің қорғалған бетінде енгізесіз: карта деректері бізге берілмейді.',
    continueKaspi: 'Жалғастыру',
    payCard: amount => `${amount} ₸ төлеу`,
    planBasic: 'Базалық',
    planPro: 'Про',
    autoLabel: 'Жазылымды автоматты түрде ұзарту',
    autoTerms: (amount, period) => `Тариф аяқталар алдында бір тәулік бұрын әр ${period === 'annual' ? 'жыл' : 'ай'} сайын осы картадан ${amount} ₸ шешіп аламыз. Оны кез келген уақытта «Тарифтер» бетінен өшіруге болады, тариф төленген мерзімнің соңына дейін жұмыс істей береді.`,
    redirecting: 'Төлемге өтудеміз…',
    perMonth: 'айына',
    perYear: 'жылына',
    errors: {
      provider_error: 'Төлем жүйесі қазір қолжетімсіз. Бірнеше минуттан кейін қайталап көріңіз.',
      rate_limited: 'Әрекет тым көп. Бір минут күтіңіз.',
      downgrade_blocked: 'Сізде Про тарифі әрекет етіп тұр: үстінен Базалық қажет емес.',
      card_unavailable: 'Картамен төлеу әзірге қолжетімсіз.',
      default: 'Төлемді бастау мүмкін болмады. Қайталап көріңіз.',
    },
    subTitle: 'Автоматты ұзарту қосулы',
    subDetails: (plan, amount, period, pan) => `«${plan}» тарифі, ${amount} ₸ ${period === 'annual' ? 'жылына' : 'айына'}${pan ? `, карта ${pan}` : ''}`,
    subOff: 'Өшіру',
    subOffConfirm: 'Автоматты ұзартуды өшіру керек пе? Тариф төленген мерзімнің соңына дейін жұмыс істейді.',
    subOffYes: 'Иә, өшіру',
    subOffKeep: 'Қалдыру',
    subOffDone: 'Автоматты ұзарту өшірілді',
    checking: 'Төлемді тексеріп жатырмыз…',
    paidTitle: 'Төлем өтті',
    paidBody: plan => `«${plan}» тарифі белсенді.`,
    paidAuto: pan => `Автоматты ұзарту қосулы${pan ? `, карта ${pan}` : ''}.`,
    autoNotStarted: 'Автоматты ұзарту қосылмады: банк картаны сақтауды растамады. Тариф белсенді, қолмен ұзартуға болады.',
    goWork: 'Жұмысқа өту',
    failedTitle: 'Төлем өтпеді',
    failedBody: 'Картадан ештеңе шешілген жоқ. Қайталап көріңіз немесе басқа карта қолданыңыз.',
    retry: 'Қайта көру',
    timeoutTitle: 'Төлем әлі расталған жоқ',
    timeoutBody: 'Ақша шешілген болса, тариф бірнеше минут ішінде өзі қосылады. Бетті сәлден соң жаңартыңыз.',
    close: 'Жабу',
  },
  en: {
    chooseTitle: 'Payment method',
    chooseFor: (plan, amount, period) => `${plan} plan · ${amount} ₸ ${period === 'annual' ? 'per year' : 'per month'}`,
    kaspiTitle: 'Kaspi Pay',
    kaspiHint: 'QR code or a request in the app, payment shows up instantly',
    cardTitle: 'Bank card',
    cardHint: 'Visa, Mastercard and cards from any bank',
    cardSecure: 'You enter the card on the secure Freedom Pay page: we never receive your card details.',
    continueKaspi: 'Continue',
    payCard: amount => `Pay ${amount} ₸`,
    planBasic: 'Basic',
    planPro: 'Pro',
    autoLabel: 'Renew my subscription automatically',
    autoTerms: (amount, period) => `Every ${period === 'annual' ? 'year' : 'month'}, one day before your plan ends, we will charge ${amount} ₸ to this card. You can turn it off any time on the Plans page; the plan keeps running until the end of the paid period.`,
    redirecting: 'Taking you to payment…',
    perMonth: 'per month',
    perYear: 'per year',
    errors: {
      provider_error: 'The payment system is unavailable right now. Please try again in a few minutes.',
      rate_limited: 'Too many attempts. Please wait a minute.',
      downgrade_blocked: 'You already have the Pro plan: Basic on top of it is not needed.',
      card_unavailable: 'Card payment is not available yet.',
      default: 'Could not start the payment. Please try again.',
    },
    subTitle: 'Auto-renewal is on',
    subDetails: (plan, amount, period, pan) => `${plan} plan, ${amount} ₸ ${period === 'annual' ? 'per year' : 'per month'}${pan ? `, card ${pan}` : ''}`,
    subOff: 'Turn off',
    subOffConfirm: 'Turn off auto-renewal? The plan keeps running until the end of the paid period.',
    subOffYes: 'Yes, turn off',
    subOffKeep: 'Keep it',
    subOffDone: 'Auto-renewal is off',
    checking: 'Checking your payment…',
    paidTitle: 'Payment received',
    paidBody: plan => `Your ${plan} plan is active.`,
    paidAuto: pan => `Auto-renewal is on${pan ? `, card ${pan}` : ''}.`,
    autoNotStarted: 'Auto-renewal did not start: the bank did not confirm saving the card. Your plan is active; you can renew it manually.',
    goWork: 'Go to work',
    failedTitle: 'Payment failed',
    failedBody: 'Nothing was charged. Try again or use another card.',
    retry: 'Try again',
    timeoutTitle: 'Payment not confirmed yet',
    timeoutBody: 'If the money was charged, your plan will switch on by itself within a few minutes. Refresh the page a little later.',
    close: 'Close',
  },
}
