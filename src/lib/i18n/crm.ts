// src/lib/i18n/crm.ts
// Тексты CRM: общие, рабочий стол, контрагенты, номенклатура. Учёт (документы, проводки, ОСВ)
// лежит в crmLedger.ts. Правила: без длинных тире и эмодзи; kk ждёт вычитки основателя.

import type { KgdBand, KgdFlag } from '@/lib/crm/kgdRisk'
import type { CounterpartyKind } from '@/lib/crm/client/types'
import type { ItemKind, Lang, VatRateCode } from '@/lib/crm/types'
import type { BinValidationError } from '@/lib/kzIdentifiers'

/** Подстановка {имя} в шаблон. */
export function fill(template: string, params: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (whole, key: string) =>
    Object.hasOwn(params, key) ? String(params[key]) : whole,
  )
}

export interface CrmText {
  months: readonly string[]
  common: {
    save: string
    saving: string
    cancel: string
    close: string
    choose: string
    required: string
    nothingFound: string
    saveFailed: string
    forbidden: string
    network: string
    prevMonth: string
    nextMonth: string
    month: string
    allMonths: string
    count: string
    noRightsTitle: string
    noRightsText: string
  }
  workspace: { org: string; bin: string; noOrgTitle: string; noOrgText: string }
  desk: {
    title: string
    balancesAt: string
    cash: string
    cashSub: string
    receivables: string
    receivablesSub: string
    payables: string
    payablesSub: string
    inventory: string
    inventorySub: string
    revenue: string
    revenueSub: string
    cogs: string
    cogsSub: string
    profit: string
    profitSub: string
    documents: string
    noDocuments: string
    allDocuments: string
    openOsv: string
    emptyTitle: string
    emptyText: string
    emptyAction: string
    booksOk: string
    booksBad: string
    booksRunning: string
    booksFailed: string
    booksPassed: string
    booksShow: string
    booksHide: string
    booksRetry: string
    booksNote: string
    problems: string
    openDocument: string
  }
  cp: {
    title: string
    add: string
    searchPh: string
    colName: string
    colBin: string
    colVat: string
    colKgd: string
    emptyTitle: string
    emptyText: string
    vatYes: string
    vatNo: string
    vatUnknown: string
    band: Record<KgdBand, string>
    flag: Record<KgdFlag, string>
    notChecked: string
    checkedAt: string
    formTitle: string
    kind: string
    kinds: Record<CounterpartyKind, string>
    bin: string
    binHint: string
    binError: Record<BinValidationError, string>
    fillByBin: string
    filling: string
    filled: string
    notFound: string
    unavailable: string
    rateLimited: string
    lookupFailed: string
    existing: string
    showExisting: string
    duplicate: string
    name: string
    vat: string
    country: string
    countryHint: string
    foreignTaxId: string
    address: string
    director: string
    added: string
  }
  items: {
    title: string
    add: string
    searchPh: string
    colName: string
    colSku: string
    colKind: string
    colUnit: string
    colAccount: string
    colVat: string
    emptyTitle: string
    emptyText: string
    kinds: Record<ItemKind, string>
    rates: Record<VatRateCode, string>
    formTitle: string
    name: string
    kind: string
    unit: string
    account: string
    accountHint: string
    vat: string
    sku: string
    serviceHint: string
    added: string
  }
}

