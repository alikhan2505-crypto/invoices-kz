import { quarterStartLabel, toolUrl, TOOL_LOCALE, type ToolLang, type ToolSeoCopy } from '@/lib/tools-i18n'

// Все тексты /tools/schet на трёх языках: и <head> (seo), и интерфейс.
// Русский — дословно прежний текст страницы (metadata из старого layout.tsx),
// чтобы не сбить уже набранную выдачу. Сам счёт (generateInvoicePDF) остаётся
// русским на всех языках — см. docs/tools-i18n-pattern.md.
// Суммы приходят сюда уже отформатированными (formatTenge).

export interface SchetFaqItem {
  q: string
  a: string
}

export interface SchetDict {
  seo: ToolSeoCopy
  h1: string
  intro: (limit: number) => string
  /** Одна строка о том, что бланк счёта выходит на русском. На ru — пусто. */
  docLangNote: string
  supplierTitle: string
  companyLabel: string
  companyPlaceholder: string
  binLabel: string
  binPlaceholder: string
  bankLabel: string
  bankPlaceholder: string
  otherBank: string
  otherBankNameLabel: string
  otherBankBikLabel: string
  otherBankBikPlaceholder: string
  iikLabel: string
  iikPlaceholder: string
  kbeLabel: string
  /** Подпись под полем КБе: что поставить и «проверьте по банку». */
  kbeHint: string
  kbeHintManual: string
  /** Добавляется к подписи, когда КБе подставлен по названию, а не введён вручную. */
  kbeAuto: string
  directorLabel: string
  directorPlaceholder: string
  addressLabel: string
  /** Email продавца для рассылки — в документ НЕ печатается (только /api/tools/lead). */
  emailLabel: string
  marketingConsent: string
  privacyLink: string
  clientTitle: string
  clientNameLabel: string
  clientBinLabel: string
  /** «Не уверены в контрагенте? …» + ссылка + хвост после неё. */
  checkHint: string
  checkLink: string
  checkAfter: string
  invoiceTitle: string
  numberLabel: string
  dateLabel: string
  dueDateLabel: string
  vatLabel: string
  vatOptions: { no_vat: string; vat_16: string; vat_0: string }
  /** Код назначения платежа (КНП): подпись и подсказка «проверьте код» (решение основателя 28.12.2026). */
  knpLabel: string
  knpHint: string
  itemPlaceholder: (n: number) => string
  qtyPlaceholder: string
  pricePlaceholder: string
  itemAria: (n: number) => string
  qtyAria: (n: number) => string
  priceAria: (n: number) => string
  removeRow: (n: number) => string
  addRow: string
  total: (amount: string) => string
  vatIncluded: (amount: string, rate: number) => string
  noteLabel: string
  errors: {
    company: string
    bin: string
    bank: string
    iik: string
    client: string
    clientBin: string
    noRows: string
    rowName: (n: number) => string
    rowQty: (n: number) => string
    rowPrice: (n: number) => string
    zero: string
    popup: string
    /** Сервер лимита недоступен — документ не создан и не засчитан. */
    unavailable: string
    failed: string
  }
  limitTitle: (limit: number) => string
  /** Когда откроются новые бесплатные документы: начало следующего квартала словами. */
  limitReset: (iso: string) => string
  limitBody: string
  limitButton: string
  /** Тот же блок для вошедшего (с 15.10.2026): вместо фразы о регистрации — «продолжите в кабинете». */
  limitBodySignedIn: string
  generate: string
  remaining: (left: number, limit: number) => string
  guideLink: string
  faqTitle: string
  faq: SchetFaqItem[]
}

