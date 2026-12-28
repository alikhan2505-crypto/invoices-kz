import { ruPlural } from '@/lib/invoiceLimit'
import { KNP_OPTIONS, type KnpOption } from './knpOptions'

interface StatusChangeOption { status: string; label: string }

export interface InvoiceFlowContent {
  // shared
  errorPrefix: (message: string) => string
  genericErrorLabel: string
  loadingLabel: string
  cancelButton: string
  clientDataHeader: string
  companyNameLabel: string
  companyNamePlaceholder: string
  binIinLabel: string
  binLookupSearching: string
  binLookupCheckButton: string
  binLookupVatYes: (since: string | null) => string
  binLookupVatNo: string
  binLookupUnreliable: string
  /** Причины из списка неблагонадёжных КГД (бездействующий, банкрот, недействительная регистрация). */
  binLookupUnreliableReason: (reasons: string) => string
  /** Реестр должников Минюста (открытые данные): только факт и число записей. */
  binLookupEnforcement: (records: string, active: string) => string
  binLookupEnforcementSource: string
  /** Реабилитационная процедура (список КГД): показывается только когда числится в списке. since = дата или null. */
  binLookupRehabilitation: (since: string | null) => string
  /** Налоговый режим из КГД, например «Упрощённая декларация с 01.01.2026». */
  binLookupRegime: (regime: string) => string
  binLookupRegimeSince: (date: string) => string
  binLookupRegimeUntil: (date: string) => string
  binLookupLiquidating: string
  binLookupTaxDebt: (amount: string) => string
  binLookupNoTaxDebt: string
  binLookupRegisteredAt: (date: string) => string
  binLookupActivity: (activity: string) => string
  binLookupDirector: (director: string) => string
  binLookupChecking: string
  binLookupSourceKgd: string
  binLookupNotFound: string
  binLookupSource: string
  binLookupFound: (name: string, status: string | null) => string
  binIinPlaceholder: string
  emailLabel: string
  emailPlaceholder: string
  buyerPhoneLabel: string
  addressPlaceholder: string
  contractDateLabel: string
  contractDatePlaceholder: string
  dueDateLabel: string
  servicesHeader: string
  addButton: string
  serviceToggleLabel: string
  productToggleLabel: string
  serviceNamePlaceholder: string
  codeLabel: string
  codePlaceholder: string
  qtyLabel: string
  qtyPlaceholder: string
  unitLabel: string
  priceLabel: string
  pricePlaceholder: string
  perLineTotal: (amount: string) => string
  amountWithoutVatLabel: string
  vat16Label: string
  vat0Label: string
  vat0Amount: string
  noVatLabel: string
  noVatDash: string
  amountDueLabel: string
  noteHeader: string
  enterClientNameAlert: string
  previewFromLabel: string
  previewToLabel: string

  // dashboard
  newInvoiceTitle: string
  newInvoiceSubtitle: string
  statsInvoicesLabel: string
  statsPaidLabel: string
  statsIncomeLabel: string
  freePlanTitle: string
  // left = сколько счетов ещё можно создать в этом месяце (null — счётчик
  // ещё не загружен), limit = лимит Free (getActivePlan().invoiceLimit).
  freePlanSubtitle: (left: number | null, limit: number) => string
  freePlanUpsell: string
  freeLimitReachedHint: (date: string) => string
  ratesButton: string
  trialPlanTitle: string
  trialDaysLeftLabel: (days: number, invoicesLeft: number) => string
  buyButton: string
  expiringPlanTitle: string
  daysLeftLabel: (days: number) => string
  extendButton: string
  onboardingTitle: string
  onboardingStep1Title: string
  onboardingStep1Desc: string
  onboardingStep1Btn: string
  onboardingStep2Title: string
  onboardingStep2Desc: string
  onboardingStep2Btn: string
  onboardingStep3Title: string
  onboardingStep3Desc: string
  onboardingStep3Btn: string
  onboardingStep4Title: string
  onboardingStep4Desc: string
  quickClientPickLabel: string
  binLabel: (bin: string) => string
  knpLabel: string
  knpOptions: KnpOption[]
  /** Пустой пункт списка, когда в счёте и товары, и услуги, а код ещё не выбран. */
  knpPlaceholder: string
  /** Подсказка под списком, когда подставлен 890 (только услуги). */
  knpHintServices: string
  /** Подсказка, когда в счёте и товары, и услуги. */
  knpHintMixed: string
  /** Правка счёта: сохранённого кода (849) нет в списке. */
  knpHintStoredUnlisted: (code: string) => string
  /** Правка счёта: код не записан, печатается printed. */
  knpHintStoredMissing: (printed: string) => string
  /** Сообщение при создании счёта, если код не выбран. */
  knpChooseAlert: string
  addressLabelDashboard: string
  buyerPhonePlaceholderDashboard: string
  contractNumberLabelDashboard: string
  contractNumberPlaceholderDashboard: string
  fromDirectoryButton: string
  servicePickerTitle: string
  fillCompanyDetailsFirstAlert: string
  draftKeptNote: string
  draftRestoredNotice: string
  draftRestoredClearButton: string
  signInAlert: string
  noConnectionAlert: string
  bankDetailsNeededConfirm: string
  enterClientBinAlert: string
  clientBinMalformedAlert: string
  addAtLeastOneServiceAlert: string
  specifyPriceForAllServicesAlert: string
  recentInvoiceConfirm: string
  planLimitFreeMessage: (limit: number) => string
  planLimitTrialMessage: (limit: number) => string
  planLimitBasicMessage: (limit: number) => string
  creatingButton: string
  createButton: string
  saveClientModalTitle: string
  saveClientPrompt: (name: string) => string
  skipButton: string
  saveButtonLabel: string
  bankPickerTitle: string
  mainBankBadge: string
  addBankAccountLabel: string
  vatHintAriaLabel: string
  vatHintText: string
  vatHintLink: string
  kaspiCashierHintText: string
  kaspiLinkWhoCanPay: string
  kaspiCashierHintLink: string
  noContractLabel: string
  noContractValue: string

  // invoice detail
  statusLabelPaid: string
  statusLabelSent: string
  statusLabelOverdue: string
  statusLabelDraft: string
  statusLabelViewed: string
  statusChangeOptions: StatusChangeOption[]
  invoiceNotFoundLabel: string
  invoiceHeaderTitle: (number: string) => string
  noClientLabel: string
  whatsappButtonLabel: string
  linkButtonLabel: string
  pdfButtonLabel: string
  emailUpgradeMessage: string
  servicesAndGoodsHeader: string
  serviceTypeBadge: (type: string) => string
  totalLabel: string
  bankDetailsHeader: string
  bankNameFieldLabel: string
  iikFieldLabel: string
  bikFieldLabel: string
  kbeFieldLabel: string
  historyHeader: string
  noEntriesLabel: string
  changeStatusHeader: string
  editButtonLabel: string
  duplicateButtonLabel: string
  repeatInvoiceButtonLabel: string
  kpDocLabel: string
  avrDocLabel: string
  nakladnayaDocLabel: string
  proLockedLabel: string
  proBadge: string
  basicBadge: string
  unavailableLabel: string
  noServicesInInvoiceLabel: string
  noProductsInInvoiceLabel: string
  savedToArchiveLabel: (count: number) => string
  kpValidUntilPrompt: string
  avrContractNumberPrompt: string
  avrContractDatePrompt: string
  templateNamePrompt: string
  templateSavedAlert: string
  saveAsTemplateLabel: string
  remindPaymentButtonLabel: string
  recurringEnabledLabel: string
  recurringMonthlyLabel: string
  recurringUntilPrompt: string
  recurringDisabledAlert: string
  invalidDateFormatAlert: string
  clientNoEmailAlert: string
  recurringEnabledUntilMessage: (until: string) => string
  cancelInvoiceButtonLabel: string
  cancelInvoiceConfirm: string
  upgradeNeededTitle: string
  goToPlansButton: string
  sendInvoiceEmailModalTitle: string
  changeEmailIfNeededSubtitle: string
  recipientEmailLabel: string
  sendingButtonLabel: string
  sendButtonLabel: string
  documentFormatModalTitle: string
  chooseDownloadVariantSubtitle: string
  withSignatureButtonLabel: string
  basicPlusBadge: string
  withoutSignatureButtonLabel: string
  pdfSignUpgradeMessage: string
  ecpSectionLabel: string
  ecpProUpgradeMessage: string
  ecpLapsedText: string
  linkCopiedMessage: (link: string) => string
  tokenNotFoundAlert: string
  enterEmailAddressAlert: string
  emailSentMessage: (email: string) => string
  whatsappShareMessage: (invoiceNumber: string, amount: string, link: string) => string
  reminderMessage: (clientName: string, invoiceNumber: string, amount: string, link: string) => string

