import { quarterStartLabel, type ToolLang, type ToolSeoCopy } from '@/lib/tools-i18n'

// Все тексты /tools/kp на трёх языках: и <head> (seo), и интерфейс.
// Русский seo — дословно прежний layout.tsx, чтобы не сбить уже набранную
// выдачу. Сам документ (generateKP) с 25.10.2026 печатается на языке страницы:
// ru, kk или en (решение основателя; остальные документы остаются русскими,
// см. docs/tools-i18n-pattern.md).

// Дата обнуления квартала словами живёт в общем tools-i18n (её же берут Счёт,
// АВР и накладная); реэкспорт — чтобы прежний импорт из './dict' не сломался.
export { quarterStartLabel }

export interface KpDict {
  seo: ToolSeoCopy
  h1: string
  intro: string
  /** Подпись поля «Язык документа»: КП печатается на ru, kk или en, по умолчанию - на языке страницы. */
  docLangLabel: string
  /** Пометка у варианта «Қазақша»: казахский текст документа ещё вычитывается основателем (KK_DOC_UNDER_REVIEW). */
  docLangReview: string
  fromTitle: string
  companyLabel: string
  companyPlaceholder: string
  binLabel: string
  binPlaceholder: string
  phoneLabel: string
  directorLabel: string
  directorPlaceholder: string
  addressLabel: string
  emailLabel: string
  marketingConsent: string
  privacyLink: string
  clientAddressLabel: string
  clientPhoneLabel: string
  clientEmailLabel: string
  offerTitle: string
  clientLabel: string
  clientPlaceholder: string
  /** БИН клиента необязателен: по нему подставляем название из реестра. */
  clientBinLabel: string
  errClientBin: string
  numberLabel: string
  dateLabel: string
  validLabel: string
  validHint: string
  vatLabel: string
  vatNo: string
  vat16: string
  vat0: string
  vat16Hint: string
  rowPlaceholder: (n: number) => string
  qtyPlaceholder: string
  pricePlaceholder: string
  removeRow: (n: number) => string
  addRow: string
  totalLabel: string
  vatIncluded: (amount: string, rate: number) => string
  noteLabel: string
  errCompany: string
  errBin: string
  errClient: string
  errNoRows: string
  errRowName: (n: number) => string
  errRowQty: (n: number) => string
  errTotal: string
  /** Браузер не дал открыть окно с КП — попытка не списана. */
  errPopup: string
  /** Счётчик КП не читается (503) — КП не создано и не списано. */
  errUnavailable: string
  generate: string
  remaining: (left: number, limit: number) => string
  limitTitle: (limit: number) => string
  /** Когда откроются новые бесплатные КП: iso — '2027-01-01'. */
  limitReset: (iso: string) => string
  limitBody: string
  limitButton: string
  /** Тот же блок для вошедшего (с 15.10.2026): вместо фразы о регистрации — «продолжите в кабинете». */
  limitBodySignedIn: string
  /** Тот же блок для вошедшего без Про (29.11.2026): рядом кнопка оплаты Про, без «продолжите в кабинете». */
  limitBodyUpgrade: string
  nextStep: string
  /** Ссылка на гайд dokumenty-ip-kazakhstan (en — русский гайд, подпись это говорит). */
  guideLink: string
  faqTitle: string
  faq: Array<{ q: string; a: string }>
}

