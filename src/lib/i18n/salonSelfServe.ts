// Тексты самостоятельного пути салона (/salon, /salon/new, /salon/settings), 17.12.2026.
// kk и en написаны моделью: kk перед открытием всем вычитывает основатель.
import type { Lang } from '@/components/LanguageProvider'
import type { JourneyStepKey } from '@/lib/salonSelfServe/journey'
import type { SalonPresetKey } from '@/lib/salonSelfServe/wizard'

export type SalonErrorKey =
  | 'bad_name' | 'bad_services' | 'bad_field' | 'bad_slug' | 'slug_taken' | 'already_has_salon'
  | 'too_many' | 'not_available' | 'not_found' | 'internal'

export interface SalonSelfServeText {
  homeTitle: string
  homeSubtitle: string
  notAvailableTitle: string
  notAvailableText: string
  notAvailableCta: string
  emptyTitle: string
  emptyText: string
  emptyCta: string
  openPlanner: string
  editSalon: string
  tabletLabel: string
  tabletHint: string
  copy: string
  copied: string
  journeyTitle: string
  stateDone: string
  stateNext: string
  stateSoon: string
  steps: Record<JourneyStepKey, { title: string; text: string }>
  connectAgent: string
  openFailed: string
  wizardTitle: string
  wizardSubtitle: string
  stepNames: [string, string, string]
  stepOf: string
  fieldName: string
  fieldCity: string
  fieldPhone: string
  fieldSlug: string
  slugHint: string
  presetsLabel: string
  presets: Record<SalonPresetKey, string>
  serviceName: string
  servicePrice: string
  serviceDuration: string
  addService: string
  remove: string
  mastersHint: string
  masterName: string
  addMaster: string
  fieldHours: string
  hoursPlaceholder: string
  fieldBreak: string
  back: string
  next: string
  create: string
  creating: string
  save: string
  saving: string
  saved: string
  settingsTitle: string
  settingsSubtitle: string
  needName: string
  needService: string
  errors: Record<SalonErrorKey, string>
}