  // invoice edit
  editInvoiceHeaderTitle: string
  addressLabelEdit: string
  buyerPhonePlaceholderEdit: string
  contractHeader: string
  contractNumberLabelEdit: string
  contractNumberPlaceholderEdit: string
  notePlaceholder: string
  paymentDueNote: (date: string) => string
  enterBinIinAlert: string
  fillAllServicesAlert: string
  savingButtonLabel: string
  saveChangesButton: string

  // /create: readiness indicator, registry check mark, success card (15.10.2026)
  readinessAriaLabel: string
  readinessClient: string
  readinessItems: string
  readinessReady: string
  readinessStepDone: string
  readinessStepTodo: string
  binVerifiedLabel: string
  createdTitle: (invoiceNumber: string) => string
  createdSubtitle: string
  createdDownloadPdf: string
  createdSendWhatsApp: string
  createdCopyLink: string
  createdLinkCopied: string
  createdOpenInvoice: string
  createdCreateAnother: string
}

export const invoiceFlowDict: Record<'ru' | 'kk' | 'en', InvoiceFlowContent> = {
  ru: {
    errorPrefix: (message: string) => `Ошибка: ${message}`,
    genericErrorLabel: 'Ошибка',
    loadingLabel: 'Загрузка...',
    cancelButton: 'Отмена',
    clientDataHeader: 'Данные клиента',
    companyNameLabel: 'Название компании / ИП *',
    companyNamePlaceholder: 'ТОО «Пример»',
    binIinLabel: 'БИН/ИИН *',
    binLookupSearching: 'Ищем в реестре…',
    binLookupCheckButton: 'Проверить',
    binLookupNotFound: 'В реестре юридических лиц не найдено — скорее всего это ИП. Заполните поля вручную.',
    binLookupSource: 'Данные: реестр юридических лиц, портал открытых данных data.egov.kz',
    binLookupSourceKgd: 'Данные: сервис «Поиск налогоплательщика», КГД МФ РК',
    binLookupVatYes: (since: string | null) => since ? `Плательщик НДС с ${since}` : 'Плательщик НДС',
    binLookupVatNo: 'Не плательщик НДС',
    binLookupUnreliable: '⚠️ Числится в списке неблагонадёжных налогоплательщиков КГД',
    binLookupUnreliableReason: (reasons: string) => `Причина в списке КГД: ${reasons}`,
    binLookupEnforcement: (records: string, active: string) => `В реестре должников Минюста (открытые данные) есть записи об исполнительных производствах: ${records}, из них без даты окончания: ${active}`,
    binLookupEnforcementSource: 'Источник: данные Минюста РК, data.egov.kz',
    binLookupRehabilitation: (since: string | null) => `Числится в списке КГД с реабилитационной процедурой${since ? ` (с ${since})` : ''}`,
    binLookupRegime: (regime: string) => `Налоговый режим: ${regime}`,
    binLookupRegimeSince: (date: string) => `с ${date}`,
    binLookupRegimeUntil: (date: string) => `по ${date}`,
    binLookupLiquidating: '⚠️ Находится на стадии ликвидации по данным КГД',
    binLookupTaxDebt: (amount: string) => `⚠️ Налоговая задолженность по данным КГД: ${amount} ₸`,
    binLookupNoTaxDebt: 'Налоговой задолженности нет',
    binLookupRegisteredAt: (date: string) => `Зарегистрирован ${date}`,
    binLookupActivity: (activity: string) => `Вид деятельности: ${activity}`,
    binLookupDirector: (director: string) => `Руководитель: ${director}`,
    binLookupChecking: 'Проверяем по данным КГД…',
    binLookupFound: (name: string, status: string | null) => status ? `${name} · ${status}` : name,
    binIinPlaceholder: '123456789012',
    emailLabel: 'Email',
    emailPlaceholder: 'client@mail.kz',
    buyerPhoneLabel: 'Телефон покупателя',
    addressPlaceholder: 'г. Алматы, ул. Абая 1',
    contractDateLabel: 'Дата договора',
    contractDatePlaceholder: '01.01.2026',
    dueDateLabel: 'Срок оплаты',
    servicesHeader: 'Услуги / Товары',
    addButton: '+ Добавить товар / услугу',
    serviceToggleLabel: '📋 Услуга / Работа',
    productToggleLabel: '📦 Товар',
    serviceNamePlaceholder: 'Название услуги / товара',
    codeLabel: 'Код',
    codePlaceholder: '001',
    qtyLabel: 'Кол-во',
    qtyPlaceholder: '0',
    unitLabel: 'Ед.',
    priceLabel: 'Цена ₸',
    pricePlaceholder: '0',
    perLineTotal: (amount: string) => `Итого: ${amount} ₸`,
    amountWithoutVatLabel: 'Сумма без НДС',
    vat16Label: 'НДС 16%',
    vat0Label: 'НДС 0%',
    vat0Amount: '0 ₸',
    noVatLabel: 'Без НДС',
    noVatDash: '—',
    amountDueLabel: 'К оплате',
    noteHeader: 'Примечание',
    enterClientNameAlert: 'Введите название клиента',
    previewFromLabel: 'От кого',
    previewToLabel: 'Кому',

    newInvoiceTitle: 'Новый счёт',
    newInvoiceSubtitle: 'Создайте счёт за 1 минуту',
    statsInvoicesLabel: 'Счетов',
    statsPaidLabel: 'Оплачено',
    statsIncomeLabel: 'Доход ₸',
    freePlanTitle: 'Бесплатный тариф',
    freePlanSubtitle: (left: number | null, limit: number) =>
      left === null ? `${limit} ${ruPlural(limit, 'счёт', 'счёта', 'счетов')} в месяц бесплатно`
      : left === 0 ? `Лимит на этот месяц исчерпан: ${limit} из ${limit}`
      : `${ruPlural(left, 'Остался', 'Осталось', 'Осталось')} ${left} ${ruPlural(left, 'счёт', 'счёта', 'счетов')} из ${limit} в этом месяце`,
    freePlanUpsell: 'Больше счетов — на тарифе Базовый или Про',
    freeLimitReachedHint: (date: string) => `Бесплатные счета снова появятся ${date}. Чтобы выставить счёт сейчас, выберите Базовый или Про.`,
    ratesButton: 'Тарифы',
    trialPlanTitle: '🎉 Пробный период',
    trialDaysLeftLabel: (days: number, invoicesLeft: number) =>
      `${ruPlural(days, 'Остался', 'Осталось', 'Осталось')} ${days} ${ruPlural(days, 'день', 'дня', 'дней')} · ${ruPlural(invoicesLeft, 'остался', 'осталось', 'осталось')} ${invoicesLeft} ${ruPlural(invoicesLeft, 'счёт', 'счёта', 'счетов')}`,
    buyButton: 'Купить',
    expiringPlanTitle: '⚠️ Тариф истекает',
    daysLeftLabel: (days: number) => `${ruPlural(days, 'Остался', 'Осталось', 'Осталось')} ${days} ${ruPlural(days, 'день', 'дня', 'дней')}`,
    extendButton: 'Продлить',
    onboardingTitle: '🚀 Начало работы',
    onboardingStep1Title: 'Заполните реквизиты',
    onboardingStep1Desc: 'Название компании, БИН, адрес',
    onboardingStep1Btn: 'Заполнить',
    onboardingStep2Title: 'Добавьте банковский счёт',
    onboardingStep2Desc: 'ИИК, БИК — для реквизитов оплаты',
    onboardingStep2Btn: 'Добавить',
    onboardingStep3Title: 'Загрузите подпись',
    onboardingStep3Desc: 'Нарисуйте подпись для PDF',
    onboardingStep3Btn: 'Загрузить',
    onboardingStep4Title: 'Создайте первый счёт',
    onboardingStep4Desc: 'Заполните данные клиента',
    quickClientPickLabel: 'Быстрый выбор клиента',
    binLabel: (bin: string) => `БИН: ${bin}`,
    knpLabel: 'КНП (Код назначения платежа)',
    knpOptions: KNP_OPTIONS.ru,
    knpPlaceholder: 'Выберите код',
    knpHintServices: 'Проверьте код: 890 ставят, когда услуга не подходит под другие коды. Бухгалтерия, консультации, дизайн: 859, IT: 851, стройка: 821.',
    knpHintMixed: 'В счёте и товары, и услуги: выберите код сами.',
    knpHintStoredUnlisted: (code: string) => `В счёте стоит код ${code}, его нет в списке кодов для счетов. Выберите подходящий код. Он попадёт в счёт после сохранения.`,
    knpHintStoredMissing: (printed: string) => `Код в счёте не указан, в документе печатается ${printed}. Выберите подходящий код. Он попадёт в счёт после сохранения.`,
    knpChooseAlert: 'Выберите код назначения платежа (КНП): в счёте и товары, и услуги.',
    addressLabelDashboard: 'Адрес (необязательно)',
    buyerPhonePlaceholderDashboard: '+7 776 355 5177',
    contractNumberLabelDashboard: '№ договора',
    contractNumberPlaceholderDashboard: '123',
    fromDirectoryButton: 'Из справочника',
    servicePickerTitle: 'Выберите услугу',
    fillCompanyDetailsFirstAlert: 'Сначала заполните реквизиты компании в Профиле',
    draftKeptNote: 'Начатый счёт сохранён — вернётесь и продолжите с того же места.',
    draftRestoredNotice: 'Продолжаем незаконченный счёт — данные клиента и позиции восстановлены.',
    draftRestoredClearButton: 'Очистить',
    signInAlert: 'Войдите в систему',
    noConnectionAlert: 'Нет связи с сервером. Счёт не создан. Проверьте интернет и попробуйте ещё раз.',
    bankDetailsNeededConfirm: 'Не заполнены банковские реквизиты — они нужны для PDF. Заполнить сейчас?',
    enterClientBinAlert: 'Введите БИН/ИИН клиента',
    clientBinMalformedAlert: 'БИН/ИИН клиента — это ровно 12 цифр. Проверьте номер',
    addAtLeastOneServiceAlert: 'Добавьте хотя бы одну услугу',
    specifyPriceForAllServicesAlert: 'Укажите цену для всех услуг',
    recentInvoiceConfirm: 'Вы уже создали счёт недавно. Создать ещё один?',
    planLimitFreeMessage: (limit: number) => `На бесплатном тарифе максимум ${limit} счета в месяц. Перейдите на платный тариф.`,
    planLimitTrialMessage: (limit: number) => `На пробном периоде максимум ${limit} счетов. Купите подписку для продолжения.`,
    planLimitBasicMessage: (limit: number) => `На тарифе Базовый максимум ${limit} счетов в месяц. Перейдите на Про.`,
    creatingButton: 'Создаём...',
    createButton: '✈ Создать и скачать PDF',
    saveClientModalTitle: 'Сохранить клиента?',
    saveClientPrompt: (name: string) => `${name} будет добавлен в справочник`,
    skipButton: 'Пропустить',
    saveButtonLabel: 'Сохранить',
    bankPickerTitle: 'Выберите счёт',
    mainBankBadge: '★ Основной',
    addBankAccountLabel: '+ Добавить счёт',
    vatHintAriaLabel: 'Что такое НДС 16%',
    vatHintText: 'Ставка НДС задаётся в настройках профиля и применяется ко всем новым счетам.',
    vatHintLink: 'Изменить в настройках →',
    kaspiCashierHintText: 'Хотите, чтобы оплата приходила с точной суммой счёта и автоматической отметкой «Оплачено»? Подключите Kaspi Cashier API.',
    kaspiLinkWhoCanPay: 'Ссылка открывается в приложении Kaspi и подходит только клиентам Kaspi.kz. Клиентам других банков отправляйте реквизиты счёта (они есть в PDF).',
    kaspiCashierHintLink: 'Подключить →',
    noContractLabel: 'Без договора',
    noContractValue: 'Без договора',

    statusLabelPaid: 'Оплачен',
    statusLabelSent: 'Отправлен',
    statusLabelOverdue: 'Просрочен',
    statusLabelDraft: 'Черновик',
    statusLabelViewed: 'Просмотрен',
    statusChangeOptions: [
      { status: 'draft', label: '📝 Черновик' },
      { status: 'sent', label: '📤 Отправлен' },
      { status: 'viewed', label: '👁 Просмотрен клиентом' },
      { status: 'paid', label: '✅ Оплачен' },
      { status: 'overdue', label: '⏰ Просрочен' },
    ],
    invoiceNotFoundLabel: 'Счёт не найден',
    invoiceHeaderTitle: (number: string) => `Счёт ${number}`,
    noClientLabel: 'Без клиента',
    whatsappButtonLabel: 'WhatsApp',
    linkButtonLabel: 'Ссылка',
    pdfButtonLabel: 'PDF',
    emailUpgradeMessage: 'Email отправка доступна с тарифа Базовый',
    servicesAndGoodsHeader: 'Услуги и товары',
    serviceTypeBadge: (type: string) => (type === 'product' ? 'Товар' : 'Услуга'),
    totalLabel: 'Итого',
    bankDetailsHeader: 'Банковские реквизиты',
    bankNameFieldLabel: 'Банк',
    iikFieldLabel: 'ИИК',
    bikFieldLabel: 'БИК',
    kbeFieldLabel: 'КБе',
    historyHeader: 'История',
    noEntriesLabel: 'Нет записей',
    changeStatusHeader: 'Изменить статус',
    editButtonLabel: '📝 Редактировать',
    duplicateButtonLabel: '📋 Дублировать',
    repeatInvoiceButtonLabel: 'Повторить счёт',
    kpDocLabel: 'Коммерческое предложение',
    avrDocLabel: 'Акт выполненных работ',
    nakladnayaDocLabel: 'Накладная на отпуск товара',
    proLockedLabel: 'Доступно на тарифе Про',
    proBadge: 'Про',
    basicBadge: 'Базовый',
    unavailableLabel: 'Недоступно',
    noServicesInInvoiceLabel: 'Нет услуг в счёте',
    noProductsInInvoiceLabel: 'Нет товаров в счёте',
    savedToArchiveLabel: (count: number) => `${count} ${ruPlural(count, 'документ сохранён', 'документа сохранены', 'документов сохранены')} в архиве`,
    kpValidUntilPrompt: 'Действителен до:',
    avrContractNumberPrompt: 'Номер договора (необязательно):',
    avrContractDatePrompt: 'Дата договора:',
    templateNamePrompt: 'Название шаблона:',
    templateSavedAlert: 'Шаблон сохранён!',
    saveAsTemplateLabel: 'Сохранить как шаблон',
    remindPaymentButtonLabel: '🔔 Напомнить об оплате',
    recurringEnabledLabel: 'Повторение включено',
    recurringMonthlyLabel: 'Повторять ежемесячно',
    recurringUntilPrompt: 'Повторять до (ДД.ММ.ГГГГ):',
    recurringDisabledAlert: 'Повторение отключено',
    invalidDateFormatAlert: 'Неверный формат даты',
    clientNoEmailAlert: 'У клиента нет email!',
    recurringEnabledUntilMessage: (until: string) => `Повторение включено до ${until}`,
    cancelInvoiceButtonLabel: '← Отозвать / Аннулировать',
    cancelInvoiceConfirm: 'Аннулировать счёт?',
    upgradeNeededTitle: 'Необходим апгрейд',
    goToPlansButton: '🚀 Перейти к тарифам',
    sendInvoiceEmailModalTitle: 'Отправить счёт на email',
    changeEmailIfNeededSubtitle: 'Измените адрес если нужно',
    recipientEmailLabel: 'Email получателя',
    sendingButtonLabel: 'Отправляем...',
    sendButtonLabel: '📧 Отправить',
    documentFormatModalTitle: 'Формат документа',
    chooseDownloadVariantSubtitle: 'Выберите вариант для скачивания',
    withSignatureButtonLabel: '✍️ С подписью и печатью',
    basicPlusBadge: '🔒 Базовый+',
    withoutSignatureButtonLabel: '📄 Без подписи и печати',
    pdfSignUpgradeMessage: 'PDF с подписью доступен с тарифа Базовый',
    ecpSectionLabel: 'Электронная подпись (ЭЦП)',
    ecpProUpgradeMessage: 'Подписание документов ЭЦП доступно на тарифе Про',
    ecpLapsedText: 'Тариф Про закончился. После продления вы снова сможете подписывать документы ЭЦП.',
    linkCopiedMessage: (link: string) => `Ссылка скопирована: ${link}`,
    tokenNotFoundAlert: 'Ошибка: токен не найден',
    enterEmailAddressAlert: 'Введите email адрес',
    emailSentMessage: (email: string) => `✅ Счёт отправлен на ${email}`,
    whatsappShareMessage: (invoiceNumber: string, amount: string, link: string) =>
      `Здравствуйте! Направляю вам счёт на оплату ${invoiceNumber} на сумму ${amount} ₸.\n\nОткрыть счёт: ${link}`,
    reminderMessage: (clientName: string, invoiceNumber: string, amount: string, link: string) =>
      `Здравствуйте, ${clientName}!\n\nНапоминаем о неоплаченном счёте:\n\n📄 Счёт: ${invoiceNumber}\n💰 Сумма: ${amount} ₸\n🔗 Открыть счёт: ${link}\n\nПожалуйста, произведите оплату. Спасибо!`,

    editInvoiceHeaderTitle: 'Редактировать счёт',
    addressLabelEdit: 'Адрес',
    buyerPhonePlaceholderEdit: '+7 701 123 45 67',
    contractHeader: 'Договор',
    contractNumberLabelEdit: 'Номер договора',
    contractNumberPlaceholderEdit: '№123',
    notePlaceholder: 'Оплата в течение 3х дней...',
    paymentDueNote: (date: string) => `Принимается оплата до ${date}`,
    enterBinIinAlert: 'Введите БИН/ИИН',
    fillAllServicesAlert: 'Заполните все услуги',
    savingButtonLabel: 'Сохраняем...',
    saveChangesButton: '💾 Сохранить изменения',

    readinessAriaLabel: 'Готовность счёта',
    readinessClient: 'Клиент',
    readinessItems: 'Позиции',
    readinessReady: 'Готово',
    readinessStepDone: 'заполнено',
    readinessStepTodo: 'не заполнено',
    binVerifiedLabel: 'Название из госреестра',
    createdTitle: (invoiceNumber: string) => `Счёт №${invoiceNumber} готов`,
    createdSubtitle: 'Отправьте его клиенту или скачайте PDF.',
    createdDownloadPdf: 'Скачать PDF',
    createdSendWhatsApp: 'Отправить в WhatsApp',
    createdCopyLink: 'Скопировать ссылку',
    createdLinkCopied: 'Ссылка скопирована',
    createdOpenInvoice: 'Открыть счёт',
    createdCreateAnother: 'Создать ещё',
  },
  kk: {
    errorPrefix: (message: string) => `Қате: ${message}`,
    genericErrorLabel: 'Қате',
    loadingLabel: 'Жүктелуде...',
    cancelButton: 'Бас тарту',
    clientDataHeader: 'Клиент деректері',
    companyNameLabel: 'Компания / ЖК атауы *',
    companyNamePlaceholder: 'ЖШС «Мысал»',
    binIinLabel: 'БСН/ЖСН *',
    binLookupSearching: 'Тізілімнен іздеудеміз…',
    binLookupCheckButton: 'Тексеру',
    binLookupNotFound: 'Заңды тұлғалар тізілімінен табылмады — бұл ЖК болуы мүмкін. Өрістерді қолмен толтырыңыз.',
    binLookupSource: 'Дереккөз: заңды тұлғалар тізілімі, ашық деректер порталы data.egov.kz',
    binLookupSourceKgd: 'Дереккөз: «Салық төлеушіні іздеу» сервисі, ҚР ҚМ МКК',
    binLookupVatYes: (since: string | null) => since ? `ҚҚС төлеуші ${since} бастап` : 'ҚҚС төлеуші',
    binLookupVatNo: 'ҚҚС төлеуші емес',
    binLookupUnreliable: '⚠️ МКК-нің жосықсыз салық төлеушілер тізімінде тұр',
    binLookupUnreliableReason: (reasons: string) => `МКК тізіміндегі себебі: ${reasons}`,
    binLookupEnforcement: (records: string, active: string) => `Әділет министрлігінің борышкерлер тізілімінде (ашық деректер) атқарушылық өндіріс жазбалары бар: ${records}, оның ішінде аяқталу күні жоқ: ${active}`,
    binLookupEnforcementSource: 'Дереккөз: ҚР Әділет министрлігінің деректері, data.egov.kz',
    binLookupRehabilitation: (since: string | null) => `МКК тізімінде оңалту рәсімімен тұр${since ? ` (${since} бастап)` : ''}`,
    binLookupRegime: (regime: string) => `Салық режимі: ${regime}`,
    binLookupRegimeSince: (date: string) => `${date} бастап`,
    binLookupRegimeUntil: (date: string) => `${date} дейін`,
    binLookupLiquidating: '⚠️ МКК деректері бойынша тарату сатысында',
    binLookupTaxDebt: (amount: string) => `⚠️ МКК деректері бойынша салық берешегі: ${amount} ₸`,
    binLookupNoTaxDebt: 'Салық берешегі жоқ',
    binLookupRegisteredAt: (date: string) => `${date} тіркелген`,
    binLookupActivity: (activity: string) => `Қызмет түрі: ${activity}`,
    binLookupDirector: (director: string) => `Басшысы: ${director}`,
    binLookupChecking: 'МКК деректері бойынша тексерудеміз…',
    binLookupFound: (name: string, status: string | null) => status ? `${name} · ${status}` : name,
    binIinPlaceholder: '123456789012',
    emailLabel: 'Email',
    emailPlaceholder: 'client@mail.kz',
    buyerPhoneLabel: 'Сатып алушының телефоны',
    addressPlaceholder: 'Алматы қ., Абай көш. 1',
    contractDateLabel: 'Шарт күні',
    contractDatePlaceholder: '01.01.2026',
    dueDateLabel: 'Төлеу мерзімі',
    servicesHeader: 'Қызметтер / Тауарлар',
    addButton: '+ Тауар / қызмет қосу',
    serviceToggleLabel: '📋 Қызмет / Жұмыс',
    productToggleLabel: '📦 Тауар',
    serviceNamePlaceholder: 'Қызмет / тауар атауы',
    codeLabel: 'Код',
    codePlaceholder: '001',
    qtyLabel: 'Саны',
    qtyPlaceholder: '0',
    unitLabel: 'Өлш.',
    priceLabel: 'Бағасы ₸',
    pricePlaceholder: '0',
    perLineTotal: (amount: string) => `Барлығы: ${amount} ₸`,
    amountWithoutVatLabel: 'ҚҚС-сыз сома',
    vat16Label: 'ҚҚС 16%',
    vat0Label: 'ҚҚС 0%',
    vat0Amount: '0 ₸',
    noVatLabel: 'ҚҚС жоқ',
    noVatDash: '—',
    amountDueLabel: 'Төленуге тиіс',
    noteHeader: 'Ескертпе',
    enterClientNameAlert: 'Клиент атауын енгізіңіз',
    previewFromLabel: 'Кімнен',
    previewToLabel: 'Кімге',

    newInvoiceTitle: 'Жаңа шот',
    newInvoiceSubtitle: 'Шотты 1 минутта жасаңыз',
    statsInvoicesLabel: 'Шоттар',
    statsPaidLabel: 'Төленді',
    statsIncomeLabel: 'Табыс ₸',
    freePlanTitle: 'Тегін тариф',
    freePlanSubtitle: (left: number | null, limit: number) =>
      left === null ? `Айына ${limit} шот тегін`
      : left === 0 ? `Осы айдағы ${limit} тегін шот таусылды`
      : `Осы айда ${limit} шоттан ${left} шот қалды`,
    freePlanUpsell: 'Көбірек шот — Базалық немесе Про тарифінде',
    freeLimitReachedHint: (date: string) => `Тегін шоттар ${date} күні қайта ашылады. Шотты қазір жасау үшін Базалық немесе Про тарифін таңдаңыз.`, // kk не вычитан (№ 43)
    ratesButton: 'Тарифтер',
    trialPlanTitle: '🎉 Сынақ мерзімі',
    trialDaysLeftLabel: (days: number, invoicesLeft: number) => `${days} күн қалды · ${invoicesLeft} шот қалды`,
    buyButton: 'Сатып алу',
    expiringPlanTitle: '⚠️ Тариф мерзімі аяқталады',
    daysLeftLabel: (days: number) => `${days} күн қалды`,
    extendButton: 'Ұзарту',
    onboardingTitle: '🚀 Жұмысты бастау',
    onboardingStep1Title: 'Деректемелерді толтырыңыз',
    onboardingStep1Desc: 'Компания атауы, БСН, мекенжай',
    onboardingStep1Btn: 'Толтыру',
    onboardingStep2Title: 'Банк шотын қосыңыз',
    onboardingStep2Desc: 'ЖСК, БСК — төлем деректемелері үшін',
    onboardingStep2Btn: 'Қосу',
    onboardingStep3Title: 'Қолтаңба жүктеңіз',
    onboardingStep3Desc: 'PDF үшін қолтаңба салыңыз',
    onboardingStep3Btn: 'Жүктеу',
    onboardingStep4Title: 'Алғашқы шотты жасаңыз',
    onboardingStep4Desc: 'Клиент деректерін толтырыңыз',
    quickClientPickLabel: 'Клиентті жылдам таңдау',
    binLabel: (bin: string) => `БСН: ${bin}`,
    knpLabel: 'Төлем мақсатының коды (ТМК)',
    // kk вычитан основателем 28.12.2026.
    knpOptions: KNP_OPTIONS.kk,
    knpPlaceholder: 'Кодты таңдаңыз',
    knpHintServices: 'Кодты тексеріңіз: 890 коды қызмет басқа кодтардың ешқайсысына сәйкес келмеген жағдайда қолданылады. Бухгалтерлік, консультациялық және дизайн қызметтері — 859, IT қызметтері — 851, құрылыс қызметтері — 821.',
    knpHintMixed: 'Шотта тауарлар да, қызметтер де бар: кодты өзіңіз таңдаңыз.',
    // kk не вычитан (№ 43)
    knpHintStoredUnlisted: (code: string) => `Шотта ${code} коды көрсетілген, ол шоттарға арналған кодтар тізімінде жоқ. Тиісті кодты таңдаңыз. Ол сақтағаннан кейін шотқа жазылады.`,
    knpHintStoredMissing: (printed: string) => `Шотта код көрсетілмеген, құжатта ${printed} коды басылады. Тиісті кодты таңдаңыз. Ол сақтағаннан кейін шотқа жазылады.`,
    knpChooseAlert: 'Төлем мақсатының кодын (ТМК) таңдаңыз: шотта тауарлар да, қызметтер де бар.',
    addressLabelDashboard: 'Мекенжай (міндетті емес)',
    buyerPhonePlaceholderDashboard: '+7 776 355 5177',
    contractNumberLabelDashboard: '№ шарт',
    contractNumberPlaceholderDashboard: '123',
    fromDirectoryButton: 'Анықтамалықтан',
    servicePickerTitle: 'Қызметті таңдаңыз',
    fillCompanyDetailsFirstAlert: 'Алдымен Профильде компания деректемелерін толтырыңыз',
    draftKeptNote: 'Бастаған шот сақталды — оралғанда сол жерден жалғастырасыз.',
    draftRestoredNotice: 'Аяқталмаған шот жалғасуда — клиент деректері мен позициялар қалпына келтірілді.',
    draftRestoredClearButton: 'Тазалау',
    signInAlert: 'Жүйеге кіріңіз',
    noConnectionAlert: 'Сервермен байланыс жоқ. Шот жасалмады. Интернетті тексеріп, қайталап көріңіз.', // kk не вычитан (№ 43)
    bankDetailsNeededConfirm: 'Банк деректемелері толтырылмаған — олар PDF үшін қажет. Қазір толтырасыз ба?',
    enterClientBinAlert: 'Клиенттің БСН/ЖСН нөмірін енгізіңіз',
    clientBinMalformedAlert: 'Клиенттің БСН/ЖСН — дәл 12 цифр. Нөмірді тексеріңіз',
    addAtLeastOneServiceAlert: 'Кемінде бір қызмет қосыңыз',
    specifyPriceForAllServicesAlert: 'Барлық қызметтер үшін бағасын көрсетіңіз',
    recentInvoiceConfirm: 'Сіз жақында шот жасадыңыз. Тағы бір жасайсыз ба?',
    planLimitFreeMessage: (limit: number) => `Тегін тарифте айына ең көбі ${limit} шот жасауға болады. Ақылы тарифке өтіңіз.`,
    planLimitTrialMessage: (limit: number) => `Сынақ мерзімінде ең көбі ${limit} шот жасауға болады. Жалғастыру үшін жазылым сатып алыңыз.`,
    planLimitBasicMessage: (limit: number) => `Базалық тарифте айына ең көбі ${limit} шот жасауға болады. Про тарифіне өтіңіз.`,
    creatingButton: 'Жасалуда...',
    createButton: '✈ Жасау және PDF жүктеу',
    saveClientModalTitle: 'Клиентті сақтау керек пе?',
    saveClientPrompt: (name: string) => `${name} анықтамалыққа қосылады`,
    skipButton: 'Өткізіп жіберу',
    saveButtonLabel: 'Сақтау',
    bankPickerTitle: 'Шотты таңдаңыз',
    mainBankBadge: '★ Негізгі',
    addBankAccountLabel: '+ Шот қосу',
    vatHintAriaLabel: 'ҚҚС 16% дегеніміз не',
    vatHintText: 'ҚҚС мөлшерлемесі профиль баптауларында беріледі және барлық жаңа шоттарға қолданылады.',
    vatHintLink: 'Баптауларда өзгерту →',
    kaspiCashierHintText: 'Төлем шоттың нақты сомасымен келіп, «Төленді» белгісі автоматты түрде қойылғанын қалайсыз ба? Kaspi Cashier API қосыңыз.',
    kaspiLinkWhoCanPay: 'Сілтеме Kaspi қосымшасында ашылады және тек Kaspi.kz клиенттеріне жарайды. Басқа банк клиенттеріне шоттың деректемелерін жіберіңіз (олар PDF-те бар).', // kk: awaiting native proofreading
    kaspiCashierHintLink: 'Қосу →',
    noContractLabel: 'Шартсыз',
    noContractValue: 'Шартсыз',

    statusLabelPaid: 'Төленді',
    statusLabelSent: 'Жіберілді',
    statusLabelOverdue: 'Мерзімі өтті',
    statusLabelDraft: 'Жоба',
    statusLabelViewed: 'Қаралды',
    statusChangeOptions: [
      { status: 'draft', label: '📝 Жоба' },
      { status: 'sent', label: '📤 Жіберілді' },
      { status: 'viewed', label: '👁 Клиент қарады' },
      { status: 'paid', label: '✅ Төленді' },
      { status: 'overdue', label: '⏰ Мерзімі өтті' },
    ],
    invoiceNotFoundLabel: 'Шот табылмады',
    invoiceHeaderTitle: (number: string) => `Шот ${number}`,
    noClientLabel: 'Клиентсіз',
    whatsappButtonLabel: 'WhatsApp',
    linkButtonLabel: 'Сілтеме',
    pdfButtonLabel: 'PDF',
    emailUpgradeMessage: 'Email арқылы жіберу Базалық тарифінен бастап қолжетімді',
    servicesAndGoodsHeader: 'Қызметтер мен тауарлар',
    serviceTypeBadge: (type: string) => (type === 'product' ? 'Тауар' : 'Қызмет'),
    totalLabel: 'Барлығы',
    bankDetailsHeader: 'Банк деректемелері',
    bankNameFieldLabel: 'Банк',
    iikFieldLabel: 'ЖСК',
    bikFieldLabel: 'БСК',
    kbeFieldLabel: 'КБЕ',
    historyHeader: 'Тарих',
    noEntriesLabel: 'Жазбалар жоқ',
    changeStatusHeader: 'Мәртебені өзгерту',
    editButtonLabel: '📝 Өзгерту',
    duplicateButtonLabel: '📋 Көшірмесін жасау',
    repeatInvoiceButtonLabel: 'Шотты қайталау',
    kpDocLabel: 'Коммерциялық ұсыныс',
    avrDocLabel: 'Орындалған жұмыстар актісі',
    nakladnayaDocLabel: 'Тауарды беруге арналған жүкқұжат',
    proLockedLabel: 'Про тарифінде қолжетімді',
    proBadge: 'Про',
    basicBadge: 'Базалық',
    unavailableLabel: 'Қолжетімсіз',
    noServicesInInvoiceLabel: 'Шотта қызметтер жоқ',
    noProductsInInvoiceLabel: 'Шотта тауарлар жоқ',
    savedToArchiveLabel: (count: number) => `${count} құжат мұрағатта сақталған`, // kk не вычитан (№ 43)
    kpValidUntilPrompt: 'Қолданылу мерзімі:',
    avrContractNumberPrompt: 'Шарт нөмірі (міндетті емес):',
    avrContractDatePrompt: 'Шарт күні:',
    templateNamePrompt: 'Үлгі атауы:',
    templateSavedAlert: 'Үлгі сақталды!',
    saveAsTemplateLabel: 'Үлгі ретінде сақтау',
    remindPaymentButtonLabel: '🔔 Төлем туралы еске салу',
    recurringEnabledLabel: 'Қайталау қосылған',
    recurringMonthlyLabel: 'Ай сайын қайталау',
    recurringUntilPrompt: 'Қайталау мерзімі (КК.АА.ЖЖЖЖ):',
    recurringDisabledAlert: 'Қайталау өшірілді',
    invalidDateFormatAlert: 'Күн форматы қате',
    clientNoEmailAlert: 'Клиенттің email мекенжайы жоқ!',
    recurringEnabledUntilMessage: (until: string) => `Қайталау ${until} дейін қосылды`,
    cancelInvoiceButtonLabel: '← Кері қайтару / Жою',
    cancelInvoiceConfirm: 'Шотты жоясыз ба?',
    upgradeNeededTitle: 'Жаңарту қажет',
    goToPlansButton: '🚀 Тарифтерге өту',
    sendInvoiceEmailModalTitle: 'Шотты email арқылы жіберу',
    changeEmailIfNeededSubtitle: 'Қажет болса, мекенжайды өзгертіңіз',
    recipientEmailLabel: 'Алушының email мекенжайы',
    sendingButtonLabel: 'Жіберілуде...',
    sendButtonLabel: '📧 Жіберу',
    documentFormatModalTitle: 'Құжат форматы',
    chooseDownloadVariantSubtitle: 'Жүктеу нұсқасын таңдаңыз',
    withSignatureButtonLabel: '✍️ Қолтаңба мен мөрмен',
    basicPlusBadge: '🔒 Базалық+',
    withoutSignatureButtonLabel: '📄 Қолтаңба мен мөрсіз',
    pdfSignUpgradeMessage: 'Қолтаңбасы бар PDF Базалық тарифінен бастап қолжетімді',
    ecpSectionLabel: 'Электрондық қолтаңба (ЭЦҚ)',
    ecpProUpgradeMessage: 'Құжаттарға ЭЦҚ қою Про тарифінде қолжетімді',
    ecpLapsedText: 'Про тарифі аяқталды. Ұзартқаннан кейін құжаттарға қайтадан ЭЦҚ қоя аласыз.', // kk не вычитан (№ 43)
    linkCopiedMessage: (link: string) => `Сілтеме көшірілді: ${link}`,
    tokenNotFoundAlert: 'Қате: токен табылмады',
    enterEmailAddressAlert: 'Email мекенжайын енгізіңіз',
    emailSentMessage: (email: string) => `✅ Шот ${email} мекенжайына жіберілді`,
    whatsappShareMessage: (invoiceNumber: string, amount: string, link: string) =>
      `Сәлеметсіз бе! Сізге ${invoiceNumber} төлем шотын жібердім, сомасы ${amount} ₸.\n\nШотты ашу: ${link}`,
    reminderMessage: (clientName: string, invoiceNumber: string, amount: string, link: string) =>
      `Сәлеметсіз бе, ${clientName}!\n\nТөленбеген шот туралы еске саламыз:\n\n📄 Шот: ${invoiceNumber}\n💰 Сомасы: ${amount} ₸\n🔗 Шотты ашу: ${link}\n\nӨтінеміз, төлемді жүзеге асырыңыз. Рақмет!`,

    editInvoiceHeaderTitle: 'Шотты өзгерту',
    addressLabelEdit: 'Мекенжай',
    buyerPhonePlaceholderEdit: '+7 701 123 45 67',
    contractHeader: 'Шарт',
    contractNumberLabelEdit: 'Шарт нөмірі',
    contractNumberPlaceholderEdit: '№123',
    notePlaceholder: 'Төлем 3 күн ішінде...',
    paymentDueNote: (date: string) => `Төлем ${date} дейін қабылданады`,
    enterBinIinAlert: 'БСН/ЖСН енгізіңіз',
    fillAllServicesAlert: 'Барлық қызметтерді толтырыңыз',
    savingButtonLabel: 'Сақталуда...',
    saveChangesButton: '💾 Өзгерістерді сақтау',

    readinessAriaLabel: 'Шоттың дайындығы',
    readinessClient: 'Клиент',
    readinessItems: 'Позициялар',
    readinessReady: 'Дайын',
    readinessStepDone: 'толтырылған',
    readinessStepTodo: 'толтырылмаған',
    binVerifiedLabel: 'Атауы мемлекеттік тізілімнен алынды',
    createdTitle: (invoiceNumber: string) => `№${invoiceNumber} шот дайын`,
    createdSubtitle: 'Оны клиентке жіберіңіз немесе PDF күйінде жүктеп алыңыз.',
    createdDownloadPdf: 'PDF жүктеу',
    createdSendWhatsApp: 'WhatsApp-қа жіберу',
    createdCopyLink: 'Сілтемені көшіру',
    createdLinkCopied: 'Сілтеме көшірілді',
    createdOpenInvoice: 'Шотты ашу',
    createdCreateAnother: 'Тағы біреуін жасау',
  },
  en: {
    errorPrefix: (message: string) => `Error: ${message}`,
    genericErrorLabel: 'Error',
    loadingLabel: 'Loading...',
    cancelButton: 'Cancel',
    clientDataHeader: 'Client details',
    companyNameLabel: 'Company / Sole proprietor name *',
    companyNamePlaceholder: 'LLP "Example"',
    binIinLabel: 'BIN/IIN *',
    binLookupSearching: 'Searching the register…',
    binLookupCheckButton: 'Check',
    binLookupNotFound: 'Not found in the register of legal entities — most likely a sole proprietor. Please fill the fields in by hand.',
    binLookupSource: 'Source: register of legal entities, open data portal data.egov.kz',
    binLookupSourceKgd: 'Source: "Taxpayer search" service, State Revenue Committee',
    binLookupVatYes: (since: string | null) => since ? `Registered for VAT since ${since}` : 'Registered for VAT',
    binLookupVatNo: 'Not registered for VAT',
    binLookupUnreliable: '⚠️ Listed as an unreliable taxpayer by the State Revenue Committee',
    binLookupUnreliableReason: (reasons: string) => `Reason on the KGD list: ${reasons}`,
    binLookupEnforcement: (records: string, active: string) => `The Ministry of Justice debtors register (open data) has enforcement records: ${records}, of them without an end date: ${active}`,
    binLookupEnforcementSource: 'Source: Ministry of Justice data, data.egov.kz',
    binLookupRehabilitation: (since: string | null) => `Listed by KGD as under a rehabilitation procedure${since ? ` (since ${since})` : ''}`,
    binLookupRegime: (regime: string) => `Tax regime: ${regime}`,
    binLookupRegimeSince: (date: string) => `since ${date}`,
    binLookupRegimeUntil: (date: string) => `until ${date}`,
    binLookupLiquidating: '⚠️ In liquidation according to the State Revenue Committee',
    binLookupTaxDebt: (amount: string) => `⚠️ Tax arrears per the State Revenue Committee: ${amount} ₸`,
    binLookupNoTaxDebt: 'No tax arrears',
    binLookupRegisteredAt: (date: string) => `Registered ${date}`,
    binLookupActivity: (activity: string) => `Activity: ${activity}`,
    binLookupDirector: (director: string) => `Director: ${director}`,
    binLookupChecking: 'Checking with the State Revenue Committee…',
    binLookupFound: (name: string, status: string | null) => status ? `${name} · ${status}` : name,
    binIinPlaceholder: '123456789012',
    emailLabel: 'Email',
    emailPlaceholder: 'client@mail.kz',
    buyerPhoneLabel: "Buyer's phone",
    addressPlaceholder: 'Almaty, Abay St. 1',
    contractDateLabel: 'Contract date',
    contractDatePlaceholder: '01.01.2026',
    dueDateLabel: 'Due date',
    servicesHeader: 'Services / Goods',
    addButton: '+ Add product / service',
    serviceToggleLabel: '📋 Service / Work',
    productToggleLabel: '📦 Product',
    serviceNamePlaceholder: 'Service / product name',
    codeLabel: 'Code',
    codePlaceholder: '001',
    qtyLabel: 'Qty',
    qtyPlaceholder: '0',
    unitLabel: 'Unit',
    priceLabel: 'Price ₸',
    pricePlaceholder: '0',
    perLineTotal: (amount: string) => `Total: ${amount} ₸`,
    amountWithoutVatLabel: 'Amount excluding VAT',
    vat16Label: 'VAT 16%',
    vat0Label: 'VAT 0%',
    vat0Amount: '0 ₸',
    noVatLabel: 'No VAT',
    noVatDash: '—',
    amountDueLabel: 'Amount due',
    noteHeader: 'Note',
    enterClientNameAlert: 'Enter the client name',
    previewFromLabel: 'From',
    previewToLabel: 'To',

    newInvoiceTitle: 'New invoice',
    newInvoiceSubtitle: 'Create an invoice in 1 minute',
    statsInvoicesLabel: 'Invoices',
    statsPaidLabel: 'Paid',
    statsIncomeLabel: 'Income ₸',
    freePlanTitle: 'Free plan',
    freePlanSubtitle: (left: number | null, limit: number) =>
      left === null ? `${limit} free ${limit === 1 ? 'invoice' : 'invoices'} per month`
      : left === 0 ? `You've used all ${limit} free ${limit === 1 ? 'invoice' : 'invoices'} this month`
      : `${left} of ${limit} ${limit === 1 ? 'invoice' : 'invoices'} left this month`,
    freePlanUpsell: 'More invoices on the Basic or Pro plan',
    freeLimitReachedHint: (date: string) => `Free invoices are available again on ${date}. To issue one now, choose Basic or Pro.`,
    ratesButton: 'Pricing',
    trialPlanTitle: '🎉 Trial period',
    trialDaysLeftLabel: (days: number, invoicesLeft: number) =>
      `${days} ${days === 1 ? 'day' : 'days'} left · ${invoicesLeft} ${invoicesLeft === 1 ? 'invoice' : 'invoices'} left`,
    buyButton: 'Buy',
    expiringPlanTitle: '⚠️ Plan expiring',
    daysLeftLabel: (days: number) => `${days} ${days === 1 ? 'day' : 'days'} left`,
    extendButton: 'Renew',
    onboardingTitle: '🚀 Getting started',
    onboardingStep1Title: 'Fill in your details',
    onboardingStep1Desc: 'Company name, BIN, address',
    onboardingStep1Btn: 'Fill in',
    onboardingStep2Title: 'Add a bank account',
    onboardingStep2Desc: 'IIK, BIK — for payment details',
    onboardingStep2Btn: 'Add',
    onboardingStep3Title: 'Upload your signature',
    onboardingStep3Desc: 'Draw a signature for your PDF',
    onboardingStep3Btn: 'Upload',
    onboardingStep4Title: 'Create your first invoice',
    onboardingStep4Desc: 'Fill in the client details',
    quickClientPickLabel: 'Quick client selection',
    binLabel: (bin: string) => `BIN: ${bin}`,
    knpLabel: 'KNP (Payment purpose code)',
    knpOptions: KNP_OPTIONS.en,
    knpPlaceholder: 'Choose a code',
    knpHintServices: 'Check the code: 890 is used when the service fits no other code. Accounting, consulting, design: 859, IT: 851, construction: 821.',
    knpHintMixed: 'The invoice has both goods and services: choose the code yourself.',
    knpHintStoredUnlisted: (code: string) => `The invoice has code ${code}, which is not on the list of invoice codes. Choose the right code. It goes into the invoice after you save.`,
    knpHintStoredMissing: (printed: string) => `The invoice has no code, so ${printed} is printed in the document. Choose the right code. It goes into the invoice after you save.`,
    knpChooseAlert: 'Choose the payment purpose code (KNP): the invoice has both goods and services.',
    addressLabelDashboard: 'Address (optional)',
    buyerPhonePlaceholderDashboard: '+7 776 355 5177',
    contractNumberLabelDashboard: 'Contract No.',
    contractNumberPlaceholderDashboard: '123',
    fromDirectoryButton: 'From directory',
    servicePickerTitle: 'Choose a service',
    fillCompanyDetailsFirstAlert: 'First fill in your company details in Profile',
    draftKeptNote: 'Your unfinished invoice is saved — you will pick up where you left off.',
    draftRestoredNotice: 'Continuing an unfinished invoice — the client details and line items were restored.',
    draftRestoredClearButton: 'Clear',
    signInAlert: 'Please sign in',
    noConnectionAlert: 'No connection to the server. The invoice was not created. Check your internet and try again.',
    bankDetailsNeededConfirm: 'Bank details are not filled in — they are required for the PDF. Fill them in now?',
    enterClientBinAlert: "Enter the client's BIN/IIN",
    clientBinMalformedAlert: "The client's BIN/IIN is exactly 12 digits. Check the number",
    addAtLeastOneServiceAlert: 'Add at least one service',
    specifyPriceForAllServicesAlert: 'Specify a price for all services',
    recentInvoiceConfirm: 'You already created an invoice recently. Create another one?',
    planLimitFreeMessage: (limit: number) => `On the free plan you can create up to ${limit} invoices per month. Upgrade to a paid plan.`,
    planLimitTrialMessage: (limit: number) => `On the trial period you can create up to ${limit} invoices. Buy a subscription to continue.`,
    planLimitBasicMessage: (limit: number) => `On the Basic plan you can create up to ${limit} invoices per month. Upgrade to Pro.`,
    creatingButton: 'Creating...',
    createButton: '✈ Create and download PDF',
    saveClientModalTitle: 'Save this client?',
    saveClientPrompt: (name: string) => `${name} will be added to your directory`,
    skipButton: 'Skip',
    saveButtonLabel: 'Save',
    bankPickerTitle: 'Choose an account',
    mainBankBadge: '★ Main',
    addBankAccountLabel: '+ Add account',
    vatHintAriaLabel: 'What is 16% VAT',
    vatHintText: 'The VAT rate is set in your profile settings and applies to all new invoices.',
    vatHintLink: 'Change in settings →',
    kaspiCashierHintText: 'Want payments to arrive with the invoice\'s exact amount and an automatic "Paid" mark? Connect Kaspi Cashier API.',
    kaspiLinkWhoCanPay: "This link opens in the Kaspi app and works only for Kaspi.kz clients. For clients of other banks, send the bank details of the invoice (they are in the PDF).",
    kaspiCashierHintLink: 'Connect →',
    noContractLabel: 'No contract',
    noContractValue: 'No contract',

    statusLabelPaid: 'Paid',
    statusLabelSent: 'Sent',
    statusLabelOverdue: 'Overdue',
    statusLabelDraft: 'Draft',
    statusLabelViewed: 'Viewed',
    statusChangeOptions: [
      { status: 'draft', label: '📝 Draft' },
      { status: 'sent', label: '📤 Sent' },
      { status: 'viewed', label: '👁 Viewed by client' },
      { status: 'paid', label: '✅ Paid' },
      { status: 'overdue', label: '⏰ Overdue' },
    ],
    invoiceNotFoundLabel: 'Invoice not found',
    invoiceHeaderTitle: (number: string) => `Invoice ${number}`,
    noClientLabel: 'No client',
    whatsappButtonLabel: 'WhatsApp',
    linkButtonLabel: 'Link',
    pdfButtonLabel: 'PDF',
    emailUpgradeMessage: 'Sending via email is available from the Basic plan',
    servicesAndGoodsHeader: 'Services and goods',
    serviceTypeBadge: (type: string) => (type === 'product' ? 'Product' : 'Service'),
    totalLabel: 'Total',
    bankDetailsHeader: 'Bank details',
    bankNameFieldLabel: 'Bank',
    iikFieldLabel: 'IIK',
    bikFieldLabel: 'BIK',
    kbeFieldLabel: 'KBe',
    historyHeader: 'History',
    noEntriesLabel: 'No entries',
    changeStatusHeader: 'Change status',
    editButtonLabel: '📝 Edit',
    duplicateButtonLabel: '📋 Duplicate',
    repeatInvoiceButtonLabel: 'Repeat invoice',
    kpDocLabel: 'Commercial proposal',
    avrDocLabel: 'Act of completed works',
    nakladnayaDocLabel: 'Goods delivery note',
    proLockedLabel: 'Available on the Pro plan',
    proBadge: 'Pro',
    basicBadge: 'Basic',
    unavailableLabel: 'Unavailable',
    noServicesInInvoiceLabel: 'No services on this invoice',
    noProductsInInvoiceLabel: 'No products on this invoice',
    savedToArchiveLabel: (count: number) => `${count} document${count === 1 ? '' : 's'} saved in the archive`,
    kpValidUntilPrompt: 'Valid until:',
    avrContractNumberPrompt: 'Contract number (optional):',
    avrContractDatePrompt: 'Contract date:',
    templateNamePrompt: 'Template name:',
    templateSavedAlert: 'Template saved!',
    saveAsTemplateLabel: 'Save as template',
    remindPaymentButtonLabel: '🔔 Send payment reminder',
    recurringEnabledLabel: 'Recurring enabled',
    recurringMonthlyLabel: 'Repeat monthly',
    recurringUntilPrompt: 'Repeat until (DD.MM.YYYY):',
    recurringDisabledAlert: 'Recurring disabled',
    invalidDateFormatAlert: 'Invalid date format',
    clientNoEmailAlert: 'The client has no email address!',
    recurringEnabledUntilMessage: (until: string) => `Recurring enabled until ${until}`,
    cancelInvoiceButtonLabel: '← Withdraw / Cancel',
    cancelInvoiceConfirm: 'Cancel this invoice?',
    upgradeNeededTitle: 'Upgrade required',
    goToPlansButton: '🚀 View plans',
    sendInvoiceEmailModalTitle: 'Send invoice by email',
    changeEmailIfNeededSubtitle: 'Change the address if needed',
    recipientEmailLabel: "Recipient's email",
    sendingButtonLabel: 'Sending...',
    sendButtonLabel: '📧 Send',
    documentFormatModalTitle: 'Document format',
    chooseDownloadVariantSubtitle: 'Choose a download option',
    withSignatureButtonLabel: '✍️ With signature and stamp',
    basicPlusBadge: '🔒 Basic+',
    withoutSignatureButtonLabel: '📄 Without signature and stamp',
    pdfSignUpgradeMessage: 'A signed PDF is available from the Basic plan',
    ecpSectionLabel: 'Electronic signature (ЭЦП)',
    ecpProUpgradeMessage: 'Signing documents with ЭЦП is available on the Pro plan',
    ecpLapsedText: 'Your Pro plan has ended. You can sign documents with ЭЦП again once you renew.',
    linkCopiedMessage: (link: string) => `Link copied: ${link}`,
    tokenNotFoundAlert: 'Error: token not found',
    enterEmailAddressAlert: 'Enter an email address',
    emailSentMessage: (email: string) => `✅ Invoice sent to ${email}`,
    whatsappShareMessage: (invoiceNumber: string, amount: string, link: string) =>
      `Hello! I'm sending you invoice ${invoiceNumber} for ${amount} ₸.\n\nOpen invoice: ${link}`,
    reminderMessage: (clientName: string, invoiceNumber: string, amount: string, link: string) =>
      `Hello, ${clientName}!\n\nJust a reminder about your unpaid invoice:\n\n📄 Invoice: ${invoiceNumber}\n💰 Amount: ${amount} ₸\n🔗 Open invoice: ${link}\n\nPlease make the payment. Thank you!`,

    editInvoiceHeaderTitle: 'Edit invoice',
    addressLabelEdit: 'Address',
    buyerPhonePlaceholderEdit: '+7 701 123 45 67',
    contractHeader: 'Contract',
    contractNumberLabelEdit: 'Contract number',
    contractNumberPlaceholderEdit: 'No. 123',
    notePlaceholder: 'Payment within 3 days...',
    paymentDueNote: (date: string) => `Payment accepted until ${date}`,
    enterBinIinAlert: 'Enter the BIN/IIN',
    fillAllServicesAlert: 'Fill in all services',
    savingButtonLabel: 'Saving...',
    saveChangesButton: '💾 Save changes',

    readinessAriaLabel: 'Invoice readiness',
    readinessClient: 'Client',
    readinessItems: 'Items',
    readinessReady: 'Ready',
    readinessStepDone: 'filled in',
    readinessStepTodo: 'not filled in',
    binVerifiedLabel: 'Name from the state register',
    createdTitle: (invoiceNumber: string) => `Invoice No. ${invoiceNumber} is ready`,
    createdSubtitle: 'Send it to your client or download the PDF.',
    createdDownloadPdf: 'Download PDF',
    createdSendWhatsApp: 'Send via WhatsApp',
    createdCopyLink: 'Copy link',
    createdLinkCopied: 'Link copied',
    createdOpenInvoice: 'Open invoice',
    createdCreateAnother: 'Create another',
  },
}