export const kpDict: Record<ToolLang, KpDict> = {
  ru: {
    seo: {
      title: 'Образец коммерческого предложения (КП) для РК — скачать PDF',
      description:
        'Образец коммерческого предложения (КП) в Казахстане: позиции с ценами, срок действия, НДС, реквизиты. Скачайте PDF за минуту. 3 КП в квартал бесплатно.',
      keywords:
        'коммерческое предложение образец казахстан, коммерческое предложение образец скачать, кп скачать бесплатно, коммерческое предложение ип, как составить кп, коммерческое предложение на услуги образец',
      ogTitle: 'Коммерческое предложение онлайн — за минуту',
      ogDescription: 'Позиции с ценами, срок действия, НДС, реквизиты. PDF без регистрации.',
      ogImageAlt: 'КП онлайн — invoices.kz',
    },
    h1: 'Образец коммерческого предложения в Казахстане — заполнить и скачать бесплатно',
    intro:
      'Заполните позиции и цены — получите аккуратное КП с итоговой суммой и сроком действия и скачайте его в PDF. Без регистрации, 3 предложения в квартал.',
    docLangLabel: 'Язык документа',
    docLangReview: '(текст проверяется)',
    fromTitle: 'От кого',
    companyLabel: 'Название ИП / ТОО *',
    companyPlaceholder: 'ИП Иванов / ТОО «Ромашка»',
    binLabel: 'БИН / ИИН *',
    binPlaceholder: '12 цифр',
    phoneLabel: 'Контактный телефон',
    directorLabel: 'Руководитель',
    directorPlaceholder: 'для строки подписи',
    addressLabel: 'Адрес',
    emailLabel: 'Email',
    marketingConsent: 'Присылать мне советы и новости invoices.kz на этот email (отписаться можно в любом письме).',
    privacyLink: 'Политика конфиденциальности',
    clientAddressLabel: 'Адрес покупателя',
    clientPhoneLabel: 'Телефон покупателя',
    clientEmailLabel: 'Email покупателя',
    offerTitle: 'Предложение',
    clientLabel: 'Кому *',
    clientPlaceholder: 'ТОО «Клиент»',
    clientBinLabel: 'БИН / ИИН клиента (необязательно)',
    errClientBin: 'БИН/ИИН клиента — 12 цифр (или оставьте поле пустым)',
    numberLabel: 'Номер *',
    dateLabel: 'Дата *',
    validLabel: 'Действует до',
    validHint: 'Не указали — 30 дней',
    vatLabel: 'НДС',
    vatNo: 'Без НДС',
    vat16: 'С НДС 16%',
    vat0: 'НДС 0%',
    vat16Hint: 'Цены указывайте с НДС — сумма налога выделится в итоге КП.',
    rowPlaceholder: n => `Товар или услуга ${n}`,
    qtyPlaceholder: 'Кол-во',
    pricePlaceholder: 'Цена, ₸',
    removeRow: n => `Удалить позицию ${n}`,
    addRow: '+ Добавить товар / услугу',
    totalLabel: 'Итого',
    vatIncluded: (a, rate) => `в т.ч. НДС ${rate}%: ${a}`,
    noteLabel: 'Примечание (условия, сроки, доставка)',
    errCompany: 'Укажите название вашего ИП или ТОО',
    errBin: 'БИН/ИИН — 12 цифр',
    errClient: 'Укажите, кому адресовано предложение',
    errNoRows: 'Добавьте хотя бы одну позицию',
    errRowName: n => `Позиция ${n}: укажите название — без него она не попадёт в КП`,
    errRowQty: n => `Позиция ${n}: количество должно быть больше нуля`,
    errTotal: 'Сумма предложения должна быть больше нуля',
    errPopup: 'Браузер заблокировал окно с КП — разрешите всплывающие окна для invoices.kz и нажмите ещё раз. Эта попытка не засчитана.',
    errUnavailable: 'Сервис временно недоступен — попробуйте через минуту. КП не создано и не засчитано.',
    generate: 'Создать КП — откроется для печати и скачивания',
    remaining: (left, limit) => `Осталось ${left} из ${limit} бесплатных КП в этом квартале`,
    limitTitle: limit => `Все ${limit} бесплатных КП в этом квартале уже созданы`,
    limitReset: iso => `Новые бесплатные КП откроются ${quarterStartLabel('ru', iso)}.`,
    limitBody:
      'В кабинете invoices.kz на тарифе Про КП без ограничений и превращаются в счёт одним кликом, когда клиент согласился: реквизиты сохранены, номера считаются сами. Бесплатный лимит здесь считается по подключению к интернету. После регистрации 7 дней КП, АВР и накладные в кабинете бесплатно.',
    limitButton: 'Попробовать 7 дней бесплатно',
    limitBodySignedIn:
      'В кабинете invoices.kz на тарифе Про КП превращается в счёт одним кликом, когда клиент согласился: реквизиты сохранены, номера считаются сами, а оплату можно принять через Kaspi. Продолжите в кабинете invoices.kz.',
    limitBodyUpgrade:
      'На тарифе Про КП, АВР и накладные в кабинете без ограничений: КП становится счётом одним кликом, когда клиент согласился, реквизиты сохранены, номера считаются сами. Оплата тарифа через Kaspi.',
    nextStep: 'Клиент согласился? Выставить счёт →',
    guideLink: 'Счёт, АВР, накладная и КП: когда что нужно →',
    faqTitle: 'Коротко о КП',
    faq: [
      {
        q: 'Что указать в коммерческом предложении?',
        a: 'Кто предлагает (название, БИН/ИИН, контакты), кому и что именно — позиции с количеством и ценой, итоговую сумму, срок действия и условия: сроки, доставку, порядок оплаты. Этого достаточно, чтобы клиент сравнил предложения и принял решение.',
      },
      {
        q: 'КП с НДС или без?',
        a: 'Если вы плательщик НДС — выберите «С НДС 16%» и указывайте цены с налогом: сумма НДС выделится в итоге. Если нет — «Без НДС». НДС 0% — для операций, облагаемых по нулевой ставке, например экспорта товаров.',
      },
      {
        q: 'Нужны ли подпись и печать?',
        a: 'Для КП это не обязательно: это предложение, а не первичный документ. Строка для подписи руководителя в документе есть — её можно подписать после печати.',
      },
      {
        q: 'Клиент согласился — что дальше?',
        a: 'Выставить счёт на оплату, а после выполнения работ или отгрузки — оформить АВР или накладную. Счёт можно сделать здесь же, бесплатно.',
      },
      {
        q: 'Сколько КП можно создать бесплатно?',
        a: 'Три КП в квартал с одного подключения (IP-адреса), без регистрации. Счётчик обнуляется 1 января, 1 апреля, 1 июля и 1 октября. Название своей компании и клиента подставляется по БИН/ИИН кнопкой «Найти». Нужно чаще: в кабинете invoices.kz на тарифе Про КП без ограничений, сохраняются и превращаются в счёт одним кликом. Регистрация сама лимит не увеличивает.',
      },
    ],
  },

  kk: {
    seo: {
      title: 'Қазақстандағы коммерциялық ұсыныс үлгісі — PDF жүктеу',
      description:
        'Қазақстандағы коммерциялық ұсыныстың үлгісі: бағасы көрсетілген позициялар, қолданылу мерзімі, ҚҚС, деректемелер. PDF жүктеңіз — тоқсанына 3 ұсыныс тегін.',
      keywords:
        'коммерциялық ұсыныс үлгісі, коммерциялық ұсыныс жазу, коммерциялық ұсыныс қазақша, коммерциялық ұсыныс тегін, ЖК коммерциялық ұсыныс, қызмет көрсетуге коммерциялық ұсыныс үлгісі, КҰ жасау онлайн',
      ogTitle: 'Коммерциялық ұсыныс онлайн — бір минутта',
      ogDescription: 'Бағасы бар позициялар, мерзімі, ҚҚС, деректемелер. Тіркелусіз PDF.',
      ogImageAlt: 'Коммерциялық ұсыныс онлайн — invoices.kz',
    },
    h1: 'Қазақстандағы коммерциялық ұсыныс үлгісі — толтырып, тегін жүктеңіз',
    intro:
      'Позициялар мен бағаларды толтырыңыз — жалпы сомасы мен қолданылу мерзімі көрсетілген ұқыпты коммерциялық ұсыныс (КҰ) аласыз. Тіркелусіз, тоқсанына 3 ұсыныс.',
    docLangLabel: 'Құжат тілі',
    docLangReview: '(мәтін тексерілуде)',
    fromTitle: 'Кімнен',
    companyLabel: 'ЖК / ЖШС атауы *',
    companyPlaceholder: 'ЖК Серіков / «Шұғыла» ЖШС',
    binLabel: 'БСН / ЖСН *',
    binPlaceholder: '12 цифр',
    phoneLabel: 'Байланыс телефоны',
    directorLabel: 'Басшы',
    directorPlaceholder: 'қол қою жолы үшін',
    addressLabel: 'Мекенжай',
    emailLabel: 'Email',
    marketingConsent: 'Осы email-ге invoices.kz кеңестері мен жаңалықтарын жіберіп тұрыңыз (кез келген хаттан бас тартуға болады).',
    privacyLink: 'Құпиялылық саясаты',
    clientAddressLabel: 'Сатып алушының мекенжайы',
    clientPhoneLabel: 'Сатып алушының телефоны',
    clientEmailLabel: 'Сатып алушының email-і',
    offerTitle: 'Ұсыныс',
    clientLabel: 'Кімге *',
    clientPlaceholder: '«Клиент» ЖШС',
    clientBinLabel: 'Клиенттің БСН / ЖСН (міндетті емес)',
    errClientBin: 'Клиенттің БСН/ЖСН-і — 12 цифр (немесе өрісті бос қалдырыңыз)',
    numberLabel: 'Нөмірі *',
    dateLabel: 'Күні *',
    validLabel: 'Қай күнге дейін жарамды',
    validHint: 'Бос қалса — 30 күн',
    vatLabel: 'ҚҚС',
    vatNo: 'ҚҚС-сыз',
    vat16: 'ҚҚС 16% қоса алғанда',
    vat0: 'ҚҚС 0%',
    vat16Hint: 'Бағаларды ҚҚС-ты қоса жазыңыз — салық сомасы КҰ қорытындысында бөлек көрсетіледі.',
    rowPlaceholder: n => `Тауар немесе қызмет ${n}`,
    qtyPlaceholder: 'Саны',
    pricePlaceholder: 'Бағасы, ₸',
    removeRow: n => `${n}-позицияны жою`,
    addRow: '+ Тауар / қызмет қосу',
    totalLabel: 'Барлығы',
    vatIncluded: (a, rate) => `оның ішінде ҚҚС ${rate}%: ${a}`,
    noteLabel: 'Ескертпе (шарттар, мерзімдер, жеткізу)',
    errCompany: 'ЖК немесе ЖШС атауын көрсетіңіз',
    errBin: 'БСН/ЖСН — 12 цифр',
    errClient: 'Ұсыныс кімге арналғанын көрсетіңіз',
    errNoRows: 'Кемінде бір позиция қосыңыз',
    errRowName: n => `${n}-позиция: атауын жазыңыз — атауы жоқ позиция КҰ-ға кірмейді`,
    errRowQty: n => `${n}-позиция: саны нөлден көп болуы керек`,
    errTotal: 'Ұсыныс сомасы нөлден көп болуы керек',
    errPopup: 'Браузер КҰ терезесін бұғаттап тастады — invoices.kz үшін қалқымалы терезелерге рұқсат беріп, қайта басыңыз. Бұл әрекет есепке алынбады.',
    errUnavailable: 'Сервис уақытша қолжетімсіз — бір минуттан соң қайталап көріңіз. КҰ жасалған жоқ және есепке алынбады.',
    generate: 'КҰ жасау — басып шығаруға және жүктеп алуға ашылады',
    remaining: (left, limit) => `Осы тоқсанда қалған тегін КҰ: ${left} / ${limit}`,
    limitTitle: limit => `Осы тоқсандағы ${limit} тегін КҰ-ның бәрі жасалып қойды`,
    limitReset: iso => `Жаңа тегін КҰ ${quarterStartLabel('kk', iso)} ашылады.`,
    limitBody:
      'invoices.kz кабинетінде Про тарифінде КҰ шектеусіз, клиент келіскен соң бір басумен шотқа айналады: деректемелер сақталады, нөмірлер өзі қойылады, ал төлемді Kaspi арқылы қабылдауға болады. Мұндағы тегін шектеу интернетке қосылу бойынша есептеледі. Тіркелгеннен кейін 7 күн бойы кабинетте КҰ, ОЖА және жүкқұжаттар тегін.',
    limitButton: '7 күн тегін байқап көру',
    limitBodySignedIn:
      'invoices.kz кабинетінде Про тарифінде клиент келіскен соң КҰ бір басумен шотқа айналады: деректемелер сақталады, нөмірлер өзі қойылады, ал төлемді Kaspi арқылы қабылдауға болады. Жұмысты invoices.kz кабинетінде жалғастырыңыз.',
    // kk: уже вычитанный текст выше без последнего предложения «продолжите в кабинете».
    limitBodyUpgrade:
      'invoices.kz кабинетінде Про тарифінде КҰ шектеусіз, клиент келіскен соң бір басумен шотқа айналады: деректемелер сақталады, нөмірлер өзі қойылады, ал төлемді Kaspi арқылы қабылдауға болады.',
    nextStep: 'Клиент келісті ме? Шот жазу →',
    guideLink: 'Шот, ОЖА, жүкқұжат және КҰ: қашан қайсысы қажет →',
    faqTitle: 'КҰ туралы қысқаша',
    faq: [
      {
        q: 'Коммерциялық ұсынысқа не жазу керек?',
        a: 'Кім ұсынады (атауы, БСН/ЖСН, байланыс деректері), кімге және нақты не — саны мен бағасы көрсетілген позициялар, жалпы сома, қолданылу мерзімі және шарттар: мерзімдер, жеткізу, төлеу тәртібі. Клиент ұсыныстарды салыстырып, шешім қабылдауы үшін осы жеткілікті.',
      },
      {
        q: 'КҰ ҚҚС-пен бе, әлде ҚҚС-сыз ба?',
        a: 'ҚҚС төлеушісі болсаңыз — «ҚҚС 16% қоса алғанда» дегенді таңдап, бағаларды салықпен бірге жазыңыз: ҚҚС сомасы қорытындыда бөлек шығады. Төлеуші болмасаңыз — «ҚҚС-сыз». ҚҚС 0% — нөлдік мөлшерлеме қолданылатын операциялар үшін, мысалы, тауар экспорты.',
      },
      {
        q: 'Қол мен мөр қажет пе?',
        a: 'КҰ үшін міндетті емес: бұл бастапқы құжат емес, ұсыныс қана. Құжатта басшының қолына арналған жол бар — басып шығарған соң қол қоюға болады.',
      },
      {
        q: 'Клиент келісті — әрі қарай не істеймін?',
        a: 'Төлем шотын жазыңыз, ал жұмыс орындалған немесе тауар жөнелтілген соң Орындалған жұмыстар актісін (ОЖА) не жүкқұжатты ресімдеңіз. Шотты осы жерде тегін жасауға болады.',
      },
      {
        q: 'Қанша КҰ тегін жасауға болады?',
        a: 'Бір қосылымнан (IP-мекенжайдан) тоқсанына үш КҰ, тіркелусіз. Есептегіш 1 қаңтарда, 1 сәуірде, 1 шілдеде және 1 қазанда нөлденеді. Өз компанияңыздың және клиенттің атауы БСН/ЖСН бойынша «Табу» түймесімен қойылады. Жиірек керек болса: invoices.kz кабинетінде Про тарифінде КҰ-ны шектеусіз жасап, сақтауға және бір басумен шотқа айналдыруға болады. Тіркелудің өзі шектеуді көбейтпейді.',
      },
    ],
  },

  en: {
    seo: {
      title: 'Commercial Proposal Template for Kazakhstan — Free PDF',
      description:
        'Commercial proposal (quote) template for Kazakhstan: items with prices, validity date, VAT and your details. Ready PDF in a minute. 3 free per quarter.',
      keywords:
        'commercial proposal template kazakhstan, quotation template kazakhstan, free quote generator pdf, price quote kazakhstan tenge, business proposal kazakhstan, kommercheskoe predlozhenie template',
      ogTitle: 'Commercial proposal generator for Kazakhstan',
      ogDescription: 'Items with prices, validity date, VAT, business details. Free PDF, no sign-up.',
      ogImageAlt: 'Commercial proposal online — invoices.kz',
    },
    h1: 'Commercial proposal template for Kazakhstan — fill in and download free',
    intro:
      'Fill in items and prices to get a clean commercial proposal (quote) with a total and a validity date. No sign-up, 3 proposals per quarter.',
    docLangLabel: 'Document language',
    docLangReview: '(text is being proofread)',
    fromTitle: 'From',
    companyLabel: 'Your business name *',
    companyPlaceholder: 'As registered, e.g. ИП Ivanov / ТОО «Alpha»',
    binLabel: 'BIN / IIN *',
    binPlaceholder: '12 digits',
    phoneLabel: 'Contact phone',
    directorLabel: 'Director',
    directorPlaceholder: 'for the signature line',
    addressLabel: 'Address',
    emailLabel: 'Email',
    marketingConsent: 'Send me invoices.kz tips and news at this email (unsubscribe from any email).',
    privacyLink: 'Privacy policy',
    clientAddressLabel: 'Buyer address',
    clientPhoneLabel: 'Buyer phone',
    clientEmailLabel: 'Buyer email',
    offerTitle: 'Proposal',
    clientLabel: 'To (client) *',
    clientPlaceholder: 'e.g. ТОО «Client»',
    clientBinLabel: 'Client BIN / IIN (optional)',
    errClientBin: 'Client BIN/IIN must be 12 digits (or leave it empty)',
    numberLabel: 'Number *',
    dateLabel: 'Date *',
    validLabel: 'Valid until',
    validHint: 'Empty = 30 days',
    vatLabel: 'VAT',
    vatNo: 'No VAT',
    vat16: 'VAT 16% included',
    vat0: 'VAT 0%',
    vat16Hint: 'Enter prices including VAT — the tax amount is shown separately in the proposal total.',
    rowPlaceholder: n => `Item or service ${n}`,
    qtyPlaceholder: 'Qty',
    pricePlaceholder: 'Price, ₸',
    removeRow: n => `Remove item ${n}`,
    addRow: '+ Add product / service',
    totalLabel: 'Total',
    vatIncluded: (a, rate) => `incl. VAT ${rate}%: ${a}`,
    noteLabel: 'Note (terms, timelines, delivery)',
    errCompany: 'Enter your business name',
    errBin: 'BIN/IIN must be 12 digits',
    errClient: 'Enter who the proposal is addressed to',
    errNoRows: 'Add at least one item',
    errRowName: n => `Item ${n}: enter a name — items without one are left out of the proposal`,
    errRowQty: n => `Item ${n}: quantity must be greater than zero`,
    errTotal: 'The proposal total must be greater than zero',
    errPopup: 'Your browser blocked the proposal window — allow pop-ups for invoices.kz and click again. This attempt was not counted.',
    errUnavailable: 'The service is temporarily unavailable — try again in a minute. No proposal was created or counted.',
    generate: 'Create proposal — opens for printing and download',
    remaining: (left, limit) => `${left} of ${limit} free proposals left this quarter`,
    limitTitle: limit => `You've used all ${limit} free proposals for this quarter`,
    limitReset: iso => `New free proposals unlock on ${quarterStartLabel('en', iso)}.`,
    limitBody:
      'On the Pro plan in an invoices.kz account proposals are unlimited and become an invoice in one click once the client agrees: your details are saved and numbering is automatic. The free limit here is counted per internet connection. After signing up you get 7 days of quotes, acts and delivery notes in your account for free.',
    limitButton: 'Try 7 days free',
    limitBodySignedIn:
      'On the Pro plan in your invoices.kz account a proposal becomes an invoice in one click once the client agrees: your details are saved, numbering is automatic, and you can accept payment via Kaspi. Continue in your invoices.kz account.',
    limitBodyUpgrade:
      'On the Pro plan, proposals, acts and delivery notes are unlimited in your account: a proposal becomes an invoice in one click once the client agrees, your details are saved and numbering is automatic. You pay for the plan via Kaspi.',
    nextStep: 'Client agreed? Issue an invoice →',
    guideLink: 'Invoice, AVR, delivery note and proposal: which one when (in Russian) →',
    faqTitle: 'Commercial proposals in Kazakhstan: the basics',
    faq: [
      {
        q: 'What goes into a commercial proposal?',
        a: 'Who is offering (business name, BIN/IIN — the business or personal tax ID, contacts), to whom and what exactly — items with quantity and price — plus the total, how long the offer is valid and the terms: timelines, delivery, payment. That is enough for the client to compare offers and decide.',
      },
      {
        q: 'With or without VAT?',
        a: 'If you are registered for VAT, choose “VAT 16% included” and enter prices including tax — the VAT amount is shown separately in the total. If not, choose “No VAT”. VAT 0% is for zero-rated supplies such as exports of goods.',
      },
      {
        q: 'Does it need a signature and a stamp?',
        a: 'Not necessarily: a proposal is an offer, not a primary accounting document. The document has a signature line for the director that you can sign after printing.',
      },
      {
        q: 'The client agreed — what next?',
        a: 'Issue an invoice for payment, and once the work is done or the goods are shipped, a certificate of completed work (AVR) or a delivery note (form Z-2). You can create the invoice here for free.',
      },
      {
        q: 'How many proposals can I create for free?',
        a: 'Three per quarter from one connection (IP address), no sign-up. The counter resets on 1 January, 1 April, 1 July and 1 October. Your company name and the client name are filled in from the BIN/IIN with the Find button. Need more? On the Pro plan in your invoices.kz account proposals are unlimited, saved and turn into an invoice in one click. Signing up alone does not raise the limit.',
      },
    ],
  },
}
