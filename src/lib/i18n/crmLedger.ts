// src/lib/i18n/crmLedger.ts
// Тексты учёта CRM: документы, панель проводок, замечания движка, ошибки сервера, ОСВ и
// проверки книг. Правила: без длинных тире и эмодзи; kk ждёт вычитки основателя.

import type { BooksCheckId } from '@/lib/crm/booksCheck'
import type { RowProblem } from '@/lib/crm/client/draft'
import type { DocStatus } from '@/lib/crm/client/types'
import type { CrmDocType, IssueCode, Lang, VatMode } from '@/lib/crm/types'

/** Ответы /api/crm и RPC, которые показываем рядом с кнопками. */
export type LedgerError =
  | 'stale'
  | 'deleted'
  | 'immutable'
  | 'period_locked'
  | 'negative_stock'
  | 'invalid_movements'
  | 'invalid_document'
  | 'forbidden'
  | 'not_found'
  | 'unauthorized'
  | 'bad_line'
  | 'stock_changed'
  | 'network'
  | 'internal'

export interface CrmLedgerText {
  docType: Record<CrmDocType, string>
  docTypeShort: Record<CrmDocType, string>
  status: Record<DocStatus, string>
  journal: {
    title: string
    colDate: string
    colNumber: string
    colType: string
    colCounterparty: string
    colAmount: string
    colStatus: string
    colHash: string
    filterType: string
    filterStatus: string
    allTypes: string
    allStatuses: string
    counterpartyFilter: string
    clearCounterparty: string
    emptyTitle: string
    emptyText: string
    noNumber: string
  }
  doc: {
    newTitle: string
    title: string
    notFoundTitle: string
    notFoundText: string
    unsupportedTitle: string
    unsupportedText: string
    back: string
    date: string
    dateInvalid: string
    supplier: string
    buyer: string
    warehouse: string
    vatMode: string
    vatModes: Record<VatMode, string>
    comment: string
    goods: string
    accounts: string
    accountsHint: string
    colNo: string
    colItem: string
    colQty: string
    colUnit: string
    colPrice: string
    colAmount: string
    colVatRate: string
    colVat: string
    colTotal: string
    withVat: string
    colAccount: string
    colActions: string
    colSide: string
    colCounterparty: string
    sideDr: string
    sideCr: string
    addRow: string
    removeRow: string
    noItems: string
    noItemsLink: string
    net: string
    vat: string
    total: string
    sumDr: string
    sumCr: string
    save: string
    saving: string
    post: string
    posting: string
    unpost: string
    mark: string
    unmark: string
    working: string
    reload: string
    unsaved: string
    readOnly: string
    saved: string
    posted: string
    unchanged: string
    unposted: string
    marked: string
    unmarked: string
    hashMatches: string
    hashDiffers: string
    fixIssues: string
    networkNew: string
    alreadySaved: string
    restored: string
    outdatedEdits: string
    discardEdits: string
    startOver: string
    problems: Record<RowProblem, string>
  }
  panel: {
    title: string
    live: string
    stored: string
    show: string
    hide: string
    empty: string
    fixRows: string
    loadingStock: string
    stockFailed: string
    retry: string
    issues: string
    line: string
    document: string
    qty: string
    hash: string
    hashHint: string
    storedOk: string
    storedBad: string
    missingRef: string
  }
  issue: Record<IssueCode, string>
  error: Record<LedgerError, string>
  osv: {
    title: string
    colAccount: string
    opening: string
    turnover: string
    closing: string
    dr: string
    cr: string
    total: string
    balanced: string
    unbalanced: string
    emptyTitle: string
    emptyText: string
    openEntries: string
  }
  drill: {
    title: string
    all: string
    onlyDr: string
    onlyCr: string
    side: string
    colDate: string
    colDocument: string
    colCorr: string
    colQty: string
    colAnalytics: string
    colRule: string
    line: string
    sum: string
    matches: string
    differs: string
    empty: string
  }
  check: Record<BooksCheckId, string>
}

