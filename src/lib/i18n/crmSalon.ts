// Тексты страницы CRM «Из салона» (визиты салона → черновики реализации).
// kk и en написаны моделью: kk перед открытием не админам вычитывает носитель.
import type { Lang } from '@/lib/crm/types'

export interface CrmSalonText {
  title: string
  subtitle: string
  noSalonTitle: string
  noSalonText: string
  vatPayer: string
  pendingTitle: string
  pendingEmpty: string
  doneTitle: string
  colDate: string
  colClient: string
  colService: string
  colAmount: string
  colSource: string
  colDocument: string
  sourceAgent: string
  sourceManual: string
  noName: string
  select: string
  selectAll: string
  create: string
  creating: string
  created: string
  skipped: string
  draftStatus: string
  postedStatus: string
  deletedStatus: string
  docElsewhere: string
  truncated: string
  errors: Record<
    'not_found' | 'already' | 'bad_amount' | 'period_locked' | 'forbidden' | 'counterparty_deleted' | 'internal' | 'vat_payer' | 'bad_request',
    string
  >
  hint: string
}

export const CRM_SALON_TEXT: Record<Lang, CrmSalonText> = {
  ru: {
    title: 'Из салона',
    subtitle: 'Подтверждённые визиты салона. Из каждого получается черновик реализации, который вы проверяете и проводите.',
    noSalonTitle: 'К организации не привязан ни один салон',
    noSalonText: 'Привязку делает администратор: Генератор сайтов, строка салона, поле «Учёт CRM».',
    vatPayer: 'Организация плательщик НДС. Цена в салоне обычно с НДС, и разложить её на выручку и налог без бухгалтера нельзя, поэтому создание документов отключено.',
    pendingTitle: 'Ждут документа',
    pendingEmpty: 'Новых подтверждённых визитов нет. Владелец отмечает «Пришёл» на вечерней сверке в планировщике.',
    doneTitle: 'Уже в учёте',
    colDate: 'Визит',
    colClient: 'Клиент',
    colService: 'Услуга',
    colAmount: 'Сумма',
    colSource: 'Запись',
    colDocument: 'Документ',
    sourceAgent: 'ИИ-агент',
    sourceManual: 'Вручную',
    noName: 'Без имени',
    select: 'Выбрать визит',
    selectAll: 'Выбрать все',
    create: 'Создать черновики ({n})',
    creating: 'Создаю…',
    created: 'Создано черновиков: {n}.',
    skipped: 'Не создано: {n}.',
    draftStatus: 'Черновик',
    postedStatus: 'Проведён',
    deletedStatus: 'Помечен на удаление, снимите пометку',
    docElsewhere: 'В другой организации',
    truncated: 'Показаны {n} самых свежих визитов из ждущих документа. Более ранние появятся, когда по этим будут созданы документы.',
    errors: {
      not_found: 'визит не найден',
      already: 'документ уже создан',
      bad_amount: 'сумма визита некорректна',
      period_locked: 'период закрыт',
      forbidden: 'нет прав на создание документов',
      counterparty_deleted: 'клиент с этим телефоном помечен на удаление в контрагентах, снимите пометку',
      internal: 'не удалось, попробуйте ещё раз',
      vat_payer: 'организация плательщик НДС',
      bad_request: 'неверный запрос',
    },
    hint: 'Клиент находится в контрагентах по телефону, услуга в номенклатуре по названию. Если их нет, они создаются.',
  },
  kk: {
    title: 'Салоннан',
    subtitle: 'Салонның расталған визиттері. Әрқайсысынан сатылым жобасы жасалады, оны сіз тексеріп, өткізесіз.',
    noSalonTitle: 'Ұйымға ешбір салон байланыстырылмаған',
    noSalonText: 'Байланыстыруды әкімші жасайды: Сайт генераторы, салон жолы, «CRM есебі» өрісі.',
    vatPayer: 'Ұйым ҚҚС төлеушісі. Салондағы баға әдетте ҚҚС-пен, оны бухгалтерсіз түсімге және салыққа бөлу мүмкін емес, сондықтан құжат жасау өшірілген.',
    pendingTitle: 'Құжат күтуде',
    pendingEmpty: 'Расталған жаңа визит жоқ. Иесі жоспарлауышта кешкі салыстыруда «Келді» деп белгілейді.',
    doneTitle: 'Есепте бар',
    colDate: 'Визит',
    colClient: 'Клиент',
    colService: 'Қызмет',
    colAmount: 'Сомасы',
    colSource: 'Жазылу',
    colDocument: 'Құжат',
    sourceAgent: 'ЖИ-агент',
    sourceManual: 'Қолмен',
    noName: 'Аты жоқ',
    select: 'Визитті таңдау',
    selectAll: 'Барлығын таңдау',
    create: 'Жобаларды жасау ({n})',
    creating: 'Жасап жатырмын…',
    created: 'Жасалған жобалар: {n}.',
    skipped: 'Жасалмады: {n}.',
    draftStatus: 'Жоба',
    postedStatus: 'Өткізілген',
    deletedStatus: 'Жоюға белгіленген, белгіні алып тастаңыз',
    docElsewhere: 'Басқа ұйымда',
    truncated: 'Құжат күтетін визиттердің ең соңғы {n} визиті көрсетілген. Ертеректегілері осылар бойынша құжат жасалғанда шығады.',
    errors: {
      not_found: 'визит табылмады',
      already: 'құжат бұрын жасалған',
      bad_amount: 'визит сомасы қате',
      period_locked: 'кезең жабық',
      forbidden: 'құжат жасауға құқық жоқ',
      counterparty_deleted: 'осы телефоны бар клиент контрагенттерде жоюға белгіленген, белгіні алып тастаңыз',
      internal: 'болмады, қайталап көріңіз',
      vat_payer: 'ұйым ҚҚС төлеушісі',
      bad_request: 'қате сұраныс',
    },
    hint: 'Клиент контрагенттерден телефон бойынша, қызмет номенклатурадан атауы бойынша табылады. Жоқ болса, жасалады.',
  },
  en: {
    title: 'From the salon',
    subtitle: 'Confirmed salon visits. Each becomes a draft sale that you review and post.',
    noSalonTitle: 'No salon is linked to this organization',
    noSalonText: 'An administrator links it: Site generator, the salon row, the "CRM accounting" field.',
    vatPayer: 'This organization is a VAT payer. Salon prices usually include VAT and cannot be split into revenue and tax without an accountant, so creating documents is turned off.',
    pendingTitle: 'Waiting for a document',
    pendingEmpty: 'No new confirmed visits. The owner marks "Came" in the evening reconciliation in the planner.',
    doneTitle: 'Already in the books',
    colDate: 'Visit',
    colClient: 'Client',
    colService: 'Service',
    colAmount: 'Amount',
    colSource: 'Booking',
    colDocument: 'Document',
    sourceAgent: 'AI agent',
    sourceManual: 'Manual',
    noName: 'No name',
    select: 'Select visit',
    selectAll: 'Select all',
    create: 'Create drafts ({n})',
    creating: 'Creating…',
    created: 'Drafts created: {n}.',
    skipped: 'Not created: {n}.',
    draftStatus: 'Draft',
    postedStatus: 'Posted',
    deletedStatus: 'Marked for deletion, unmark it',
    docElsewhere: 'In another organization',
    truncated: 'Showing the {n} most recent visits waiting for a document. Earlier ones appear once documents are created for these.',
    errors: {
      not_found: 'visit not found',
      already: 'document already exists',
      bad_amount: 'visit amount is invalid',
      period_locked: 'period is closed',
      forbidden: 'no right to create documents',
      counterparty_deleted: 'the client with this phone is marked for deletion in counterparties, unmark it',
      internal: 'failed, try again',
      vat_payer: 'organization is a VAT payer',
      bad_request: 'bad request',
    },
    hint: 'The client is matched to counterparties by phone, the service to items by name. If missing, they are created.',
  },
}
