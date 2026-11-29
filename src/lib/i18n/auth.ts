type AccountType = 'ИП' | 'ТОО' | 'Физлицо'

export interface AuthContent {
  // login/page.tsx
  loginSubtitle: string
  noAccountHint: string
  /** Ссылка из письма устарела или уже использована (callback вернул на /login?link=expired). */
  linkExpiredNotice: string
  /** Страница кабинета выбросила на /login: вход устарел, после входа вернём туда, где человек был (?session=expired). */
  sessionExpiredNotice: string
  passkeyLoginButton: string
  /** Слишком частые попытки входа по Face ID / Touch ID (ответ 429). */
  passkeyTooManyError: string
  googleSignInButton: string
  /** Встроенный браузер (Instagram, Facebook): Google такой вход не принимает, ведём на почту. */
  inAppBrowserNotice: string
  facebookSignInButton: string
  /** Вход через WhatsApp (whatsapp_login.sql): кнопка, подсказка после нажатия, страница /auth/wa. kk вычитан основателем 16.11.2026, en ждёт вычитки. */
  whatsappSignInButton: string
  whatsappWaitingHint: string
  whatsappOpenAgain: string
  whatsappStartError: string
  whatsappLinkLoading: string
  whatsappLinkInvalid: string
  whatsappBackToLogin: string
  orEmailDivider: string
  emailLabel: string
  emailPlaceholder: string
  emailRequiredError: string
  invalidEmailError: string
  invalidEmailMessage: string
  /** Supabase отказал: ссылку на эту почту запрашивали меньше N секунд назад. */
  waitSecondsMessage: (seconds: number) => string
  captchaRequiredError: string
  errorPrefix: (message: string) => string
  sendingButton: string
  sendLinkButton: string
  checkEmailTitle: string
  undeliverableEmailAlert: string
  spamHint: string
  /** «Открыть Gmail» на экране «проверьте почту» (03.11.2026). */
  openMailButton: (provider: string) => string
  /** Подсказка про опечатку в адресе до отправки письма. */
  didYouMeanBefore: string
  /** Хвост фразы после адреса (у казахского глагол стоит в конце); у ru пусто. Адрес выделяется на странице отдельно. */
  didYouMeanAfter: string
  useFixButton: string
  keepMineButton: string
  /** Вход по коду из письма (включается LOGIN_CODE_ENABLED в src/app/login/page.tsx). */
  codeLabel: string
  codeButton: string
  codeChecking: string
  codeInvalid: string
  codeHint: string
  resendLinkButton: string
  resentNote: string
  linkSentPrefix: string
  changeEmailButton: string

  // onboarding/page.tsx
  companyNameRequiredError: string
  binRequiredError: string
  onboardingSubtitle: string
  stepCompanyLabel: string
  stepBankLabel: string
  stepSignatureLabel: string
  step1Title: string
  step1Subtitle: string
  referralBonusNotice: string
  promoCodeNoticePrefix: string
  promoCodeNoticeSuffix: string
  returningUserBanner: string
  accountTypeLabel: string
  accountTypeName: (type: AccountType) => string
  companyNameFieldLabel: (type: AccountType) => string
  companyNamePlaceholder: (type: AccountType) => string
  binIinLabel: string
  binIinPlaceholder: string
  notificationEmailLabel: string
  notificationEmailPlaceholder: string
  savingButton: string
  nextButton: string
  step2Title: string
  step2Subtitle: string
  bankNameLabel: string
  bankNamePlaceholder: string
  iikLabel: string
  iikPlaceholder: string
  bikLabel: string
  bikPlaceholder: string
  kbeLabel: string
  kbePlaceholder: string
  skipButton: string
  step3Title: string
  step3Subtitle: string
  signatureItemTitle: string
  signatureItemDesc: string
  stampItemTitle: string
  stampItemDesc: string
  trialActivatedMessage: string
  proFeaturesUnlockedMessage: string
  addSignatureButton: string
  skipToAppButton: string