export const schetDict: Record<ToolLang, SchetDict> = {
  ru: {
    seo: {
      title: 'Образец и бланк счёта на оплату для Казахстана — скачать PDF',
      description:
        'Образец счёта на оплату для ИП и ТОО в Казахстане: заполните реквизиты и скачайте PDF за минуту. НДС 16%, сумма прописью. 3 счёта в квартал бесплатно.',
      keywords:
        'счет на оплату образец казахстан, счет на оплату скачать, выставить счет онлайн бесплатно, счет на оплату ип образец, счет на оплату тоо, создать счет на оплату, счет с ндс 16 казахстан',
      ogTitle: 'Счёт на оплату онлайн — бесплатно за минуту',
      ogDescription: 'Реквизиты, БИН, банк из справочника, НДС 16% или без, сумма прописью. PDF без регистрации.',
      ogImageAlt: 'Счёт на оплату онлайн — invoices.kz',
    },
    h1: 'Образец счёта на оплату для Казахстана — заполнить и скачать бесплатно',
    intro: n =>
      `Заполните реквизиты — получите готовый счёт по форме, принятой в Казахстане: с БИК из справочника банков, суммой прописью и НДС, если нужен, и скачайте его в PDF. Без регистрации, ${n} счёта в квартал.`,
    docLangNote: '',
    supplierTitle: 'Поставщик — вы',
    companyLabel: 'Название ИП / ТОО *',
    companyPlaceholder: 'ИП Иванов / ТОО «Ромашка»',
    binLabel: 'БИН / ИИН *',
    binPlaceholder: '12 цифр',
    bankLabel: 'Банк *',
    bankPlaceholder: 'Выберите банк',
    otherBank: 'Другой банк…',
    otherBankNameLabel: 'Название банка *',
    otherBankBikLabel: 'БИК *',
    otherBankBikPlaceholder: '8 символов',
    iikLabel: 'ИИК (счёт KZ…) *',
    iikPlaceholder: 'KZ…',
    kbeLabel: 'КБе',
    kbeHint: '19 — для ИП и физлиц, 17 — для ТОО. Проверьте по реквизитам вашего банка.',
    kbeHintManual: 'Для АО и других форм КБе зависит от сектора экономики — укажите его по реквизитам вашего банка.',
    kbeAuto: 'Подставлено автоматически.',
    directorLabel: 'Руководитель',
    directorPlaceholder: 'для строки подписи',
    addressLabel: 'Адрес',
    emailLabel: 'Ваш email (необязательно)',
    marketingConsent: 'Присылать мне советы и новости invoices.kz на этот email (отписаться можно в любом письме).',
    privacyLink: 'Политика конфиденциальности',
    clientTitle: 'Клиент — кому счёт',
    clientNameLabel: 'Название клиента *',
    clientBinLabel: 'БИН / ИИН клиента *',
    checkHint: 'Не уверены в контрагенте? Проверьте его бесплатно: ',
    checkLink: 'проверка по БИН',
    checkAfter: '.',
    invoiceTitle: 'Счёт',
    numberLabel: 'Номер *',
    dateLabel: 'Дата *',
    dueDateLabel: 'Оплатить до',
    vatLabel: 'НДС',
    vatOptions: { no_vat: 'Без НДС', vat_16: 'С НДС 16%', vat_0: 'НДС 0%' },
    knpLabel: 'Код назначения платежа (КНП)',
    knpHint: 'Проверьте код: товары 710; бухгалтерия, консультации, дизайн 859; IT 851; стройка 821; 890, если услуга не подходит под другие коды.',
    itemPlaceholder: n => `Товар или услуга ${n}`,
    qtyPlaceholder: 'Кол-во',
    pricePlaceholder: 'Цена, ₸',
    itemAria: n => `Наименование, позиция ${n}`,
    qtyAria: n => `Количество, позиция ${n}`,
    priceAria: n => `Цена, позиция ${n}`,
    removeRow: n => `Удалить позицию ${n}`,
    addRow: '+ Добавить товар / услугу',
    total: s => `Итого: ${s}`,
    vatIncluded: (s, rate) => `в т.ч. НДС ${rate}%: ${s}`,
    noteLabel: 'Примечание (попадёт в счёт)',
    errors: {
      company: 'Укажите название вашего ИП или ТОО',
      bin: 'БИН/ИИН поставщика — 12 цифр',
      bank: 'Выберите банк (или заполните название и 8-значный БИК)',
      iik: 'ИИК — 20 символов, начинается с KZ',
      client: 'Укажите название клиента',
      clientBin: 'БИН/ИИН клиента — 12 цифр',
      noRows: 'Добавьте хотя бы одну позицию',
      rowName: n => `Укажите наименование в позиции ${n}`,
      rowQty: n => `Позиция ${n}: укажите количество`,
      rowPrice: n => `Позиция ${n}: укажите цену`,
      zero: 'Сумма счёта должна быть больше нуля',
      popup: 'Браузер заблокировал окно со счётом — разрешите всплывающие окна для invoices.kz и нажмите ещё раз. Попытка не списана.',
      unavailable: 'Сервис временно недоступен — попробуйте через минуту. Счёт не создан и не засчитан.',
      failed: 'Не удалось сформировать счёт — попробуйте ещё раз.',
    },
    limitTitle: n => `Все ${n} бесплатных счёта в этом квартале уже созданы`,
    limitReset: iso => `Новые бесплатные счета откроются ${quarterStartLabel('ru', iso)}.`,
    limitBody:
      'В кабинете invoices.kz реквизиты сохраняются один раз, номера считаются сами, видно, когда клиент открыл счёт, а оплату можно принять через Kaspi. Регистрация бесплатная, по ссылке на почту.',
    limitButton: 'Зарегистрироваться бесплатно',
    limitBodySignedIn:
      'В кабинете invoices.kz реквизиты сохраняются один раз, номера считаются сами, видно, когда клиент открыл счёт, а оплату можно принять через Kaspi. Счета есть и на бесплатном тарифе — 3 в месяц. Продолжите в кабинете invoices.kz.',
    generate: 'Создать счёт — откроется для печати и скачивания',
    remaining: (left, n) => `Осталось ${left} из ${n} бесплатных счетов в этом квартале · в счёте будет строка «Создано на invoices.kz»`,
    guideLink: 'Что обязательно должно быть в счёте →',
    faqTitle: 'Частые вопросы',
    faq: [
      {
        q: 'Какие реквизиты обязательны в счёте на оплату?',
        a: 'Название и БИН/ИИН поставщика, банк, ИИК и БИК, код КБе, название и БИН/ИИН клиента, номер и дата счёта, список товаров или услуг и итоговая сумма. Ошибка в банке или БИК — и клиент просто не сможет отправить платёж, поэтому банк здесь выбирается из справочника.',
      },
      {
        q: 'Счёт на оплату и ЭСФ — это одно и то же?',
        a: 'Нет. Счёт на оплату говорит клиенту, куда и сколько платить, — в налоговую он не отправляется. ЭСФ — электронный счёт-фактура в системе ИС ЭСФ, налоговый документ. А факт выполнения работ или услуг подтверждает акт выполненных работ (АВР).',
      },
      {
        q: 'Как считается НДС 16%?',
        a: 'Цены вводятся уже с НДС. Сумма НДС выделяется из итога: итог × 16 / 116 — так же, как в самом счёте. Ставка 16% действует с 1 января 2026 года. Если вы не плательщик НДС, выберите «Без НДС».',
      },
      {
        q: 'Куда сохраняются мои данные?',
        a: 'Реквизиты и позиции хранятся только в вашем браузере — чтобы не заполнять их заново для следующего счёта. Сам счёт формируется на этом устройстве и на наш сервер не отправляется. Из того, что вы вводите, на сервер уходит только БИН/ИИН (если нажать «Найти») и ваш email — если вы его указали и оставили галочку согласия на рассылку: тогда мы присылаем советы и новости invoices.kz, отписаться можно в любом письме. Лимит — 3 счёта в квартал с одного подключения (IP-адреса) — считает сервер: адрес в открытом виде не хранится — только его хэш. Счётчик обнуляется 1 января, 1 апреля, 1 июля и 1 октября.',
      },
    ],
  },

  kk: {
    seo: {
      title: 'Қазақстандағы төлем шотының үлгісі — PDF жүктеу',
      description:
        'Қазақстандағы ЖК және ЖШС үшін төлем шотының үлгісі: деректемелерді толтырып, бір минутта PDF жүктеңіз. ҚҚС 16%, сомасы жазбаша — тоқсанына 3 шот тегін.',
      keywords:
        'төлем шоты үлгісі, төлемге шот үлгісі, төлем шоты онлайн, шот жазу тегін, жк төлем шоты, жшс төлем шоты, төлем шотын жасау, төлем шоты pdf жүктеу, ққс 16 шот',
      ogTitle: 'Төлем шоты онлайн — бір минутта, тегін',
      ogDescription: 'Деректемелер, БСН, банк анықтамалықтан, ҚҚС 16% немесе ҚҚС-сыз, сомасы жазбаша. Тіркелусіз PDF.',
      ogImageAlt: 'Төлем шоты онлайн — invoices.kz',
    },
    h1: 'Қазақстандағы төлем шотының үлгісі — толтырып, тегін жүктеңіз',
    intro: n =>
      `Деректемелерді толтырыңыз — Қазақстанда қабылданған нысандағы дайын шот аласыз: БСК банктер анықтамалығынан алынады, сомасы жазбаша көрсетіледі, қажет болса ҚҚС-пен. Тіркелусіз, тоқсанына ${n} шот.`,
    docLangNote: 'Шот бланкісі орыс тілінде шығады — бухгалтерия мен банк қабылдайтын үйреншікті нысан.',
    supplierTitle: 'Жеткізуші — сіз',
    companyLabel: 'ЖК / ЖШС атауы *',
    companyPlaceholder: 'ЖК Сейітов / «Жұлдыз» ЖШС',
    binLabel: 'БСН / ЖСН *',
    binPlaceholder: '12 цифр',
    bankLabel: 'Банк *',
    bankPlaceholder: 'Банкті таңдаңыз',
    otherBank: 'Басқа банк…',
    otherBankNameLabel: 'Банктің атауы *',
    otherBankBikLabel: 'БСК *',
    otherBankBikPlaceholder: '8 таңба',
    iikLabel: 'ЖСК (KZ… банктік шот) *',
    iikPlaceholder: 'KZ…',
    kbeLabel: 'КБе',
    kbeHint: '19 — ЖК мен жеке тұлғалар үшін, 17 — ЖШС үшін. Өз банкіңіздің деректемелері бойынша тексеріңіз.',
    kbeHintManual: 'АҚ және өзге нысандар үшін КБе экономика секторына байланысты — оны банкіңіздің деректемелерінен көрсетіңіз.',
    kbeAuto: 'Автоматты түрде қойылды.',
    directorLabel: 'Басшы',
    directorPlaceholder: 'қол қою жолы үшін',
    addressLabel: 'Мекенжай',
    emailLabel: 'Сіздің email (міндетті емес)',
    marketingConsent: 'Осы email-ге invoices.kz кеңестері мен жаңалықтарын жіберіп тұрыңыз (кез келген хаттан бас тартуға болады).',
    privacyLink: 'Құпиялылық саясаты',
    clientTitle: 'Клиент — шот кімге',
    clientNameLabel: 'Клиенттің атауы *',
    clientBinLabel: 'Клиенттің БСН / ЖСН *',
    checkHint: 'Контрагентке күмәніңіз бар ма? Оны тегін тексеріңіз: ',
    checkLink: 'БСН бойынша тексеру',
    checkAfter: '.',
    invoiceTitle: 'Шот',
    numberLabel: 'Нөмірі *',
    dateLabel: 'Күні *',
    dueDateLabel: 'Төлеу мерзімі',
    vatLabel: 'ҚҚС',
    vatOptions: { no_vat: 'ҚҚС-сыз', vat_16: 'ҚҚС 16% қоса алғанда', vat_0: 'ҚҚС 0%' },
    // kk вычитан основателем 28.12.2026.
    knpLabel: 'Төлем мақсатының коды (ТМК)',
    knpHint: 'Кодты тексеріңіз: тауарлар — 710; бухгалтерлік, консультациялық және дизайн қызметтері — 859; IT қызметтері — 851; құрылыс қызметтері — 821; басқа кодтарға сәйкес келмейтін қызметтер — 890.',
    itemPlaceholder: n => `Тауар немесе қызмет ${n}`,
    qtyPlaceholder: 'Саны',
    pricePlaceholder: 'Бағасы, ₸',
    itemAria: n => `${n}-позицияның атауы`,
    qtyAria: n => `${n}-позицияның саны`,
    priceAria: n => `${n}-позицияның бағасы`,
    removeRow: n => `${n}-позицияны өшіру`,
    addRow: '+ Тауар / қызмет қосу',
    total: s => `Барлығы: ${s}`,
    vatIncluded: (s, rate) => `оның ішінде ҚҚС ${rate}%: ${s}`,
    noteLabel: 'Ескертпе (шотқа жазылады)',
    errors: {
      company: 'ЖК немесе ЖШС атауын көрсетіңіз',
      bin: 'Жеткізушінің БСН/ЖСН-і — 12 цифр',
      bank: 'Банкті таңдаңыз (немесе банк атауын және 8 таңбалы БСК-ны толтырыңыз)',
      iik: 'ЖСК — 20 таңба, KZ әріптерінен басталады',
      client: 'Клиенттің атауын көрсетіңіз',
      clientBin: 'Клиенттің БСН/ЖСН-і — 12 цифр',
      noRows: 'Кемінде бір позиция қосыңыз',
      rowName: n => `${n}-позицияның атауын көрсетіңіз`,
      rowQty: n => `${n}-позиция: санын көрсетіңіз`,
      rowPrice: n => `${n}-позиция: бағасын көрсетіңіз`,
      zero: 'Шот сомасы нөлден көп болуы керек',
      popup: 'Браузер шот терезесін бұғаттап тастады — invoices.kz үшін қалқымалы терезелерге рұқсат беріп, қайта басыңыз. Бұл әрекет есепке алынбады.',
      unavailable: 'Сервис уақытша қолжетімсіз — бір минуттан соң қайталап көріңіз. Шот жасалған жоқ және есепке алынбады.',
      failed: 'Шотты жасау мүмкін болмады — қайталап көріңіз.',
    },
    limitTitle: n => `Осы тоқсандағы ${n} тегін шоттың бәрі жасалып қойды`,
    limitReset: iso => `Жаңа тегін шоттар ${quarterStartLabel('kk', iso)} ашылады.`,
    limitBody:
      'invoices.kz кабинетінде деректемелер бір рет сақталады, нөмірлер өздігінен қойылады, клиенттің шотты қашан ашқаны көрінеді, ал төлемді Kaspi арқылы қабылдауға болады. Тіркелу тегін, поштаға келген сілтеме арқылы.',
    limitButton: 'Тегін тіркелу',
    limitBodySignedIn:
      'invoices.kz кабинетінде деректемелер бір рет сақталады, нөмірлер өздігінен қойылады, клиенттің шотты қашан ашқаны көрінеді, ал төлемді Kaspi арқылы қабылдауға болады. Шот тегін тарифте де бар — айына 3. Жұмысты invoices.kz кабинетінде жалғастырыңыз.',
    generate: 'Шот жасау — басып шығаруға және жүктеуге ашылады',
    remaining: (left, n) => `Осы тоқсанда қалған тегін шот: ${left} / ${n} · шоттың төменгі жағында invoices.kz белгісі бар жол болады`,
    guideLink: 'Шотта міндетті түрде не болуы керек →',
    faqTitle: 'Жиі қойылатын сұрақтар',
    faq: [
      {
        q: 'Төлем шотында қандай деректемелер міндетті?',
        a: 'Жеткізушінің атауы мен БСН/ЖСН-і, банкі, ЖСК және БСК, КБе коды, клиенттің атауы мен БСН/ЖСН-і, шоттың нөмірі мен күні, тауарлар немесе қызметтер тізімі және жалпы сома. Банк немесе БСК қате болса, клиент төлемді жібере алмайды — сондықтан мұнда банк анықтамалықтан таңдалады.',
      },
      {
        q: 'Төлем шоты мен ЭШФ — бір құжат па?',
        a: 'Жоқ. Төлем шоты клиентке қайда және қанша төлеу керегін көрсетеді — ол салық органына жіберілмейді. ЭШФ — ЭШФ ақпараттық жүйесіндегі электрондық шот-фактура, яғни салық құжаты. Ал жұмыстың немесе қызметтің орындалғанын Орындалған жұмыстар (көрсетілген қызметтер) актісі (ОЖА) растайды.',
      },
      {
        q: 'ҚҚС 16% қалай есептеледі?',
        a: 'Бағалар ҚҚС-ты қоса алғанда енгізіледі. ҚҚС сомасы жалпы сомадан бөлініп шығарылады: сома × 16 / 116 — шоттың өзіндегідей. 16% мөлшерлеме 2026 жылғы 1 қаңтардан бастап қолданылады. ҚҚС төлеушісі болмасаңыз, «ҚҚС-сыз» дегенді таңдаңыз.',
      },
      {
        q: 'Деректерім қайда сақталады?',
        a: 'Деректемелер мен позициялар тек сіздің браузеріңізде сақталады — келесі шот үшін қайта толтырмау үшін. Шот осы құрылғыда жасалады және біздің серверге жіберілмейді. Сіз енгізген деректерден серверге тек БСН/ЖСН («Табу» батырмасын басқанда) және сіздің email жіберіледі — егер оны көрсетіп, таратылымға келісім белгісін қалдырсаңыз: сонда біз invoices.kz кеңестері мен жаңалықтарын жібереміз, кез келген хаттан бас тартуға болады. Шектеуді — бір қосылымнан (IP-мекенжайдан) тоқсанына 3 шот — сервер санайды: мекенжай ашық түрде сақталмайды — оның орнына хэші сақталады. Есептегіш 1 қаңтарда, 1 сәуірде, 1 шілдеде және 1 қазанда нөлденеді.',
      },
    ],
  },

  en: {
    seo: {
      title: 'Kazakhstan Invoice Template — Download Free PDF',
      description:
        'Kazakhstan invoice template for sole proprietors and LLPs: fill in your details, get a PDF in a minute. 16% VAT, total in words. 3 free per quarter.',
      keywords:
        'kazakhstan invoice template, invoice generator kazakhstan, kazakhstan invoice for payment, invoice for payment template kazakhstan, schet na oplatu, kazakhstan invoice pdf free, kazakhstan vat 16 invoice, llp invoice kazakhstan, sole proprietor invoice kazakhstan',
      ogTitle: 'Kazakhstan invoice for payment — free, in a minute',
      ogDescription: 'Your details, BIN, bank from the directory, 16% VAT or none, amount in words. PDF without sign-up.',
      ogImageAlt: 'Kazakhstan invoice generator — invoices.kz',
    },
    h1: 'Kazakhstan invoice template — fill in and download free',
    intro: n =>
      `Fill in your details — BIN/IIN (business or individual identification number), bank and account — to get a ready invoice on the standard Kazakhstan form: the bank code (BIC) comes from the bank directory, the amount is written out in words, VAT is added if you need it. No sign-up, ${n} invoices per quarter.`,
    docLangNote: 'The invoice is generated in Russian — the standard form that accountants and banks in Kazakhstan accept.',
    supplierTitle: 'Supplier — you',
    companyLabel: 'Sole proprietor (IE) / LLP name *',
    companyPlaceholder: 'IE Ivanov / Romashka LLP',
    binLabel: 'BIN / IIN *',
    binPlaceholder: '12 digits',
    bankLabel: 'Bank *',
    bankPlaceholder: 'Choose a bank',
    otherBank: 'Other bank…',
    otherBankNameLabel: 'Bank name *',
    otherBankBikLabel: 'BIC *',
    otherBankBikPlaceholder: '8 characters',
    iikLabel: 'Account, IIK / IBAN (KZ…) *',
    iikPlaceholder: 'KZ…',
    kbeLabel: 'Kbe (beneficiary code)',
    kbeHint: '19 is for sole proprietors (IP) and individuals, 17 is for LLPs (TOO). Check it against your bank’s details.',
    kbeHintManual: 'For joint-stock companies and other forms the code depends on the economic sector — enter it from your bank’s details.',
    kbeAuto: 'Filled in automatically.',
    directorLabel: 'Director',
    directorPlaceholder: 'for the signature line',
    addressLabel: 'Address',
    emailLabel: 'Your email (optional)',
    marketingConsent: 'Send me invoices.kz tips and news at this email (unsubscribe from any email).',
    privacyLink: 'Privacy policy',
    clientTitle: 'Client — who the invoice is for',
    clientNameLabel: 'Client name *',
    clientBinLabel: 'Client BIN / IIN *',
    checkHint: 'Not sure about this counterparty? Check it for free: ',
    checkLink: 'BIN check',
    checkAfter: '.',
    invoiceTitle: 'Invoice',
    numberLabel: 'Number *',
    dateLabel: 'Date *',
    dueDateLabel: 'Due date',
    vatLabel: 'VAT',
    vatOptions: { no_vat: 'No VAT', vat_16: 'VAT 16% included', vat_0: 'VAT 0%' },
    knpLabel: 'Payment purpose code (KNP)',
    knpHint: 'Check the code: goods 710; accounting, consulting, design 859; IT 851; construction 821; 890 if the service fits no other code.',
    itemPlaceholder: n => `Product or service ${n}`,
    qtyPlaceholder: 'Qty',
    pricePlaceholder: 'Price, ₸',
    itemAria: n => `Item ${n} name`,
    qtyAria: n => `Quantity, item ${n}`,
    priceAria: n => `Price, item ${n}`,
    removeRow: n => `Remove item ${n}`,
    addRow: '+ Add product / service',
    total: s => `Total: ${s}`,
    vatIncluded: (s, rate) => `incl. VAT ${rate}%: ${s}`,
    noteLabel: 'Note (printed on the invoice)',
    errors: {
      company: 'Enter the name of your sole proprietorship or LLP',
      bin: 'Supplier BIN/IIN must be 12 digits',
      bank: 'Choose a bank (or enter its name and 8-character BIC)',
      iik: 'The IIK account number is 20 characters and starts with KZ',
      client: 'Enter the client name',
      clientBin: 'Client BIN/IIN must be 12 digits',
      noRows: 'Add at least one item',
      rowName: n => `Enter the name of item ${n}`,
      rowQty: n => `Item ${n}: enter a quantity`,
      rowPrice: n => `Item ${n}: enter a price`,
      zero: 'The invoice total must be greater than zero',
      popup: 'Your browser blocked the invoice window — allow pop-ups for invoices.kz and click again. This attempt was not counted.',
      unavailable: 'The service is temporarily unavailable — try again in a minute. No invoice was created or counted.',
      failed: 'Could not build the invoice — please try again.',
    },
    limitTitle: n => `You've used all ${n} free invoices for this quarter`,
    limitReset: iso => `New free invoices unlock on ${quarterStartLabel('en', iso)}.`,
    limitBody:
      'In an invoices.kz account your details are saved once, numbering is automatic, you can see when the client opened the invoice, and you can accept payment via Kaspi. Sign-up is free, with an email link.',
    limitButton: 'Sign up for free',
    limitBodySignedIn:
      'In your invoices.kz account your details are saved once, numbering is automatic, you can see when the client opened the invoice, and you can accept payment via Kaspi. Invoices are on the free plan too — 3 a month. Continue in your invoices.kz account.',
    generate: 'Create the invoice — opens for printing and download',
    remaining: (left, n) => `${left} of ${n} free invoices left this quarter · the invoice carries a small invoices.kz footer line`,
    guideLink: 'What an invoice must include (in Russian) →',
    faqTitle: 'FAQ',
    faq: [
      {
        q: 'What details must a Kazakhstan invoice for payment include?',
        a: 'The supplier’s name and BIN/IIN, bank, IIK (account number) and BIC, the Kbe beneficiary code, the client’s name and BIN/IIN, the invoice number and date, the list of goods or services and the total. A wrong bank or BIC means the client simply cannot send the payment, which is why the bank is picked from a directory here.',
      },
      {
        q: 'Is an invoice for payment the same as an e-invoice (ESF)?',
        a: 'No. An invoice for payment tells the client where and how much to pay — it is not filed with the tax authority. The ESF is an electronic VAT invoice in the state e-invoicing system, a tax document. Completion of works or services is confirmed by a separate certificate of completed works (AVR).',
      },
      {
        q: 'How is 16% VAT calculated?',
        a: 'Prices are entered VAT-inclusive. VAT is extracted from the total as total × 16 / 116 — exactly as in the invoice itself. The 16% rate applies from 1 January 2026. If you are not registered for VAT, choose “No VAT”.',
      },
      {
        q: 'Where is my data stored?',
        a: 'Your details and items stay only in your browser, so you don’t have to retype them for the next invoice. The invoice itself is built on this device and is not sent to our server. Of what you type, only the BIN/IIN (when you click “Find”) and your email are sent to the server — the email only if you entered it and left the newsletter consent box ticked, so we can send you invoices.kz tips and news; you can unsubscribe from any email. The limit — 3 invoices per quarter per connection (IP address) — is counted on our server: the address is not stored in plain form, only a hash of it. The counter resets on 1 January, 1 April, 1 July and 1 October.',
      },
    ],
  },
}

/**
 * schema.org FAQPage для языковой версии /tools/schet — те же вопросы, что
 * видны на странице (блок FAQ в SchetTool), на языке адреса. Строка уже
 * экранирована от '</script>' — вставлять через dangerouslySetInnerHTML как есть.
 */
export function schetFaqJsonLd(lang: ToolLang): string {
  const t = schetDict[lang]
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${toolUrl('schet', lang)}#faq`,
    inLanguage: TOOL_LOCALE[lang],
    mainEntity: t.faq.map(item => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  }
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