export const SALON_SELF_SERVE_TEXT: Record<Lang, SalonSelfServeText> = {
  ru: {
    homeTitle: 'Салон',
    homeSubtitle: 'Планировщик записей и следующие шаги',
    notAvailableTitle: 'Подключаем салоны по заявке',
    notAvailableText: 'Самостоятельное подключение скоро откроется для всех. Пока оставьте заявку на странице для салонов.',
    notAvailableCta: 'Страница для салонов',
    emptyTitle: 'Планировщик записей для вашего салона',
    emptyText: 'Календарь по мастерам, записи клиентов и история визитов. Бесплатно. Настройка займёт пару минут.',
    emptyCta: 'Создать планировщик',
    openPlanner: 'Открыть планировщик',
    editSalon: 'Изменить услуги и мастеров',
    tabletLabel: 'Ссылка для планшета на ресепшене',
    tabletHint: 'На планшете вход по QR-коду через Telegram.',
    copy: 'Скопировать',
    copied: 'Скопировано',
    journeyTitle: 'Путь салона',
    stateDone: 'Готово',
    stateNext: 'Следующий шаг',
    stateSoon: 'Скоро',
    steps: {
      planner: { title: 'Планировщик', text: 'Календарь по мастерам и записи клиентов.' },
      first_booking: { title: 'Первая запись', text: 'Добавьте запись в планировщике сами или примите её от ИИ-агента.' },
      agent: { title: 'ИИ-агент', text: 'Отвечает клиентам в WhatsApp и Instagram и готовит записи в планировщик. Вы их подтверждаете. Тариф Про.' },
      accounting: { title: 'Учёт визитов', text: 'Выручка по визитам сама попадает в учёт.' },
      kaspi_qr: { title: 'Оплата по Kaspi QR', text: 'Клиент платит по QR, оплата привязывается к визиту.' },
      site: { title: 'Сайт салона', text: 'Страница салона с услугами, мастерами и записью через агента.' },
      reminders: { title: 'Напоминания клиентам', text: 'Агент напоминает клиентам записаться снова.' },
    },
    connectAgent: 'Подключить агента',
    openFailed: 'Не удалось открыть планировщик, попробуйте ещё раз',
    wizardTitle: 'Новый планировщик',
    wizardSubtitle: 'Три шага, потом сразу откроется ваш планировщик',
    stepNames: ['Салон', 'Услуги', 'Мастера'],
    stepOf: 'Шаг {n} из 3',
    fieldName: 'Название салона',
    fieldCity: 'Город',
    fieldPhone: 'Телефон салона',
    fieldSlug: 'Адрес планировщика',
    slugHint: 'invoices.kz/planner/{slug}. После создания адрес не меняется.',
    presetsLabel: 'Заготовки',
    presets: { nails: 'Ногти', hair: 'Волосы', brows: 'Брови и ресницы', barber: 'Барбершоп' },
    serviceName: 'Услуга',
    servicePrice: 'Цена, ₸',
    serviceDuration: 'Минут',
    addService: '+ Услуга',
    remove: 'Убрать',
    mastersHint: 'Отметьте, какие услуги делает каждый мастер. Можно пропустить и добавить позже.',
    masterName: 'Имя мастера',
    addMaster: '+ Мастер',
    fieldHours: 'Часы работы',
    hoursPlaceholder: 'Пн–Сб 10:00–20:00',
    fieldBreak: 'Перерыв между клиентами, минут',
    back: 'Назад',
    next: 'Дальше',
    create: 'Создать планировщик',
    creating: 'Создаю…',
    save: 'Сохранить',
    saving: 'Сохраняю…',
    saved: 'Сохранено',
    settingsTitle: 'Услуги и мастера',
    settingsSubtitle: 'Изменения сразу видны в планировщике',
    needName: 'Укажите название салона',
    needService: 'Добавьте хотя бы одну услугу с ценой',
    errors: {
      bad_name: 'Укажите название салона, до 80 символов',
      bad_services: 'Нужна хотя бы одна услуга с ценой цифрами, без повторов',
      bad_field: 'Слишком длинное значение в одном из полей',
      bad_slug: 'Адрес: латинские буквы, цифры и дефис, от 3 до 32 символов',
      slug_taken: 'Такой адрес уже занят, выберите другой',
      already_has_salon: 'У вас уже есть салон',
      too_many: 'Слишком много попыток, попробуйте через час',
      not_available: 'Самостоятельное подключение пока закрыто',
      not_found: 'Салон не найден',
      internal: 'Не получилось, попробуйте ещё раз',
    },
  },
  kk: {
    homeTitle: 'Салон',
    homeSubtitle: 'Жазылу жоспарлағышы және келесі қадамдар',
    notAvailableTitle: 'Салондарды өтінім бойынша қосамыз',
    notAvailableText: 'Өз бетімен қосылу жақында барлығына ашылады. Әзірге салондарға арналған бетте өтінім қалдырыңыз.',
    notAvailableCta: 'Салондарға арналған бет',
    emptyTitle: 'Салоныңызға арналған жазылу жоспарлағышы',
    emptyText: 'Шеберлер бойынша күнтізбе, клиенттердің жазылулары және визиттер тарихы. Тегін. Баптау бірнеше минут алады.',
    emptyCta: 'Жоспарлағыш құру',
    openPlanner: 'Жоспарлағышты ашу',
    editSalon: 'Қызметтер мен шеберлерді өзгерту',
    tabletLabel: 'Ресепшендегі планшетке арналған сілтеме',
    tabletHint: 'Планшетте Telegram арқылы QR-кодпен кіресіз.',
    copy: 'Көшіру',
    copied: 'Көшірілді',
    journeyTitle: 'Салон жолы',
    stateDone: 'Дайын',
    stateNext: 'Келесі қадам',
    stateSoon: 'Жақында',
    steps: {
      planner: { title: 'Жоспарлағыш', text: 'Шеберлер бойынша күнтізбе және клиенттердің жазылулары.' },
      first_booking: { title: 'Алғашқы жазылу', text: 'Жоспарлағышқа жазылуды өзіңіз қосыңыз немесе AI-агенттен қабылдаңыз.' },
      agent: { title: 'AI-агент', text: 'Клиенттерге WhatsApp пен Instagram-да жауап береді және жоспарлағышта жазылу өтінімдерін жасайды. Оларды сіз растайсыз. Про тарифі.' },
      accounting: { title: 'Визиттер есебі', text: 'Визиттер бойынша түсім есепке өзі түседі.' },
      kaspi_qr: { title: 'Kaspi QR арқылы төлем', text: 'Клиент QR арқылы төлейді, төлем визитке байланады.' },
      site: { title: 'Салон сайты', text: 'Қызметтері, шеберлері және агент арқылы жазылуы бар салон беті.' },
      reminders: { title: 'Клиенттерге еске салу', text: 'Агент клиенттерге қайта жазылуды еске салады.' },
    },
    connectAgent: 'Агентті қосу',
    openFailed: 'Жоспарлағышты ашу мүмкін болмады, қайталап көріңіз',
    wizardTitle: 'Жаңа жоспарлағыш',
    wizardSubtitle: 'Үш қадам, содан кейін жоспарлағышыңыз бірден ашылады',
    stepNames: ['Салон', 'Қызметтер', 'Шеберлер'],
    stepOf: '{n}/3 қадам',
    fieldName: 'Салон атауы',
    fieldCity: 'Қала',
    fieldPhone: 'Салон телефоны',
    fieldSlug: 'Жоспарлағыш мекенжайы',
    slugHint: 'invoices.kz/planner/{slug}. Құрылғаннан кейін мекенжай өзгермейді.',
    presetsLabel: 'Дайын тізімдер',
    presets: { nails: 'Тырнақ', hair: 'Шаш', brows: 'Қас пен кірпік', barber: 'Барбершоп' },
    serviceName: 'Қызмет',
    servicePrice: 'Бағасы, ₸',
    serviceDuration: 'Минут',
    addService: '+ Қызмет',
    remove: 'Алып тастау',
    mastersHint: 'Әр шебер қандай қызмет көрсететінін белгілеңіз. Өткізіп жіберіп, кейін қосуға болады.',
    masterName: 'Шебер аты',
    addMaster: '+ Шебер',
    fieldHours: 'Жұмыс уақыты',
    hoursPlaceholder: 'Дс–Сб 10:00–20:00',
    fieldBreak: 'Клиенттер арасындағы үзіліс, минут', // не вычитано основателем
    back: 'Артқа',
    next: 'Әрі қарай',
    create: 'Жоспарлағыш құру',
    creating: 'Құрылуда…',
    save: 'Сақтау',
    saving: 'Сақталуда…',
    saved: 'Сақталды',
    settingsTitle: 'Қызметтер мен шеберлер',
    settingsSubtitle: 'Өзгерістер жоспарлағышта бірден көрінеді',
    needName: 'Салон атауын жазыңыз',
    needService: 'Бағасы бар кемінде бір қызмет қосыңыз',
    errors: {
      bad_name: 'Салон атауын жазыңыз, 80 таңбаға дейін',
      bad_services: 'Бағасы цифрмен жазылған, қайталанбайтын кемінде бір қызмет керек',
      bad_field: 'Өрістердің бірінде мән тым ұзын',
      bad_slug: 'Мекенжай: латын әріптері, цифрлар және дефис, 3-тен 32 таңбаға дейін',
      slug_taken: 'Бұл мекенжай бос емес, басқасын таңдаңыз',
      already_has_salon: 'Сізде салон бар',
      too_many: 'Әрекет тым көп, бір сағаттан кейін қайталаңыз',
      not_available: 'Өз бетімен қосылу әзірге жабық',
      not_found: 'Салон табылмады',
      internal: 'Болмады, қайталап көріңіз',
    },
  },
  en: {
    homeTitle: 'Salon',
    homeSubtitle: 'Booking planner and next steps',
    notAvailableTitle: 'Salons are connected on request',
    notAvailableText: 'Self-service setup opens to everyone soon. For now, leave a request on the salon page.',
    notAvailableCta: 'Page for salons',
    emptyTitle: 'A booking planner for your salon',
    emptyText: 'A calendar by master, client bookings and visit history. Free. Setup takes a couple of minutes.',
    emptyCta: 'Create a planner',
    openPlanner: 'Open the planner',
    editSalon: 'Edit services and masters',
    tabletLabel: 'Link for the reception tablet',
    tabletHint: 'On the tablet you sign in with a QR code through Telegram.',
    copy: 'Copy',
    copied: 'Copied',
    journeyTitle: 'Salon journey',
    stateDone: 'Done',
    stateNext: 'Next step',
    stateSoon: 'Soon',
    steps: {
      planner: { title: 'Planner', text: 'A calendar by master and client bookings.' },
      first_booking: { title: 'First booking', text: 'Add a booking in the planner yourself or accept one from the AI agent.' },
      agent: { title: 'AI agent', text: 'Answers clients in WhatsApp and Instagram and prepares bookings in the planner. You confirm them. Pro plan.' },
      accounting: { title: 'Visit accounting', text: 'Revenue from visits goes into the books by itself.' },
      kaspi_qr: { title: 'Kaspi QR payment', text: 'The client pays by QR, the payment is tied to the visit.' },
      site: { title: 'Salon website', text: 'A salon page with services, masters and booking through the agent.' },
      reminders: { title: 'Client reminders', text: 'The agent reminds clients to book again.' },
    },
    connectAgent: 'Connect the agent',
    openFailed: 'Could not open the planner, try again',
    wizardTitle: 'New planner',
    wizardSubtitle: 'Three steps, then your planner opens right away',
    stepNames: ['Salon', 'Services', 'Masters'],
    stepOf: 'Step {n} of 3',
    fieldName: 'Salon name',
    fieldCity: 'City',
    fieldPhone: 'Salon phone',
    fieldSlug: 'Planner address',
    slugHint: 'invoices.kz/planner/{slug}. The address does not change after creation.',
    presetsLabel: 'Templates',
    presets: { nails: 'Nails', hair: 'Hair', brows: 'Brows and lashes', barber: 'Barbershop' },
    serviceName: 'Service',
    servicePrice: 'Price, ₸',
    serviceDuration: 'Minutes',
    addService: '+ Service',
    remove: 'Remove',
    mastersHint: 'Tick the services each master does. You can skip this and add it later.',
    masterName: 'Master name',
    addMaster: '+ Master',
    fieldHours: 'Opening hours',
    hoursPlaceholder: 'Mon–Sat 10:00–20:00',
    fieldBreak: 'Break between clients, minutes',
    back: 'Back',
    next: 'Next',
    create: 'Create planner',
    creating: 'Creating…',
    save: 'Save',
    saving: 'Saving…',
    saved: 'Saved',
    settingsTitle: 'Services and masters',
    settingsSubtitle: 'Changes show up in the planner right away',
    needName: 'Enter the salon name',
    needService: 'Add at least one service with a price',
    errors: {
      bad_name: 'Enter the salon name, up to 80 characters',
      bad_services: 'At least one service with a numeric price is needed, no duplicates',
      bad_field: 'One of the fields is too long',
      bad_slug: 'Address: latin letters, digits and dashes, 3 to 32 characters',
      slug_taken: 'This address is taken, choose another one',
      already_has_salon: 'You already have a salon',
      too_many: 'Too many attempts, try again in an hour',
      not_available: 'Self-service setup is closed for now',
      not_found: 'Salon not found',
      internal: 'Something went wrong, try again',
    },
  },
}

export function salonErrorText(t: SalonSelfServeText, code: unknown): string {
  return typeof code === 'string' && code in t.errors ? t.errors[code as SalonErrorKey] : t.errors.internal
}