  // auth/callback/page.tsx
  loggingInMessage: string
}

export const authDict: Record<'ru' | 'kk' | 'en', AuthContent> = {
  ru: {
    loginSubtitle: 'Вход и регистрация — одно и то же',
    noAccountHint: 'Аккаунта ещё нет? Просто введите почту — мы создадим его сами, пароль придумывать не нужно.',
    sessionExpiredNotice: 'Вход устарел. Войдите снова, и мы вернём вас в Kaspi Bot.',
    linkExpiredNotice: 'Ссылка для входа устарела или уже использована (почтовые программы иногда открывают её сами). Введите почту ещё раз, мы пришлём новую.',
    passkeyLoginButton: 'Войти по Face ID / Touch ID',
    passkeyTooManyError: 'Слишком много попыток входа. Подождите минуту и попробуйте снова.',
    googleSignInButton: 'Войти через Google',
    inAppBrowserNotice: 'В браузере Instagram вход через Google не работает. Введите почту ниже: мы пришлём ссылку и код.',
    facebookSignInButton: 'Войти через Facebook',
    whatsappSignInButton: 'Войти через WhatsApp',
    whatsappWaitingHint: 'Откройте WhatsApp и отправьте готовое сообщение: в ответ придёт ссылка для входа.',
    whatsappOpenAgain: 'Открыть WhatsApp снова',
    whatsappStartError: 'Не удалось начать вход через WhatsApp. Попробуйте ещё раз или войдите по почте.',
    whatsappLinkLoading: 'Входим…',
    whatsappLinkInvalid: 'Ссылка устарела или уже использована. Вернитесь на страницу входа и начните заново.',
    whatsappBackToLogin: 'На страницу входа',
    orEmailDivider: 'или через email',
    emailLabel: 'Email',
    emailPlaceholder: 'example@mail.kz',
    emailRequiredError: 'Введите email адрес',
    invalidEmailError: 'Введите корректный email адрес',
    invalidEmailMessage: 'Некорректный email',
    waitSecondsMessage: n => {
      const d = n % 10, h = n % 100
      const word = d === 1 && h !== 11 ? 'секунду' : d >= 2 && d <= 4 && (h < 12 || h > 14) ? 'секунды' : 'секунд'
      return `Подождите ${n} ${word} и нажмите ещё раз.`
    },
    captchaRequiredError: 'Подождите секунду: идёт проверка, что вы не робот. Если внизу формы появилась галочка «Подтвердите, что вы человек», отметьте её. Если проверка не проходит, обновите страницу.',
    errorPrefix: (message: string) => `Ошибка: ${message}`,
    sendingButton: 'Отправка...',
    sendLinkButton: 'Получить ссылку для входа',
    checkEmailTitle: 'Проверьте почту!',
    undeliverableEmailAlert: 'На этот адрес письма не доставляются — почтовый сервис отклонил их. Проверьте, нет ли опечатки в адресе, или войдите с другого.',
    spamHint: 'Письмо приходит за минуту. Если его нет — загляните в «Спам».',
    openMailButton: (provider) => `Открыть ${provider}`,
    didYouMeanBefore: 'Проверьте адрес: возможно, вы имели в виду',
    didYouMeanAfter: '?',
    useFixButton: 'Да, исправить',
    keepMineButton: 'Нет, отправить так',
    codeLabel: 'Код из письма',
    codeButton: 'Войти по коду',
    codeChecking: 'Проверяем',
    codeInvalid: 'Код не подошёл или устарел. Проверьте цифры или запросите письмо ещё раз.',
    codeHint: 'Письмо открылось в другом приложении? Введите код из него здесь.',
    resendLinkButton: 'Отправить ещё раз',
    resentNote: 'Отправили повторно',
    linkSentPrefix: 'Мы отправили ссылку для входа на',
    changeEmailButton: 'Изменить email',

    companyNameRequiredError: 'Введите название',
    binRequiredError: 'Введите БИН/ИИН',
    onboardingSubtitle: 'Настройка займёт 2 минуты',
    stepCompanyLabel: 'Компания',
    stepBankLabel: 'Банк',
    stepSignatureLabel: 'Подпись',
    step1Title: 'Данные компании',
    step1Subtitle: 'Они появятся на всех ваших счетах',
    referralBonusNotice: '🎁 Реферальный бонус будет начислен',
    promoCodeNoticePrefix: '🎁 Промокод',
    promoCodeNoticeSuffix: 'будет применён',
    returningUserBanner: '👋 С возвращением! Рады видеть вас снова.',
    accountTypeLabel: 'Тип аккаунта',
    accountTypeName: (type: AccountType) => type,
    companyNameFieldLabel: (type: AccountType) =>
      type === 'ТОО' ? 'Название ТОО' : type === 'ИП' ? 'Название ИП' : 'ФИО',
    companyNamePlaceholder: (type: AccountType) =>
      type === 'ТОО' ? 'ТОО «Пример»' : type === 'ИП' ? 'ИП Смагулов А.К.' : 'Смагулов Алихан',
    binIinLabel: 'БИН / ИИН',
    binIinPlaceholder: '123456789012',
    notificationEmailLabel: 'Email для уведомлений',
    notificationEmailPlaceholder: 'email@example.kz',
    savingButton: 'Сохраняем...',
    nextButton: 'Далее →',
    step2Title: 'Банковские реквизиты',
    step2Subtitle: 'Нужны для PDF счетов. Можно добавить позже.',
    bankNameLabel: 'Название банка',
    bankNamePlaceholder: 'АО "Kaspi Bank"',
    iikLabel: 'ИИК (номер счёта)',
    iikPlaceholder: 'KZ...',
    bikLabel: 'БИК',
    bikPlaceholder: 'CASPKZKA',
    kbeLabel: 'КБе',
    kbePlaceholder: '19',
    skipButton: 'Пропустить',
    step3Title: 'Подпись и печать',
    step3Subtitle: 'Появятся на всех документах автоматически',
    signatureItemTitle: 'Подпись',
    signatureItemDesc: 'Нарисуйте или загрузите фото подписи',
    stampItemTitle: 'Печать',
    stampItemDesc: 'Загрузите фото печати компании',
    trialActivatedMessage: '7 дней бесплатно активированы!',
    proFeaturesUnlockedMessage: 'Возможности тарифа Базовый открыты',
    addSignatureButton: '✍️ Добавить подпись',
    skipToAppButton: 'Пропустить — перейти в приложение',

    loggingInMessage: 'Входим в систему...',
  },
  kk: {
    loginSubtitle: 'Кіру мен тіркелу — бір нәрсе',
    noAccountHint: 'Аккаунтыңыз жоқ па? Поштаңызды енгізіңіз — біз оны өзіміз жасаймыз, құпия сөз ойлап табудың қажеті жоқ.',
    sessionExpiredNotice: 'Кіру мерзімі өтті. Қайта кіріңіз, біз сізді Kaspi Bot-қа қайтарамыз.',
    linkExpiredNotice: 'Кіру сілтемесінің мерзімі өтіп кеткен немесе ол бұрын қолданылған (пошта бағдарламалары кейде оны өздері ашып қояды). Поштаңызды қайта енгізіңіз, жаңасын жібереміз.',
    passkeyLoginButton: 'Face ID / Touch ID арқылы кіру',
    passkeyTooManyError: 'Кіру әрекеттері тым көп. Бір минут күтіп, қайталап көріңіз.',
    googleSignInButton: 'Google арқылы кіру',
    inAppBrowserNotice: 'Instagram браузерінде Google арқылы кіру жұмыс істемейді. Төменге поштаңызды енгізіңіз: біз сілтеме мен код жібереміз.',
    facebookSignInButton: 'Facebook арқылы кіру',
    whatsappSignInButton: 'WhatsApp арқылы кіру',
    whatsappWaitingHint: 'WhatsApp-ты ашып, дайын хабарламаны жіберіңіз: жауап ретінде кіру сілтемесі келеді.',
    whatsappOpenAgain: 'WhatsApp-ты қайта ашу',
    whatsappStartError: 'WhatsApp арқылы кіруді бастау мүмкін болмады. Қайталап көріңіз немесе пошта арқылы кіріңіз.',
    whatsappLinkLoading: 'Кіріп жатырмыз…',
    whatsappLinkInvalid: 'Сілтеменің мерзімі өтті немесе ол бұрын қолданылған. Кіру бетіне оралып, қайта бастаңыз.',
    whatsappBackToLogin: 'Кіру бетіне',
    orEmailDivider: 'немесе email арқылы',
    emailLabel: 'Email',
    emailPlaceholder: 'example@mail.kz',
    emailRequiredError: 'Email мекенжайын енгізіңіз',
    invalidEmailError: 'Дұрыс email мекенжайын енгізіңіз',
    invalidEmailMessage: 'Email мекенжайы дұрыс емес',
    waitSecondsMessage: n => `${n} секунд күтіп, қайта басыңыз.`,
    captchaRequiredError: 'Бір секунд күтіңіз: сіздің робот емес екеніңіз тексерілуде. Форманың астында «Адам екеніңізді растаңыз» құсбелгісі шықса, оны белгілеңіз. Өтпесе, бетті жаңартыңыз.',
    errorPrefix: (message: string) => `Қате: ${message}`,
    sendingButton: 'Жіберілуде...',
    sendLinkButton: 'Кіру сілтемесін алу',
    checkEmailTitle: 'Поштаңызды тексеріңіз!',
    undeliverableEmailAlert: 'Бұл мекенжайға хаттар жеткізілмейді — пошта қызметі оларды қабылдамады. Мекенжайда қате жоқ па, тексеріңіз немесе басқасымен кіріңіз.',
    spamHint: 'Хат бір минутта келеді. Келмесе — «Спам» бумасын қараңыз.',
    openMailButton: (provider) => `${provider} ашу`,
    didYouMeanBefore: 'Мекенжайды тексеріңіз: мүмкін,',
    didYouMeanAfter: 'дегенді білдірген шығарсыз',
    useFixButton: 'Иә, түзету',
    keepMineButton: 'Жоқ, солай жіберу',
    codeLabel: 'Хаттағы код',
    codeButton: 'Кодпен кіру',
    codeChecking: 'Тексерілуде',
    codeInvalid: 'Код сәйкес келмеді немесе ескірді. Сандарды тексеріңіз немесе хатты қайта сұраңыз.',
    codeHint: 'Хат басқа қолданбада ашылды ма? Хаттағы кодты осы жерге енгізіңіз.',
    resendLinkButton: 'Қайта жіберу',
    resentNote: 'Қайта жіберілді',
    linkSentPrefix: 'Кіру сілтемесін мына поштаға жібердік:',
    changeEmailButton: 'Email-ды өзгерту',

    companyNameRequiredError: 'Атауын енгізіңіз',
    binRequiredError: 'БСН/ЖСН енгізіңіз',
    onboardingSubtitle: 'Баптау 2 минут алады',
    stepCompanyLabel: 'Компания',
    stepBankLabel: 'Банк',
    stepSignatureLabel: 'Қолтаңба',
    step1Title: 'Компания деректері',
    step1Subtitle: 'Олар барлық шоттарыңызда көрсетіледі',
    referralBonusNotice: '🎁 Реферал бонусы есептеледі',
    promoCodeNoticePrefix: '🎁',
    promoCodeNoticeSuffix: 'промокоды қолданылады',
    returningUserBanner: '👋 Қайта оралғаныңызға қуаныштымыз!',
    accountTypeLabel: 'Аккаунт түрі',
    accountTypeName: (type: AccountType) =>
      type === 'ИП' ? 'ЖК' : type === 'ТОО' ? 'ЖШС' : 'Жеке тұлға',
    companyNameFieldLabel: (type: AccountType) =>
      type === 'ТОО' ? 'ЖШС атауы' : type === 'ИП' ? 'ЖК атауы' : 'Аты-жөні',
    companyNamePlaceholder: (type: AccountType) =>
      type === 'ТОО' ? 'ЖШС «Мысал»' : type === 'ИП' ? 'ЖК Смағұлов А.Қ.' : 'Смағұлов Алихан',
    binIinLabel: 'БСН / ЖСН',
    binIinPlaceholder: '123456789012',
    notificationEmailLabel: 'Хабарламалар үшін email',
    notificationEmailPlaceholder: 'email@example.kz',
    savingButton: 'Сақталуда...',
    nextButton: 'Келесі →',
    step2Title: 'Банк деректемелері',
    step2Subtitle: 'PDF шоттар үшін қажет. Кейінірек қосуға болады.',
    bankNameLabel: 'Банк атауы',
    bankNamePlaceholder: 'АО "Kaspi Bank"',
    iikLabel: 'ЖСК (шот нөмірі)',
    iikPlaceholder: 'KZ...',
    bikLabel: 'БСК',
    bikPlaceholder: 'CASPKZKA',
    kbeLabel: 'КБЕ',
    kbePlaceholder: '19',
    skipButton: 'Өткізіп жіберу',
    step3Title: 'Қолтаңба мен мөр',
    step3Subtitle: 'Барлық құжаттарда автоматты түрде пайда болады',
    signatureItemTitle: 'Қолтаңба',
    signatureItemDesc: 'Қолтаңбаның суретін салыңыз немесе жүктеңіз',
    stampItemTitle: 'Мөр',
    stampItemDesc: 'Компания мөрінің фотосын жүктеңіз',
    trialActivatedMessage: '7 күн тегін кезең іске қосылды!',
    proFeaturesUnlockedMessage: 'Базалық тариф мүмкіндіктері ашық',
    addSignatureButton: '✍️ Қолтаңба қосу',
    skipToAppButton: 'Өткізіп жіберу — қосымшаға өту',

    loggingInMessage: 'Жүйеге кіру...',
  },
  en: {
    loginSubtitle: 'Signing in and signing up are the same thing',
    noAccountHint: 'No account yet? Just enter your email — we create one for you, and there is no password to invent.',
    sessionExpiredNotice: 'Your sign-in expired. Sign in again and we will take you back to Kaspi Bot.',
    linkExpiredNotice: 'That sign-in link has expired or was already used (mail apps sometimes open links on their own). Enter your email again and we will send a new one.',
    passkeyLoginButton: 'Sign in with Face ID / Touch ID',
    passkeyTooManyError: 'Too many sign-in attempts. Wait a minute and try again.',
    googleSignInButton: 'Sign in with Google',
    inAppBrowserNotice: 'Google sign-in does not work inside the Instagram browser. Enter your email below: we will send a link and a code.',
    facebookSignInButton: 'Sign in with Facebook',
    whatsappSignInButton: 'Sign in with WhatsApp',
    whatsappWaitingHint: 'Open WhatsApp and send the prepared message. We will reply with a sign-in link.',
    whatsappOpenAgain: 'Open WhatsApp again',
    whatsappStartError: 'Could not start WhatsApp sign-in. Try again or use email.',
    whatsappLinkLoading: 'Signing you in…',
    whatsappLinkInvalid: 'This link has expired or was already used. Go back to the sign-in page and start again.',
    whatsappBackToLogin: 'Back to sign-in',
    orEmailDivider: 'or with email',
    emailLabel: 'Email',
    emailPlaceholder: 'example@mail.kz',
    emailRequiredError: 'Enter your email address',
    invalidEmailError: 'Enter a valid email address',
    invalidEmailMessage: 'Invalid email',
    waitSecondsMessage: n => `Please wait ${n} ${n === 1 ? 'second' : 'seconds'} and try again.`,
    captchaRequiredError: 'One second: checking that you are not a robot. If a checkbox appears at the bottom of the form, tick it. If the check does not pass, reload the page.',
    errorPrefix: (message: string) => `Error: ${message}`,
    sendingButton: 'Sending...',
    sendLinkButton: 'Get sign-in link',
    checkEmailTitle: 'Check your inbox!',
    undeliverableEmailAlert: 'Mail to this address is not being delivered — the provider rejected it. Check the address for a typo, or sign in with another one.',
    spamHint: 'The letter arrives within a minute. If it has not, check your spam folder.',
    openMailButton: (provider) => `Open ${provider}`,
    didYouMeanBefore: 'Check the address: did you mean',
    didYouMeanAfter: '?',
    useFixButton: 'Yes, fix it',
    keepMineButton: 'No, send as typed',
    codeLabel: 'Code from the email',
    codeButton: 'Sign in with the code',
    codeChecking: 'Checking',
    codeInvalid: 'The code did not match or has expired. Check the digits or request the email again.',
    codeHint: 'Did the email open in another app? Enter the code from it here.',
    resendLinkButton: 'Send it again',
    resentNote: 'Sent again',
    linkSentPrefix: 'We sent a sign-in link to:',
    changeEmailButton: 'Change email',

    companyNameRequiredError: 'Enter a name',
    binRequiredError: 'Enter your BIN/IIN',
    onboardingSubtitle: 'Setup takes 2 minutes',
    stepCompanyLabel: 'Company',
    stepBankLabel: 'Bank',
    stepSignatureLabel: 'Signature',
    step1Title: 'Company details',
    step1Subtitle: 'These will appear on all your invoices',
    referralBonusNotice: '🎁 A referral bonus will be credited',
    promoCodeNoticePrefix: '🎁 Promo code',
    promoCodeNoticeSuffix: 'will be applied',
    returningUserBanner: '👋 Welcome back! Great to see you again.',
    accountTypeLabel: 'Account type',
    accountTypeName: (type: AccountType) =>
      type === 'ИП' ? 'Sole proprietor' : type === 'ТОО' ? 'LLP' : 'Individual',
    companyNameFieldLabel: (type: AccountType) =>
      type === 'ТОО' ? 'LLP name' : type === 'ИП' ? 'Sole proprietor name' : 'Full name',
    companyNamePlaceholder: (type: AccountType) =>
      type === 'ТОО' ? 'LLP "Example"' : type === 'ИП' ? 'Sole Proprietor Smagulov A.K.' : 'Smagulov Alikhan',
    binIinLabel: 'BIN / IIN',
    binIinPlaceholder: '123456789012',
    notificationEmailLabel: 'Notification email',
    notificationEmailPlaceholder: 'email@example.kz',
    savingButton: 'Saving...',
    nextButton: 'Next →',
    step2Title: 'Bank details',
    step2Subtitle: 'Needed for PDF invoices. You can add these later.',
    bankNameLabel: 'Bank name',
    bankNamePlaceholder: 'JSC "Kaspi Bank"',
    iikLabel: 'IIK (account number)',
    iikPlaceholder: 'KZ...',
    bikLabel: 'BIK',
    bikPlaceholder: 'CASPKZKA',
    kbeLabel: 'KBe',
    kbePlaceholder: '19',
    skipButton: 'Skip',
    step3Title: 'Signature and stamp',
    step3Subtitle: 'These will appear automatically on all documents',
    signatureItemTitle: 'Signature',
    signatureItemDesc: 'Draw or upload a photo of your signature',
    stampItemTitle: 'Stamp',
    stampItemDesc: 'Upload a photo of your company stamp',
    trialActivatedMessage: '7 days free trial activated!',
    proFeaturesUnlockedMessage: 'Basic plan features unlocked',
    addSignatureButton: '✍️ Add signature',
    skipToAppButton: 'Skip — go to the app',

    loggingInMessage: 'Signing in...',
  },
}