export const CRM_LEDGER_TEXT: Record<Lang, CrmLedgerText> = {
  ru: {
    docType: { opening_balance: 'Ввод начальных остатков', receipt: 'Поступление товаров', sale: 'Реализация товаров' },
    docTypeShort: { opening_balance: 'Ввод остатков', receipt: 'Поступление', sale: 'Реализация' },
    status: { draft: 'Черновик', posted: 'Проведён', marked_deleted: 'Помечен на удаление' },
    journal: {
      title: 'Документы',
      colDate: 'Дата',
      colNumber: 'Номер',
      colType: 'Вид',
      colCounterparty: 'Контрагент',
      colAmount: 'Сумма с НДС',
      colStatus: 'Состояние',
      colHash: 'Хеш',
      filterType: 'Вид документа',
      filterStatus: 'Состояние',
      allTypes: 'Все виды',
      allStatuses: 'Все состояния',
      counterpartyFilter: 'Контрагент: {name}',
      clearCounterparty: 'Все контрагенты',
      emptyTitle: 'Документов пока нет',
      emptyText: 'Начните с ввода остатков, затем вводите поступления и реализации.',
      noNumber: 'без номера',
    },
    doc: {
      newTitle: '{type}: новый документ',
      title: '{type} {number} от {date}',
      notFoundTitle: 'Документ не найден',
      notFoundText: 'Возможно, он из другой организации или ссылка неполная.',
      unsupportedTitle: 'Этот вид документа пока не открыть',
      unsupportedText: 'Экран для него появится на одном из следующих этапов.',
      back: 'Вернуться в журнал',
      date: 'Дата и время, Алматы',
      dateInvalid: 'Укажите дату и время документа',
      supplier: 'Поставщик',
      buyer: 'Покупатель',
      warehouse: 'Склад',
      vatMode: 'НДС',
      vatModes: { excl: 'Сверху цены', none: 'Без НДС' },
      comment: 'Комментарий',
      goods: 'Товары',
      accounts: 'Остатки по счетам',
      accountsHint: 'Запасы на счетах 1310, 1320 и 1330 вводите в таблице товаров: для них нужны количество и склад.',
      colNo: '№',
      colItem: 'Номенклатура',
      colQty: 'Количество',
      colUnit: 'Ед.',
      colPrice: 'Цена',
      colAmount: 'Сумма',
      colVatRate: 'Ставка НДС',
      colVat: 'НДС',
      colTotal: 'Всего',
      withVat: 'с НДС {sum}',
      colAccount: 'Счёт',
      colActions: 'Действия',
      colSide: 'Сторона',
      colCounterparty: 'Контрагент',
      sideDr: 'Дт',
      sideCr: 'Кт',
      addRow: 'Добавить строку',
      removeRow: 'Удалить строку {n}',
      noItems: 'В номенклатуре ещё нет товаров.',
      noItemsLink: 'Добавить позиции',
      net: 'Без НДС',
      vat: 'НДС',
      total: 'Всего',
      sumDr: 'Дебет',
      sumCr: 'Кредит',
      save: 'Записать',
      saving: 'Записываем',
      post: 'Провести',
      posting: 'Проводим',
      unpost: 'Отменить проведение',
      mark: 'Пометить на удаление',
      unmark: 'Снять пометку',
      working: 'Выполняем',
      reload: 'Обновить документ',
      unsaved: 'Есть незаписанные изменения',
      readOnly: 'Вы можете смотреть документ. Менять и проводить его могут владелец и бухгалтер.',
      saved: 'Документ записан.',
      posted: 'Документ проведён.',
      unchanged: 'Документ уже был проведён с этими же проводками.',
      unposted: 'Проведение отменено, проводки удалены.',
      marked: 'Документ помечен на удаление.',
      unmarked: 'Пометка снята.',
      hashMatches: 'Хеш сервера {hash} совпал с панелью.',
      hashDiffers: 'Хеш сервера {hash} не совпал с панелью: пока документ был открыт, изменились остатки. Ниже показаны проводки сервера.',
      fixIssues: 'Сначала исправьте замечания: они перечислены в панели проводок.',
      networkNew: 'Нет связи с сервером. Нажмите ещё раз: если документ уже записался, второй не появится.',
      alreadySaved: 'Этот документ записался ещё в прошлый раз, и потом его изменили. Проверьте его: последние правки из формы сюда не попали.',
      restored: 'Восстановили ваши незаписанные изменения.',
      outdatedEdits: 'Документ изменили после ваших незаписанных правок, поэтому они не восстановлены.',
      discardEdits: 'Отменить мои изменения',
      startOver: 'Начать заново',
      problems: {
        item: 'Выберите номенклатуру',
        qty: 'Больше нуля, до 3 знаков',
        price: 'До 4 знаков, сумма до 17 цифр',
        account: 'Выберите счёт',
        amount: 'До 2 знаков после запятой',
      },
    },
    panel: {
      title: 'Проводки',
      live: 'до проведения',
      stored: 'записаны в книгу',
      show: 'Показать',
      hide: 'Скрыть',
      empty: 'Заполните строки, и проводки появятся здесь до проведения.',
      fixRows: 'Исправьте отмеченные строки, чтобы увидеть проводки.',
      loadingStock: 'Загружаем остатки для себестоимости',
      stockFailed: 'Не удалось загрузить остатки, без них не посчитать себестоимость.',
      retry: 'Повторить',
      issues: 'Что исправить: {n}',
      line: 'строка {n}',
      document: 'документ',
      qty: 'количество {n}',
      hash: 'Хеш движений',
      hashHint: 'Сервер пересчитает проводки сам и сверит хеш.',
      storedOk: 'Записанные проводки совпадают с хешем документа.',
      storedBad: 'Записанные проводки не совпадают с хешем документа. Откройте проверку книг на рабочем столе.',
      missingRef: 'нет в справочнике',
    },
    issue: {
      unsupported_doc_type: 'Этот вид документа пока не проводится',
      no_lines: 'Добавьте хотя бы одну строку',
      missing_counterparty: 'Укажите контрагента',
      missing_warehouse: 'Укажите склад',
      missing_item: 'Выберите номенклатуру',
      service_item_not_supported: 'Услуги пока не проводятся, выберите товар, материал или продукцию',
      qty_invalid: 'Количество должно быть больше нуля',
      price_invalid: 'Укажите цену',
      amount_mismatch: 'Сумма не равна количеству, умноженному на цену',
      vat_mismatch: 'НДС не совпадает со ставкой',
      vat_not_allowed: 'В этом документе НДС не выделяется',
      org_not_vat_payer: 'Ваша организация не плательщик НДС: выберите «Без НДС»',
      unknown_account: 'Выберите счёт из плана счетов',
      quantitative_account_line: 'Счёт {account} ведётся с количеством: введите его в таблице товаров',
      opening_side_missing: 'Укажите сторону: дебет или кредит',
      amount_not_positive: 'Сумма должна быть больше нуля',
      insufficient_stock: 'На складе {available}, в документе {requested}',
    },
    error: {
      stale: 'Документ изменили в другом окне. Обновите его, чтобы увидеть последнюю версию.',
      deleted: 'Документ помечен на удаление. Снимите пометку, чтобы его провести.',
      immutable: 'Проведённый документ менять нельзя. Сначала отмените проведение.',
      period_locked: 'Месяц этого документа закрыт. Измените дату или попросите владельца открыть период.',
      negative_stock: 'На складе не хватает товара: после этого действия остаток станет отрицательным.',
      invalid_movements: 'Сервер не принял проводки документа. Обновите страницу и попробуйте ещё раз.',
      invalid_document: 'В документе есть ошибки, они перечислены в панели проводок.',
      forbidden: 'Проводить и менять документы могут владелец и бухгалтер.',
      not_found: 'Документ не найден. Возможно, его нет в этой организации.',
      unauthorized: 'Вход устарел. Войдите заново.',
      bad_line: 'База не приняла строку {n}. Проверьте номенклатуру, количество и сумму.',
      stock_changed: 'Остатки менялись прямо во время проведения. Нажмите «Провести» ещё раз.',
      network: 'Нет связи с сервером. Обновите документ: он мог успеть сохраниться.',
      internal: 'На сервере произошла ошибка. Обновите документ и попробуйте ещё раз.',
    },
    osv: {
      title: 'Оборотно-сальдовая ведомость',
      colAccount: 'Счёт',
      opening: 'Сальдо на начало',
      turnover: 'Обороты',
      closing: 'Сальдо на конец',
      dr: 'Дт',
      cr: 'Кт',
      total: 'Итого',
      balanced: 'Дт = Кт',
      unbalanced: 'Дт не равен Кт',
      emptyTitle: 'За этот месяц нет остатков и оборотов',
      emptyText: 'Ведомость заполняется проведёнными документами. Выберите другой месяц или проведите документ.',
      openEntries: 'Показать движения счёта {code}: {side}',
    },
    drill: {
      title: 'Счёт {code}: движения за {month}',
      all: 'Все',
      onlyDr: 'Дебет',
      onlyCr: 'Кредит',
      side: 'Сторона счёта',
      colDate: 'Дата',
      colDocument: 'Документ',
      colCorr: 'Корр. счёт',
      colQty: 'Количество',
      colAnalytics: 'Аналитика',
      colRule: 'По какому правилу',
      line: 'строка {n}',
      sum: 'Итого движений',
      matches: 'Движения складываются в обороты ведомости.',
      differs: 'Движения не складываются в обороты ведомости. Обновите страницу: данные могли измениться.',
      empty: 'С этой стороны движений нет.',
    },
    check: {
      posted_have_entries: 'У каждого проведённого документа есть проводки',
      entries_belong_to_posted: 'Каждая проводка принадлежит проведённому документу',
      entry_period_matches_doc: 'Дата проводки совпадает с датой документа',
      no_negative_stock: 'Нет отрицательных остатков на складе',
      subconto_filled: 'Аналитика заполнена там, где её требует счёт',
      technical_0000_zero: 'Вспомогательный счёт 0000 закрыт в ноль',
      posted_have_hash: 'У каждого проведённого документа есть хеш',
      hash_matches: 'Хеш документа совпадает с его проводками',
    },
  },
  kk: {
    docType: { opening_balance: 'Бастапқы қалдықтарды енгізу', receipt: 'Тауарлардың түсуі', sale: 'Тауарларды өткізу' },
    docTypeShort: { opening_balance: 'Қалдықтарды енгізу', receipt: 'Түсу', sale: 'Өткізу' },
    status: { draft: 'Жоба', posted: 'Өткізілді', marked_deleted: 'Жоюға белгіленген' },
    journal: {
      title: 'Құжаттар',
      colDate: 'Күні',
      colNumber: 'Нөмірі',
      colType: 'Түрі',
      colCounterparty: 'Контрагент',
      colAmount: 'ҚҚС қосылған сома',
      colStatus: 'Күйі',
      colHash: 'Хеш',
      filterType: 'Құжат түрі',
      filterStatus: 'Күйі',
      allTypes: 'Барлық түрлер',
      allStatuses: 'Барлық күйлер',
      counterpartyFilter: 'Контрагент: {name}',
      clearCounterparty: 'Барлық контрагенттер',
      emptyTitle: 'Әзірге құжат жоқ',
      emptyText: 'Қалдықтарды енгізуден бастаңыз, содан кейін түсімдер мен өткізулерді енгізіңіз.',
      noNumber: 'нөмірсіз',
    },
    doc: {
      newTitle: '{type}: жаңа құжат',
      title: '{type} {number}, {date}',
      notFoundTitle: 'Құжат табылмады',
      notFoundText: 'Ол басқа ұйымға тиесілі немесе сілтеме толық емес болуы мүмкін.',
      unsupportedTitle: 'Құжаттың бұл түрін әзірге ашу мүмкін емес',
      unsupportedText: 'Оның экраны келесі кезеңдердің бірінде қосылады.',
      back: 'Журналға оралу',
      date: 'Күні мен уақыты, Алматы',
      dateInvalid: 'Құжаттың күні мен уақытын көрсетіңіз',
      supplier: 'Жеткізуші',
      buyer: 'Сатып алушы',
      warehouse: 'Қойма',
      vatMode: 'ҚҚС',
      vatModes: { excl: 'Бағаның үстіне', none: 'ҚҚС-сыз' },
      comment: 'Түсініктеме',
      goods: 'Тауарлар',
      accounts: 'Шоттар бойынша қалдықтар',
      accountsHint: '1310, 1320 және 1330 шоттарындағы қорларды тауарлар кестесіне енгізіңіз: олар үшін саны мен қоймасы қажет.',
      colNo: '№',
      colItem: 'Номенклатура',
      colQty: 'Саны',
      colUnit: 'Бірл.',
      colPrice: 'Бағасы',
      colAmount: 'Сомасы',
      colVatRate: 'ҚҚС мөлшерлемесі',
      colVat: 'ҚҚС',
      colTotal: 'Барлығы',
      withVat: 'ҚҚС-мен {sum}',
      colAccount: 'Шот',
      colActions: 'Әрекеттер',
      colSide: 'Жағы',
      colCounterparty: 'Контрагент',
      sideDr: 'Дт',
      sideCr: 'Кт',
      addRow: 'Жол қосу',
      removeRow: '{n}-жолды жою',
      noItems: 'Номенклатурада әлі тауар жоқ.',
      noItemsLink: 'Позициялар қосу',
      net: 'ҚҚС-сыз',
      vat: 'ҚҚС',
      total: 'Барлығы',
      sumDr: 'Дебет',
      sumCr: 'Кредит',
      save: 'Жазу',
      saving: 'Жазылуда',
      post: 'Өткізу',
      posting: 'Өткізілуде',
      unpost: 'Өткізуден бас тарту',
      mark: 'Жоюға белгілеу',
      unmark: 'Белгіні алу',
      working: 'Орындалуда',
      reload: 'Құжатты жаңарту',
      unsaved: 'Жазылмаған өзгерістер бар',
      readOnly: 'Сіз құжатты қарай аласыз. Оны иесі мен бухгалтер өзгертіп, өткізе алады.',
      saved: 'Құжат жазылды.',
      posted: 'Құжат өткізілді.',
      unchanged: 'Құжат осы проводкалармен бұрын өткізілген.',
      unposted: 'Өткізу тоқтатылды, проводкалар жойылды.',
      marked: 'Құжат жоюға белгіленді.',
      unmarked: 'Белгі алынды.',
      hashMatches: 'Сервер хеші {hash} панельмен сәйкес келді.',
      hashDiffers: 'Сервер хеші {hash} панельмен сәйкес келмеді: құжат ашық тұрғанда қалдықтар өзгерді. Төменде сервердің проводкалары көрсетілген.',
      fixIssues: 'Алдымен ескертулерді түзетіңіз: олар проводкалар панелінде көрсетілген.',
      networkNew: 'Сервермен байланыс жоқ. Қайта басыңыз: құжат жазылып үлгерген болса, екіншісі пайда болмайды.',
      alreadySaved: 'Бұл құжат алдыңғы жолы жазылған, содан кейін өзгертілген. Оны тексеріңіз: формадағы соңғы өзгерістер мұнда түскен жоқ.',
      restored: 'Жазылмаған өзгерістеріңіз қалпына келтірілді.',
      outdatedEdits: 'Құжат сіздің жазылмаған өзгерістеріңізден кейін өзгертілген, сондықтан олар қалпына келтірілмеді.',
      discardEdits: 'Өзгерістерімді болдырмау',
      startOver: 'Басынан бастау',
      problems: {
        item: 'Номенклатураны таңдаңыз',
        qty: 'Нөлден үлкен, 3 таңбаға дейін',
        price: '4 таңбаға дейін, сома 17 санға дейін',
        account: 'Шотты таңдаңыз',
        amount: 'Үтірден кейін 2 таңбаға дейін',
      },
    },
    panel: {
      title: 'Проводкалар',
      live: 'өткізуге дейін',
      stored: 'кітапқа жазылған',
      show: 'Көрсету',
      hide: 'Жасыру',
      empty: 'Жолдарды толтырыңыз, проводкалар өткізуге дейін осында көрінеді.',
      fixRows: 'Проводкаларды көру үшін белгіленген жолдарды түзетіңіз.',
      loadingStock: 'Өзіндік құн үшін қалдықтар жүктелуде',
      stockFailed: 'Қалдықтарды жүктеу мүмкін болмады, оларсыз өзіндік құн есептелмейді.',
      retry: 'Қайталау',
      issues: 'Түзету керек: {n}',
      line: '{n}-жол',
      document: 'құжат',
      qty: 'саны {n}',
      hash: 'Қозғалыстар хеші',
      hashHint: 'Сервер проводкаларды өзі қайта есептеп, хешті салыстырады.',
      storedOk: 'Жазылған проводкалар құжат хешімен сәйкес келеді.',
      storedBad: 'Жазылған проводкалар құжат хешімен сәйкес келмейді. Жұмыс үстеліндегі кітаптарды тексеруді ашыңыз.',
      missingRef: 'анықтамалықта жоқ',
    },
    issue: {
      unsupported_doc_type: 'Құжаттың бұл түрі әзірге өткізілмейді',
      no_lines: 'Кемінде бір жол қосыңыз',
      missing_counterparty: 'Контрагентті көрсетіңіз',
      missing_warehouse: 'Қойманы көрсетіңіз',
      missing_item: 'Номенклатураны таңдаңыз',
      service_item_not_supported: 'Қызметтер әзірге өткізілмейді, тауар, материал немесе өнім таңдаңыз',
      qty_invalid: 'Саны нөлден үлкен болуы керек',
      price_invalid: 'Бағасын көрсетіңіз',
      amount_mismatch: 'Сома саны мен бағаның көбейтіндісіне тең емес',
      vat_mismatch: 'ҚҚС мөлшерлемеге сәйкес келмейді',
      vat_not_allowed: 'Бұл құжатта ҚҚС бөлінбейді',
      org_not_vat_payer: 'Ұйымыңыз ҚҚС төлеушісі емес: «ҚҚС-сыз» таңдаңыз',
      unknown_account: 'Шоттар жоспарынан шот таңдаңыз',
      quantitative_account_line: '{account} шоты санымен жүргізіледі: оны тауарлар кестесіне енгізіңіз',
      opening_side_missing: 'Жағын көрсетіңіз: дебет немесе кредит',
      amount_not_positive: 'Сома нөлден үлкен болуы керек',
      insufficient_stock: 'Қоймада {available}, құжатта {requested}',
    },
    error: {
      stale: 'Құжат басқа терезеде өзгертілді. Соңғы нұсқасын көру үшін оны жаңартыңыз.',
      deleted: 'Құжат жоюға белгіленген. Өткізу үшін белгіні алыңыз.',
      immutable: 'Өткізілген құжатты өзгертуге болмайды. Алдымен өткізуден бас тартыңыз.',
      period_locked: 'Бұл құжаттың айы жабылған. Күнін өзгертіңіз немесе иесінен кезеңді ашуын сұраңыз.',
      negative_stock: 'Қоймада тауар жеткіліксіз: бұл әрекеттен кейін қалдық теріс болады.',
      invalid_movements: 'Сервер құжаттың проводкаларын қабылдамады. Бетті жаңартып, қайталап көріңіз.',
      invalid_document: 'Құжатта қателер бар, олар проводкалар панелінде көрсетілген.',
      forbidden: 'Құжаттарды иесі мен бухгалтер өзгертіп, өткізе алады.',
      not_found: 'Құжат табылмады. Ол бұл ұйымда болмауы мүмкін.',
      unauthorized: 'Кіру мерзімі өтті. Қайта кіріңіз.',
      bad_line: 'База {n}-жолды қабылдамады. Номенклатураны, санын және сомасын тексеріңіз.',
      stock_changed: 'Қалдықтар өткізу кезінде өзгерді. «Өткізу» түймесін қайта басыңыз.',
      network: 'Сервермен байланыс жоқ. Құжатты жаңартыңыз: ол сақталып үлгеруі мүмкін.',
      internal: 'Серверде қате болды. Құжатты жаңартып, қайталап көріңіз.',
    },
    osv: {
      title: 'Айналым-сальдо ведомосі',
      colAccount: 'Шот',
      opening: 'Басындағы сальдо',
      turnover: 'Айналымдар',
      closing: 'Соңындағы сальдо',
      dr: 'Дт',
      cr: 'Кт',
      total: 'Барлығы',
      balanced: 'Дт = Кт',
      unbalanced: 'Дт мен Кт тең емес',
      emptyTitle: 'Бұл айда қалдықтар мен айналымдар жоқ',
      emptyText: 'Ведомость өткізілген құжаттармен толтырылады. Басқа айды таңдаңыз немесе құжатты өткізіңіз.',
      openEntries: '{code} шотының қозғалыстарын көрсету: {side}',
    },
    drill: {
      title: '{code} шоты: қозғалыстар, {month}',
      all: 'Барлығы',
      onlyDr: 'Дебет',
      onlyCr: 'Кредит',
      side: 'Шоттың жағы',
      colDate: 'Күні',
      colDocument: 'Құжат',
      colCorr: 'Корр. шот',
      colQty: 'Саны',
      colAnalytics: 'Аналитика',
      colRule: 'Қай ереже бойынша',
      line: '{n}-жол',
      sum: 'Қозғалыстар жиынтығы',
      matches: 'Қозғалыстардың жиынтығы ведомостегі айналымдарға тең.',
      differs: 'Қозғалыстардың жиынтығы ведомостегі айналымдарға тең емес. Бетті жаңартыңыз: деректер өзгерген болуы мүмкін.',
      empty: 'Бұл жағында қозғалыс жоқ.',
    },
    check: {
      posted_have_entries: 'Әр өткізілген құжаттың проводкалары бар',
      entries_belong_to_posted: 'Әр проводка өткізілген құжатқа тиесілі',
      entry_period_matches_doc: 'Проводка күні құжат күнімен сәйкес келеді',
      no_negative_stock: 'Қоймада теріс қалдық жоқ',
      subconto_filled: 'Шот талап ететін жерде аналитика толтырылған',
      technical_0000_zero: 'Көмекші 0000 шоты нөлге жабылған',
      posted_have_hash: 'Әр өткізілген құжаттың хеші бар',
      hash_matches: 'Құжат хеші оның проводкаларымен сәйкес келеді',
    },
  },
  en: {
    docType: { opening_balance: 'Opening balances', receipt: 'Goods receipt', sale: 'Goods sale' },
    docTypeShort: { opening_balance: 'Opening balances', receipt: 'Receipt', sale: 'Sale' },
    status: { draft: 'Draft', posted: 'Posted', marked_deleted: 'Marked for deletion' },
    journal: {
      title: 'Documents',
      colDate: 'Date',
      colNumber: 'Number',
      colType: 'Type',
      colCounterparty: 'Counterparty',
      colAmount: 'Amount with VAT',
      colStatus: 'Status',
      colHash: 'Hash',
      filterType: 'Document type',
      filterStatus: 'Status',
      allTypes: 'All types',
      allStatuses: 'All statuses',
      counterpartyFilter: 'Counterparty: {name}',
      clearCounterparty: 'All counterparties',
      emptyTitle: 'No documents yet',
      emptyText: 'Start with opening balances, then enter receipts and sales.',
      noNumber: 'no number',
    },
    doc: {
      newTitle: '{type}: new document',
      title: '{type} {number} of {date}',
      notFoundTitle: 'Document not found',
      notFoundText: 'It may belong to another organization, or the link is incomplete.',
      unsupportedTitle: 'This document type cannot be opened yet',
      unsupportedText: 'Its screen will appear at one of the next stages.',
      back: 'Back to the journal',
      date: 'Date and time, Almaty',
      dateInvalid: 'Enter the document date and time',
      supplier: 'Supplier',
      buyer: 'Customer',
      warehouse: 'Warehouse',
      vatMode: 'VAT',
      vatModes: { excl: 'On top of the price', none: 'No VAT' },
      comment: 'Comment',
      goods: 'Goods',
      accounts: 'Account balances',
      accountsHint: 'Enter stock on accounts 1310, 1320 and 1330 in the goods table: it needs a quantity and a warehouse.',
      colNo: 'No.',
      colItem: 'Item',
      colQty: 'Quantity',
      colUnit: 'Unit',
      colPrice: 'Price',
      colAmount: 'Amount',
      colVatRate: 'VAT rate',
      colVat: 'VAT',
      colTotal: 'Total',
      withVat: 'with VAT {sum}',
      colAccount: 'Account',
      colActions: 'Actions',
      colSide: 'Side',
      colCounterparty: 'Counterparty',
      sideDr: 'Dr',
      sideCr: 'Cr',
      addRow: 'Add row',
      removeRow: 'Remove row {n}',
      noItems: 'There are no items yet.',
      noItemsLink: 'Add items',
      net: 'Net',
      vat: 'VAT',
      total: 'Total',
      sumDr: 'Debit',
      sumCr: 'Credit',
      save: 'Save',
      saving: 'Saving',
      post: 'Post',
      posting: 'Posting',
      unpost: 'Unpost',
      mark: 'Mark for deletion',
      unmark: 'Remove the mark',
      working: 'Working',
      reload: 'Reload the document',
      unsaved: 'There are unsaved changes',
      readOnly: 'You can view the document. The owner and the accountant can change and post it.',
      saved: 'Document saved.',
      posted: 'Document posted.',
      unchanged: 'The document was already posted with the same postings.',
      unposted: 'The document is unposted and its postings are removed.',
      marked: 'The document is marked for deletion.',
      unmarked: 'The mark is removed.',
      hashMatches: 'Server hash {hash} matches the panel.',
      hashDiffers: 'Server hash {hash} does not match the panel: stock changed while the document was open. The postings below come from the server.',
      fixIssues: 'Fix the remarks first: they are listed in the postings panel.',
      networkNew: 'No connection to the server. Press the button again: if the document was already saved, a second one will not appear.',
      alreadySaved: 'This document was saved on the previous attempt and has been changed since. Check it: your latest edits in the form are not included.',
      restored: 'Your unsaved changes are restored.',
      outdatedEdits: 'The document was changed after your unsaved edits, so they were not restored.',
      discardEdits: 'Discard my changes',
      startOver: 'Start over',
      problems: {
        item: 'Choose an item',
        qty: 'Above zero, up to 3 decimals, no commas',
        price: 'Up to 4 decimals, no commas, amount up to 17 digits',
        account: 'Choose an account',
        amount: 'Up to 2 decimals, no commas',
      },
    },
    panel: {
      title: 'Postings',
      live: 'before posting',
      stored: 'recorded in the ledger',
      show: 'Show',
      hide: 'Hide',
      empty: 'Fill in the rows and the postings appear here before you post.',
      fixRows: 'Fix the marked rows to see the postings.',
      loadingStock: 'Loading stock to work out the cost',
      stockFailed: 'Could not load stock, and the cost cannot be worked out without it.',
      retry: 'Try again',
      issues: 'To fix: {n}',
      line: 'row {n}',
      document: 'document',
      qty: 'quantity {n}',
      hash: 'Movement hash',
      hashHint: 'The server rebuilds the postings itself and compares the hash.',
      storedOk: 'The recorded postings match the document hash.',
      storedBad: 'The recorded postings do not match the document hash. Open the books check on the desk.',
      missingRef: 'not in the directory',
    },
    issue: {
      unsupported_doc_type: 'This document type cannot be posted yet',
      no_lines: 'Add at least one row',
      missing_counterparty: 'Choose a counterparty',
      missing_warehouse: 'Choose a warehouse',
      missing_item: 'Choose an item',
      service_item_not_supported: 'Services cannot be posted yet; choose goods, a material or a product',
      qty_invalid: 'Quantity must be above zero',
      price_invalid: 'Enter a price',
      amount_mismatch: 'The amount is not quantity times price',
      vat_mismatch: 'VAT does not match the rate',
      vat_not_allowed: 'VAT is not shown separately in this document',
      org_not_vat_payer: 'Your organization is not a VAT payer: choose "No VAT"',
      unknown_account: 'Choose an account from the chart of accounts',
      quantitative_account_line: 'Account {account} is kept with quantities: enter it in the goods table',
      opening_side_missing: 'Choose a side: debit or credit',
      amount_not_positive: 'The amount must be above zero',
      insufficient_stock: 'In stock {available}, in the document {requested}',
    },
    error: {
      stale: 'The document was changed in another window. Reload it to see the latest version.',
      deleted: 'The document is marked for deletion. Remove the mark to post it.',
      immutable: 'A posted document cannot be changed. Unpost it first.',
      period_locked: 'The month of this document is closed. Change the date or ask the owner to open the period.',
      negative_stock: 'There is not enough stock: this action would make the balance negative.',
      invalid_movements: 'The server did not accept the postings. Reload the page and try again.',
      invalid_document: 'The document has errors; they are listed in the postings panel.',
      forbidden: 'Only the owner and the accountant can change and post documents.',
      not_found: 'Document not found. It may not be in this organization.',
      unauthorized: 'Your session has expired. Sign in again.',
      bad_line: 'The database did not accept row {n}. Check the item, quantity and amount.',
      stock_changed: 'Stock was changing while the document was being posted. Press "Post" again.',
      network: 'No connection to the server. Reload the document: it may have been saved already.',
      internal: 'Something went wrong on the server. Reload the document and try again.',
    },
    osv: {
      title: 'Trial balance',
      colAccount: 'Account',
      opening: 'Opening balance',
      turnover: 'Turnover',
      closing: 'Closing balance',
      dr: 'Dr',
      cr: 'Cr',
      total: 'Total',
      balanced: 'Dr = Cr',
      unbalanced: 'Dr does not equal Cr',
      emptyTitle: 'No balances or turnover this month',
      emptyText: 'Posted documents fill the trial balance. Choose another month or post a document.',
      openEntries: 'Show movements of account {code}: {side}',
    },
    drill: {
      title: 'Account {code}: movements for {month}',
      all: 'All',
      onlyDr: 'Debit',
      onlyCr: 'Credit',
      side: 'Account side',
      colDate: 'Date',
      colDocument: 'Document',
      colCorr: 'Corr. account',
      colQty: 'Quantity',
      colAnalytics: 'Analytics',
      colRule: 'By which rule',
      line: 'row {n}',
      sum: 'Total movements',
      matches: 'The movements add up to the turnover in the trial balance.',
      differs: 'The movements do not add up to the turnover. Reload the page: the data may have changed.',
      empty: 'There are no movements on this side.',
    },
    check: {
      posted_have_entries: 'Every posted document has postings',
      entries_belong_to_posted: 'Every posting belongs to a posted document',
      entry_period_matches_doc: 'The posting date matches the document date',
      no_negative_stock: 'There is no negative stock',
      subconto_filled: 'Analytics are filled in wherever the account needs them',
      technical_0000_zero: 'Technical account 0000 is closed to zero',
      posted_have_hash: 'Every posted document has a hash',
      hash_matches: 'The document hash matches its postings',
    },
  },
}

const API_ERRORS: Record<string, LedgerError> = {
  stale: 'stale',
  deleted: 'deleted',
  immutable: 'immutable',
  period_locked: 'period_locked',
  negative_stock: 'negative_stock',
  invalid_movements: 'invalid_movements',
  invalid_document: 'invalid_document',
  stock_changed: 'stock_changed',
  forbidden: 'forbidden',
  not_found: 'not_found',
  unauthorized: 'unauthorized',
  network: 'network',
  // Ошибки прямых RPC и записи в таблицы (CrmRpcError.code)
  CRM_PERIOD_LOCKED: 'period_locked',
  CRM_DOC_IMMUTABLE: 'immutable',
  CRM_DOC_NOT_FOUND: 'not_found',
  CRM_DOC_DELETED: 'deleted',
  CRM_FORBIDDEN: 'forbidden',
  CRM_BAD_LINE: 'bad_line',
  '42501': 'forbidden',
}

/** Код ответа или RPC → ключ текста; незнакомый код показывается как внутренняя ошибка. */
export function ledgerError(code: string | null): LedgerError {
  return code !== null && Object.hasOwn(API_ERRORS, code) ? API_ERRORS[code] : 'internal'
}
