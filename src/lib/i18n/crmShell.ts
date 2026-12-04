// src/lib/i18n/crmShell.ts
// Тексты рабочей рамки CRM: верхняя строка, быстрый переход (Ctrl K), строка состояния.
// Правила: без длинных тире и эмодзи; kk ждёт вычитки основателя.

import type { CrmRole } from '@/lib/crm/client/types'
import type { Lang } from '@/lib/crm/types'

export interface CrmShellText {
  search: string
  searchShort: string
  period: string
  palette: {
    title: string
    input: string
    sections: string
    actions: string
    counterparties: string
    documents: string
    items: string
    empty: string
    searching: string
    cpHint: string
    itemHint: string
    keys: string
    failed: string
  }
  actions: { receipt: string; sale: string; opening: string }
  status: { base: string; role: string; period: string; adminOnly: string }
  roles: Record<CrmRole, string>
}

export const CRM_SHELL_TEXT: Record<Lang, CrmShellText> = {
  ru: {
    search: 'Раздел, контрагент, документ, БИН',
    searchShort: 'Поиск',
    period: 'Период',
    palette: {
      title: 'Быстрый переход',
      input: 'Раздел, контрагент, номер документа или товар',
      sections: 'Разделы',
      actions: 'Создать',
      counterparties: 'Контрагенты',
      documents: 'Документы',
      items: 'Номенклатура',
      empty: 'Ничего не нашлось. Номер документа ищется по цифрам, например 00012.',
      searching: 'Ищем документы',
      cpHint: 'документы контрагента',
      itemHint: 'открыть в номенклатуре',
      keys: 'Стрелки выбирают, Enter открывает, Esc закрывает',
      failed: 'Документы не нашлись из-за связи. Разделы и справочники ниже работают.',
    },
    actions: { receipt: 'Новое поступление', sale: 'Новая реализация', opening: 'Ввод начальных остатков' },
    status: { base: 'База', role: 'Роль', period: 'Период', adminOnly: 'CRM пока видна только администраторам' },
    roles: {
      owner: 'владелец', admin: 'администратор', accountant: 'бухгалтер', hr: 'кадры', sales: 'продажи',
      production: 'производство', approver: 'согласующий', viewer: 'наблюдатель',
    },
  },
  kk: {
    search: 'Бөлім, контрагент, құжат, БСН',
    searchShort: 'Іздеу',
    period: 'Кезең',
    palette: {
      title: 'Жылдам өту',
      input: 'Бөлім, контрагент, құжат нөмірі немесе тауар',
      sections: 'Бөлімдер',
      actions: 'Құру',
      counterparties: 'Контрагенттер',
      documents: 'Құжаттар',
      items: 'Номенклатура',
      empty: 'Ештеңе табылмады. Құжат нөмірі цифрлар бойынша ізделеді, мысалы 00012.',
      searching: 'Құжаттарды іздеп жатырмыз',
      cpHint: 'контрагенттің құжаттары',
      itemHint: 'номенклатурада ашу',
      keys: 'Бағдаршалар таңдайды, Enter ашады, Esc жабады',
      failed: 'Байланысқа байланысты құжаттар табылмады. Төмендегі бөлімдер мен анықтамалықтар жұмыс істейді.',
    },
    actions: { receipt: 'Жаңа түсім', sale: 'Жаңа өткізу', opening: 'Бастапқы қалдықтарды енгізу' },
    status: { base: 'База', role: 'Рөл', period: 'Кезең', adminOnly: 'CRM әзірге тек әкімшілерге көрінеді' },
    roles: {
      owner: 'иесі', admin: 'әкімші', accountant: 'бухгалтер', hr: 'кадрлар', sales: 'сатылым',
      production: 'өндіріс', approver: 'келісуші', viewer: 'бақылаушы',
    },
  },
  en: {
    search: 'Section, counterparty, document, BIN',
    searchShort: 'Search',
    period: 'Period',
    palette: {
      title: 'Quick jump',
      input: 'Section, counterparty, document number or item',
      sections: 'Sections',
      actions: 'Create',
      counterparties: 'Counterparties',
      documents: 'Documents',
      items: 'Items',
      empty: 'Nothing found. Document numbers are matched by digits, for example 00012.',
      searching: 'Searching documents',
      cpHint: 'counterparty documents',
      itemHint: 'open in items',
      keys: 'Arrows select, Enter opens, Esc closes',
      failed: 'Documents could not be searched: no connection. Sections and references below still work.',
    },
    actions: { receipt: 'New receipt', sale: 'New sale', opening: 'Opening balances' },
    status: { base: 'Company', role: 'Role', period: 'Period', adminOnly: 'CRM is visible to administrators only for now' },
    roles: {
      owner: 'owner', admin: 'administrator', accountant: 'accountant', hr: 'HR', sales: 'sales',
      production: 'production', approver: 'approver', viewer: 'viewer',
    },
  },
}