export const CRM_TEXT: Record<Lang, CrmText> = {
  ru: {
    months: ['Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь', 'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь'],
    common: {
      save: 'Сохранить',
      saving: 'Сохраняем',
      cancel: 'Отмена',
      close: 'Закрыть',
      choose: 'Выберите',
      required: 'Заполните это поле',
      nothingFound: 'По вашему запросу ничего нет. Измените поиск или фильтры.',
      saveFailed: 'Не удалось сохранить. Проверьте интернет и попробуйте ещё раз.',
      forbidden: 'У вашей роли нет права на это действие.',
      network: 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.',
      prevMonth: 'Предыдущий месяц',
      nextMonth: 'Следующий месяц',
      month: 'Месяц',
      allMonths: 'Все месяцы',
      count: 'Всего: {n}',
      noRightsTitle: 'Этот раздел закрыт для вашей роли',
      noRightsText: 'Учёт видят владелец, администратор и бухгалтер. Попросите владельца организации выдать роль.',
    },
    workspace: {
      org: 'Организация',
      bin: 'БИН/ИИН',
      noOrgTitle: 'Нет доступа к организации',
      noOrgText: 'Ваше участие в организации отключено. Обратитесь к её владельцу.',
    },
    desk: {
      title: 'Рабочий стол',
      balancesAt: 'Остатки на {date}, обороты за месяц',
      cash: 'Деньги',
      cashSub: 'касса и счета: 1010, 1030',
      receivables: 'Нам должны',
      receivablesSub: 'покупатели: 1210',
      payables: 'Мы должны',
      payablesSub: 'поставщики: 3310',
      inventory: 'Запасы',
      inventorySub: 'по себестоимости: 1310, 1320, 1330',
      revenue: 'Выручка',
      revenueSub: 'без НДС: 6010',
      cogs: 'Себестоимость',
      cogsSub: 'проданных товаров: 7010',
      profit: 'Валовая прибыль',
      profitSub: 'выручка минус себестоимость',
      documents: 'Документы месяца',
      noDocuments: 'В этом месяце документов ещё нет.',
      allDocuments: 'Весь журнал',
      openOsv: 'Открыть ОСВ',
      emptyTitle: 'Учёт ещё пуст',
      emptyText: 'Начните с остатков: деньги, товары и долги на дату старта. Потом вводите поступления и реализации, проводки появятся сами.',
      emptyAction: 'Ввести начальные остатки',
      booksOk: 'Книги сходятся',
      booksBad: 'Книги не сходятся',
      booksRunning: 'Сверяем книги',
      booksFailed: 'Сверка не выполнилась',
      booksPassed: 'пройдено проверок: {ok} из {total}',
      booksShow: 'Показать проверки',
      booksHide: 'Скрыть проверки',
      booksRetry: 'Сверить ещё раз',
      booksNote: 'Хеш движений сверяется у последних 200 проведённых документов, остальные проверки охватывают всю базу.',
      problems: 'найдено: {n}',
      openDocument: 'документ',
    },
    cp: {
      title: 'Контрагенты',
      add: 'Добавить контрагента',
      searchPh: 'Название или БИН/ИИН',
      colName: 'Название',
      colBin: 'БИН/ИИН',
      colVat: 'НДС',
      colKgd: 'Проверка КГД',
      emptyTitle: 'Контрагентов пока нет',
      emptyText: 'Введите БИН, и карточка заполнится из открытых реестров вместе с проверкой КГД.',
      vatYes: 'Плательщик',
      vatNo: 'Не плательщик',
      vatUnknown: 'Не указано',
      band: { clean: 'Без замечаний', warning: 'Есть замечание', critical: 'Высокий риск', unknown: 'Данные неполные' },
      flag: { unreliable: 'неблагонадёжный', liquidating: 'ликвидируется', arrear: 'налоговый долг {sum}' },
      notChecked: 'Не проверялся',
      checkedAt: 'проверено {date}',
      formTitle: 'Новый контрагент',
      kind: 'Вид',
      kinds: { legal: 'Юридическое лицо', ip: 'ИП', person: 'Физическое лицо', foreign: 'Иностранная компания' },
      bin: 'БИН/ИИН',
      binHint: '12 цифр',
      binError: {
        empty: 'Введите БИН или ИИН',
        length: 'В БИН и ИИН ровно 12 цифр',
        chars: 'БИН и ИИН состоят только из цифр',
        checksum: 'Такого номера не бывает: не сходится контрольная цифра',
      },
      fillByBin: 'Заполнить по БИН',
      filling: 'Ищем в реестрах',
      filled: 'Карточка заполнена из реестров. Проверьте и сохраните.',
      notFound: 'В реестрах такого номера нет. Заполните карточку вручную.',
      unavailable: 'Реестр не отвечает. Попробуйте позже или заполните карточку вручную.',
      rateLimited: 'Слишком много проверок подряд. Попробуйте через час или заполните карточку вручную.',
      lookupFailed: 'Не удалось получить данные. Попробуйте ещё раз или заполните карточку вручную.',
      existing: 'Этот контрагент уже есть в списке.',
      showExisting: 'Показать в списке',
      duplicate: 'Контрагент с таким БИН/ИИН уже есть в списке.',
      name: 'Название',
      vat: 'Плательщик НДС',
      country: 'Код страны',
      countryHint: 'две латинские буквы, например CN',
      foreignTaxId: 'Налоговый номер в своей стране',
      address: 'Адрес',
      director: 'Руководитель',
      added: 'Контрагент добавлен: {name}',
    },
    items: {
      title: 'Номенклатура',
      add: 'Добавить позицию',
      searchPh: 'Название или артикул',
      colName: 'Название',
      colSku: 'Артикул',
      colKind: 'Вид',
      colUnit: 'Ед.',
      colAccount: 'Счёт',
      colVat: 'НДС',
      emptyTitle: 'Номенклатура пуста',
      emptyText: 'Добавьте товары, материалы и готовую продукцию. Счёт учёта подставится по виду позиции.',
      kinds: { goods: 'Товар', material: 'Материал', product: 'Готовая продукция', service: 'Услуга' },
      rates: { vat16: 'НДС 16%', vat0: 'НДС 0%', novat: 'Без НДС' },
      formTitle: 'Новая позиция',
      name: 'Название',
      kind: 'Вид',
      unit: 'Единица измерения',
      account: 'Счёт учёта',
      accountHint: 'на этом счёте хранится остаток',
      vat: 'Ставка НДС',
      sku: 'Артикул',
      serviceHint: 'Услугу можно завести уже сейчас. В документы учёта услуги добавятся на следующем этапе.',
      added: 'Позиция добавлена: {name}',
    },
  },
  kk: {
    months: ['Қаңтар', 'Ақпан', 'Наурыз', 'Сәуір', 'Мамыр', 'Маусым', 'Шілде', 'Тамыз', 'Қыркүйек', 'Қазан', 'Қараша', 'Желтоқсан'],
    common: {
      save: 'Сақтау',
      saving: 'Сақталуда',
      cancel: 'Бас тарту',
      close: 'Жабу',
      choose: 'Таңдаңыз',
      required: 'Бұл өрісті толтырыңыз',
      nothingFound: 'Сұрауыңыз бойынша ештеңе табылмады. Іздеуді немесе сүзгілерді өзгертіңіз.',
      saveFailed: 'Сақтау мүмкін болмады. Интернетті тексеріп, қайталап көріңіз.',
      forbidden: 'Рөліңіздің бұл әрекетке құқығы жоқ.',
      network: 'Сервермен байланыс жоқ. Интернетті тексеріп, қайталап көріңіз.',
      prevMonth: 'Алдыңғы ай',
      nextMonth: 'Келесі ай',
      month: 'Ай',
      allMonths: 'Барлық айлар',
      count: 'Барлығы: {n}',
      noRightsTitle: 'Бұл бөлім сіздің рөліңіз үшін жабық',
      noRightsText: 'Есепті иесі, әкімші және бухгалтер көреді. Ұйым иесінен рөл беруін сұраңыз.',
    },
    workspace: {
      org: 'Ұйым',
      bin: 'БСН/ЖСН',
      noOrgTitle: 'Ұйымға қолжетімділік жоқ',
      noOrgText: 'Ұйымдағы қатысуыңыз өшірілген. Ұйым иесіне хабарласыңыз.',
    },
    desk: {
      title: 'Жұмыс үстелі',
      balancesAt: '{date} күнгі қалдықтар, ай ішіндегі айналымдар',
      cash: 'Ақша',
      cashSub: 'касса және шоттар: 1010, 1030',
      receivables: 'Бізге берешек',
      receivablesSub: 'сатып алушылар: 1210',
      payables: 'Біздің берешек',
      payablesSub: 'жеткізушілер: 3310',
      inventory: 'Қорлар',
      inventorySub: 'өзіндік құны бойынша: 1310, 1320, 1330',
      revenue: 'Түсім',
      revenueSub: 'ҚҚС-сыз: 6010',
      cogs: 'Өзіндік құн',
      cogsSub: 'сатылған тауарлар: 7010',
      profit: 'Жалпы пайда',
      profitSub: 'түсімнен өзіндік құнды шегергенде',
      documents: 'Айдың құжаттары',
      noDocuments: 'Бұл айда әлі құжат жоқ.',
      allDocuments: 'Толық журнал',
      openOsv: 'Айналым-сальдо ведомосін ашу',
      emptyTitle: 'Есеп әлі бос',
      emptyText: 'Қалдықтардан бастаңыз: бастау күніндегі ақша, тауарлар және берешектер. Содан кейін түсімдер мен сатуларды енгізіңіз, проводкалар өздігінен пайда болады.',
      emptyAction: 'Бастапқы қалдықтарды енгізу',
      booksOk: 'Кітаптар сәйкес келеді',
      booksBad: 'Кітаптар сәйкес келмейді',
      booksRunning: 'Кітаптар салыстырылуда',
      booksFailed: 'Салыстыру орындалмады',
      booksPassed: 'өткен тексерулер: {total} ішінен {ok}',
      booksShow: 'Тексерулерді көрсету',
      booksHide: 'Тексерулерді жасыру',
      booksRetry: 'Қайта салыстыру',
      booksNote: 'Қозғалыстар хеші соңғы 200 өткізілген құжатта салыстырылады, қалған тексерулер бүкіл базаны қамтиды.',
      problems: 'табылды: {n}',
      openDocument: 'құжат',
    },
    cp: {
      title: 'Контрагенттер',
      add: 'Контрагент қосу',
      searchPh: 'Атауы немесе БСН/ЖСН',
      colName: 'Атауы',
      colBin: 'БСН/ЖСН',
      colVat: 'ҚҚС',
      colKgd: 'МКК тексеруі',
      emptyTitle: 'Әзірге контрагент жоқ',
      emptyText: 'БСН енгізіңіз, карточка ашық тізілімдерден МКК тексеруімен бірге толтырылады.',
      vatYes: 'Төлеуші',
      vatNo: 'Төлеуші емес',
      vatUnknown: 'Көрсетілмеген',
      band: { clean: 'Ескерту жоқ', warning: 'Ескерту бар', critical: 'Тәуекелі жоғары', unknown: 'Деректер толық емес' },
      flag: { unreliable: 'жосықсыз', liquidating: 'таратылуда', arrear: 'салық берешегі {sum}' },
      notChecked: 'Тексерілмеген',
      checkedAt: '{date} тексерілді',
      formTitle: 'Жаңа контрагент',
      kind: 'Түрі',
      kinds: { legal: 'Заңды тұлға', ip: 'ЖК', person: 'Жеке тұлға', foreign: 'Шетелдік компания' },
      bin: 'БСН/ЖСН',
      binHint: '12 таңба',
      binError: {
        empty: 'БСН немесе ЖСН енгізіңіз',
        length: 'БСН мен ЖСН дәл 12 таңбадан тұрады',
        chars: 'БСН мен ЖСН тек сандардан тұрады',
        checksum: 'Мұндай нөмір болмайды: бақылау саны сәйкес келмейді',
      },
      fillByBin: 'БСН бойынша толтыру',
      filling: 'Тізілімдерден іздеудеміз',
      filled: 'Карточка тізілімдерден толтырылды. Тексеріп, сақтаңыз.',
      notFound: 'Тізілімдерде мұндай нөмір жоқ. Карточканы қолмен толтырыңыз.',
      unavailable: 'Тізілім жауап бермейді. Кейінірек көріңіз немесе карточканы қолмен толтырыңыз.',
      rateLimited: 'Қатарынан тым көп тексеру жасалды. Бір сағаттан кейін көріңіз немесе карточканы қолмен толтырыңыз.',
      lookupFailed: 'Деректерді алу мүмкін болмады. Қайталап көріңіз немесе карточканы қолмен толтырыңыз.',
      existing: 'Бұл контрагент тізімде бар.',
      showExisting: 'Тізімнен көрсету',
      duplicate: 'Мұндай БСН/ЖСН бар контрагент тізімде бар.',
      name: 'Атауы',
      vat: 'ҚҚС төлеушісі',
      country: 'Ел коды',
      countryHint: 'екі латын әрпі, мысалы CN',
      foreignTaxId: 'Өз еліндегі салық нөмірі',
      address: 'Мекенжайы',
      director: 'Басшысы',
      added: 'Контрагент қосылды: {name}',
    },
    items: {
      title: 'Номенклатура',
      add: 'Позиция қосу',
      searchPh: 'Атауы немесе артикулы',
      colName: 'Атауы',
      colSku: 'Артикул',
      colKind: 'Түрі',
      colUnit: 'Бірл.',
      colAccount: 'Шот',
      colVat: 'ҚҚС',
      emptyTitle: 'Номенклатура бос',
      emptyText: 'Тауарларды, материалдарды және дайын өнімді қосыңыз. Есеп шоты позиция түріне қарай өзі қойылады.',
      kinds: { goods: 'Тауар', material: 'Материал', product: 'Дайын өнім', service: 'Қызмет' },
      rates: { vat16: 'ҚҚС 16%', vat0: 'ҚҚС 0%', novat: 'ҚҚС-сыз' },
      formTitle: 'Жаңа позиция',
      name: 'Атауы',
      kind: 'Түрі',
      unit: 'Өлшем бірлігі',
      account: 'Есеп шоты',
      accountHint: 'қалдық осы шотта сақталады',
      vat: 'ҚҚС мөлшерлемесі',
      sku: 'Артикул',
      serviceHint: 'Қызметті қазірдің өзінде енгізуге болады. Есеп құжаттарына қызметтер келесі кезеңде қосылады.',
      added: 'Позиция қосылды: {name}',
    },
  },
  en: {
    months: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
    common: {
      save: 'Save',
      saving: 'Saving',
      cancel: 'Cancel',
      close: 'Close',
      choose: 'Choose',
      required: 'Fill in this field',
      nothingFound: 'Nothing matches. Change the search or the filters.',
      saveFailed: 'Could not save. Check your connection and try again.',
      forbidden: 'Your role does not allow this action.',
      network: 'No connection to the server. Check your internet and try again.',
      prevMonth: 'Previous month',
      nextMonth: 'Next month',
      month: 'Month',
      allMonths: 'All months',
      count: 'Total: {n}',
      noRightsTitle: 'This section is closed for your role',
      noRightsText: 'Accounting is visible to the owner, an admin and an accountant. Ask the organization owner for a role.',
    },
    workspace: {
      org: 'Organization',
      bin: 'BIN/IIN',
      noOrgTitle: 'No access to the organization',
      noOrgText: 'Your membership in the organization is turned off. Contact its owner.',
    },
    desk: {
      title: 'Desk',
      balancesAt: 'Balances as of {date}, turnover for the month',
      cash: 'Cash',
      cashSub: 'on hand and in banks: 1010, 1030',
      receivables: 'Owed to us',
      receivablesSub: 'customers: 1210',
      payables: 'We owe',
      payablesSub: 'suppliers: 3310',
      inventory: 'Stock',
      inventorySub: 'at cost: 1310, 1320, 1330',
      revenue: 'Revenue',
      revenueSub: 'net of VAT: 6010',
      cogs: 'Cost of sales',
      cogsSub: 'goods sold: 7010',
      profit: 'Gross profit',
      profitSub: 'revenue less cost of sales',
      documents: 'Documents this month',
      noDocuments: 'No documents this month yet.',
      allDocuments: 'Full journal',
      openOsv: 'Open trial balance',
      emptyTitle: 'The books are still empty',
      emptyText: 'Start with opening balances: cash, stock and debts on your start date. Then enter receipts and sales, and the postings appear on their own.',
      emptyAction: 'Enter opening balances',
      booksOk: 'The books balance',
      booksBad: 'The books do not balance',
      booksRunning: 'Checking the books',
      booksFailed: 'The check did not run',
      booksPassed: 'checks passed: {ok} of {total}',
      booksShow: 'Show checks',
      booksHide: 'Hide checks',
      booksRetry: 'Check again',
      booksNote: 'The movement hash is verified for the last 200 posted documents; the other checks cover the whole database.',
      problems: 'found: {n}',
      openDocument: 'document',
    },
    cp: {
      title: 'Counterparties',
      add: 'Add counterparty',
      searchPh: 'Name or BIN/IIN',
      colName: 'Name',
      colBin: 'BIN/IIN',
      colVat: 'VAT',
      colKgd: 'Tax authority check',
      emptyTitle: 'No counterparties yet',
      emptyText: 'Enter a BIN and the card fills in from public registers together with the tax authority check.',
      vatYes: 'VAT payer',
      vatNo: 'Not a VAT payer',
      vatUnknown: 'Not set',
      band: { clean: 'No remarks', warning: 'Has a remark', critical: 'High risk', unknown: 'Incomplete data' },
      flag: { unreliable: 'unreliable taxpayer', liquidating: 'in liquidation', arrear: 'tax debt {sum}' },
      notChecked: 'Not checked',
      checkedAt: 'checked {date}',
      formTitle: 'New counterparty',
      kind: 'Type',
      kinds: { legal: 'Company', ip: 'Sole proprietor', person: 'Individual', foreign: 'Foreign company' },
      bin: 'BIN/IIN',
      binHint: '12 digits',
      binError: {
        empty: 'Enter a BIN or IIN',
        length: 'A BIN or IIN has exactly 12 digits',
        chars: 'A BIN or IIN contains digits only',
        checksum: 'This number cannot exist: the check digit is wrong',
      },
      fillByBin: 'Fill in by BIN',
      filling: 'Searching the registers',
      filled: 'The card is filled in from the registers. Review it and save.',
      notFound: 'The registers do not have this number. Fill in the card by hand.',
      unavailable: 'The register is not responding. Try later or fill in the card by hand.',
      rateLimited: 'Too many checks in a row. Try again in an hour or fill in the card by hand.',
      lookupFailed: 'Could not get the data. Try again or fill in the card by hand.',
      existing: 'This counterparty is already on the list.',
      showExisting: 'Show on the list',
      duplicate: 'A counterparty with this BIN/IIN is already on the list.',
      name: 'Name',
      vat: 'VAT payer',
      country: 'Country code',
      countryHint: 'two Latin letters, for example CN',
      foreignTaxId: 'Tax number in its own country',
      address: 'Address',
      director: 'Director',
      added: 'Counterparty added: {name}',
    },
    items: {
      title: 'Items',
      add: 'Add item',
      searchPh: 'Name or SKU',
      colName: 'Name',
      colSku: 'SKU',
      colKind: 'Type',
      colUnit: 'Unit',
      colAccount: 'Account',
      colVat: 'VAT',
      emptyTitle: 'No items yet',
      emptyText: 'Add goods, materials and finished products. The stock account is filled in by item type.',
      kinds: { goods: 'Goods', material: 'Material', product: 'Finished product', service: 'Service' },
      rates: { vat16: 'VAT 16%', vat0: 'VAT 0%', novat: 'No VAT' },
      formTitle: 'New item',
      name: 'Name',
      kind: 'Type',
      unit: 'Unit of measure',
      account: 'Stock account',
      accountHint: 'the balance is kept on this account',
      vat: 'VAT rate',
      sku: 'SKU',
      serviceHint: 'You can add a service now. Services will be available in accounting documents at the next stage.',
      added: 'Item added: {name}',
    },
  },
}
