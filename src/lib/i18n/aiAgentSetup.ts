// Строки мастера /ai-agent/setup (шаблоны бизнеса, 28.12.2026; казахские
// строки шагов 1-4 вычитаны основателем 29.12.2026), счётчика бесплатных
// ответов WhatsApp и плашки «Продлите Про» (16.10.2026). Отдельный словарь,
// чтобы не раздувать aiAgent.ts; та же форма: ru/kk/en по `lang` из
// useLanguage().

import type { Lang } from './aiAgent'
import type { TemplateKey } from '@/lib/aiAgent/agentTemplates'
import { ruPlural } from '@/lib/invoiceLimit'

export interface AiAgentSetupDict {
  // мастер: общее
  pageTitle: string
  stepLabels: [string, string, string, string, string]
  stepOf: (step: number, total: number) => string
  next: string
  back: string
  fineTuneLink: string
  fineTuneText: string
  saveError: string
  // нет связи: общее для «Дальше», карточек и «Связать»
  offlineError: string

  // шаг 1 «Бизнес»
  businessTitle: string
  businessText: string
  businessOffNote: string
  templates: Record<TemplateKey, { title: string; text: string }>
  templateSelected: string
  creating: string
  createError: string
  // агент уже создан, не записался выбор другой карточки
  changeError: string
  // непривязанный черновик уже есть, а владелец пришёл с /salon
  resumeTitle: string
  resumeText: string
  resumeContinue: (name: string) => string
  resumeNew: string
  resumeCreated: (date: string) => string

  // шаг 2 «О вас»
  aboutTitle: string
  aboutText: string
  templateLabel: string
  templateChange: string
  // Шаблон по полям агента не узнать (salonIntent.ts): название не выдумываем.
  templateNone: string
  templateChoose: string
  nameLabel: string
  nameNeeded: string
  phoneLabel: string
  addressLabel: string
  addressPlaceholder: string
  hoursLabel: string
  hoursPlaceholder: string
  hoursFromPlanner: string
  descLabel: string
  optional: string
  descPlaceholder: Record<TemplateKey, string>
  descMore: (left: number) => string
  descEnough: string
  descReachedShort: (min: number) => string
  descSalonHint: string
  descSalonPlaceholder: string
  salonLinkedTitle: string
  salonLinkedCounts: (services: number, masters: number) => string
  salonLinkedEmpty: string
  salonEditLink: string
  noSalonTitle: string
  noSalonText: string
  noSalonCreate: string
  noSalonContinue: string
  noSalonNote: string
  linkSalonTitle: string
  linkSalonText: string
  linkSalonButton: string
  linkSalonBusy: string
  linkSalonError: string
  kaspiCardTitle: string
  kaspiCardText: (store: string) => string
  kaspiStoreLabel: string
  invoicesNote: string
  invoicesFillLink: string

  // шаг 3 «Проверка»
  testTitle: string
  testText: string
  suggestions: Record<TemplateKey, string[]>
  // салон без планировщика: агент не записывает на время
  suggestionsNoPlanner: string[]
  replyPrice: (price: number) => string
  testEmptyWallet: (balance: string, price: number) => string
  testEmptyWalletHint: string

  // шаг 4 «Каналы»
  channelsTitle: string
  channelsText: string
  channelConnectedNote: string
  channelsLater: string
  channelsSkip: string
  instagramConnected: string

  // шаг 5 «Запуск»
  launchTitle: string
  launchText: string
  channelsLabel: string
  noChannelYet: string
  balanceLabel: string
  balanceEnough: (replies: number) => string
  lowBalance: string
  topUp: string
  modeTitle: string
  modeActive: string
  modeActiveHint: string
  modeActiveSalonHint: string
  modeTraining: string
  modeTrainingHint: string
  modeTrainingWarn: string
  launchButton: string
  launching: string
  launchNeedsChannel: string
  launchNeedsBusiness: string
  toChannelStep: string
  launchError: string

  // список агентов
  draftBadge: string
  continueSetup: string
  // плашка черновика в расширенных настройках
  draftNotice: string

  // счётчик WhatsApp
  waTitle: string
  waUsageLine: (used: number, limit: number) => string
  waResets: string
  waApprox: string
  waApproxHint: string
  waOver: string
  waUnavailable: string
  waKpiLabel: string
  waKpiSub: (limit: number) => string

  // Про кончился
  lapsedTitle: string
  lapsedText: string
  lapsedNoAgentsText: string
  lapsedCta: string
  lapsedDialogsLink: string

  // «Диалоги» (бывшая «Переписка»)
  dialogsTitle: string
  dialogsSubtitle: string
  dialogsSubtitleReadOnly: string
}

export const aiAgentSetupDict: Record<Lang, AiAgentSetupDict> = {
  ru: {
    pageTitle: 'Новый агент',
    stepLabels: ['Бизнес', 'О вас', 'Проверка', 'Каналы', 'Запуск'],
    stepOf: (s, t) => `Шаг ${s} из ${t}`,
    next: 'Дальше',
    back: 'Назад',
    fineTuneLink: 'Расширенные настройки',
    fineTuneText: 'Тон, цель, сценарии и какие данные собирать. Всё уже заполнено, менять необязательно.',
    saveError: 'Не удалось сохранить. Попробуйте ещё раз.',
    offlineError: 'Нет связи с интернетом. Введённое на месте, попробуйте ещё раз, когда связь появится.',

    businessTitle: 'Какой у вас бизнес?',
    businessText: 'По вашему ответу агент получит готовые настройки. Нажмите на подходящую карточку.',
    businessOffNote: 'Агент пока выключен. Клиентам он ответит только после кнопки «Запустить» на последнем шаге.',
    templates: {
      salon: { title: 'Салон красоты', text: 'Отвечает про услуги и готовит записи в планировщик. Вы их подтверждаете.' },
      shop: { title: 'Магазин', text: 'Отвечает про товары и собирает заявки: имя, телефон и город.' },
      services: { title: 'Услуги', text: 'СТО, ремонт, клининг и другие услуги. Рассказывает об услугах и собирает заявки: имя, телефон и задачу клиента.' },
      other: { title: 'Другое', text: 'Отвечает на частые вопросы о вашем деле.' },
    },
    templateSelected: 'Выбрано',
    creating: 'Готовим агента…',
    createError: 'Не удалось создать агента. Нажмите на карточку ещё раз.',
    changeError: 'Не удалось сохранить выбор. Нажмите на карточку ещё раз.',
    resumeTitle: 'У вас уже есть черновик агента',
    resumeText: 'Продолжите его, и он станет агентом салона. Если черновик для другого дела, создайте нового.',
    resumeContinue: (n) => `Продолжить: ${n}`,
    resumeNew: 'Создать нового агента',
    resumeCreated: (d) => `создан ${d}`,

    aboutTitle: 'Расскажите о себе',
    aboutText: 'Агент расскажет это клиентам. Проверьте поля и нажмите «Дальше».',
    templateLabel: 'Шаблон',
    templateChange: 'Изменить',
    templateNone: 'не выбран',
    templateChoose: 'Выбрать',
    nameLabel: 'Название',
    nameNeeded: 'Впишите название, без него нельзя пойти дальше',
    phoneLabel: 'Телефон для клиентов',
    addressLabel: 'Адрес',
    addressPlaceholder: 'Алматы, улица Абая, 10',
    hoursLabel: 'Часы работы',
    hoursPlaceholder: 'Каждый день с 10:00 до 20:00',
    hoursFromPlanner: 'из планировщика',
    descLabel: 'Чем занимаетесь',
    optional: 'необязательно',
    descPlaceholder: {
      salon: 'Например: Маникюр 8\u00a0000\u00a0₸, стрижка от 6\u00a0000\u00a0₸. Работаем по записи. Парковка во дворе.',
      shop: 'Например: Продаём детскую одежду от 0 до 7 лет. Футболки от 3\u00a0500\u00a0₸. Доставка по Алматы 1\u00a0500\u00a0₸, в другие города через Казпочту.',
      services: 'Например: Ремонтируем стиральные машины на дому. Выезд 3\u00a0000\u00a0₸, ремонт от 10\u00a0000\u00a0₸. Гарантия 6 месяцев. Работаем по всей Астане.',
      other: 'Например: Детский центр в Караганде. Английский и рисование для детей от 4 до 12 лет. Абонемент 25\u00a0000\u00a0₸ в месяц, первое занятие бесплатно.',
    },
    descMore: (n) => `Ещё ${n} ${ruPlural(n, 'символ', 'символа', 'символов')}: что предлагаете, цены, условия`,
    descEnough: 'Достаточно, чтобы агент отвечал по делу',
    descReachedShort: (m) => `Описание короче ${m} символов`,
    descSalonHint: 'Цены и длительность услуг агент берёт из планировщика, если они там указаны. Здесь напишите остальное: акции, парковку, правила отмены.',
    descSalonPlaceholder: 'Например: Работаем по записи. Скидка 10% на первое посещение. Парковка во дворе.',
    salonLinkedTitle: 'Услуги и мастера агент берёт из планировщика',
    salonLinkedCounts: (a, b) => `${a} ${ruPlural(a, 'услуга', 'услуги', 'услуг')}, ${b} ${ruPlural(b, 'мастер', 'мастера', 'мастеров')}`,
    salonLinkedEmpty: 'В планировщике пока нет услуг. Добавьте их или опишите салон ниже.',
    salonEditLink: 'Изменить услуги и мастеров',
    noSalonTitle: 'Сначала создайте планировщик',
    noSalonText: 'Тогда агент узнает ваши услуги, мастеров и свободное время и сможет готовить записи, а вы их подтверждаете. Это займёт несколько минут.',
    noSalonCreate: 'Создать планировщик',
    noSalonContinue: 'Продолжить без планировщика',
    noSalonNote: 'Без планировщика агент не записывает клиентов, а собирает заявки: имя и телефон.',
    linkSalonTitle: 'У вас есть планировщик салона',
    linkSalonText: 'Если этот агент для салона, свяжите их. Агент узнает услуги, мастеров и свободное время и будет готовить записи, а вы их подтверждаете.',
    linkSalonButton: 'Связать с планировщиком',
    linkSalonBusy: 'Связываем…',
    linkSalonError: 'Не удалось связать. Нажмите ещё раз.',
    kaspiCardTitle: 'Товары из Kaspi Bot',
    kaspiCardText: (s) => `Цены и наличие агент возьмёт из магазина «${s}». Описывать каждый товар не нужно.`,
    kaspiStoreLabel: 'Магазин',
    invoicesNote: 'Счета агент выставляет от ваших реквизитов из профиля.',
    invoicesFillLink: 'Заполнить реквизиты',

    testTitle: 'Проверьте, как агент отвечает',
    testText: 'Напишите как клиент или нажмите готовый вопрос. Если ответы понравились, нажмите «Дальше». Шаг можно пропустить.',
    suggestions: {
      salon: ['Какие у вас услуги?', 'Можно завтра в 15:00?', 'Позовите менеджера'],
      shop: ['Что есть в наличии?', 'Есть доставка?', 'Позовите менеджера'],
      services: ['Сколько стоит?', 'Когда сможете приехать?', 'Позовите менеджера'],
      other: ['Чем вы занимаетесь?', 'Где вы находитесь?', 'Позовите менеджера'],
    },
    suggestionsNoPlanner: ['Какие у вас услуги?', 'Где вы находитесь?', 'Позовите менеджера'],
    replyPrice: (p) => `Ответ ИИ стоит ${p} ₸`,
    testEmptyWallet: (b, p) => `На кошельке ${b} ₸, ответ ИИ стоит ${p} ₸.`,
    testEmptyWalletHint: 'Пополните кошелёк, чтобы проверить ответы, или пропустите этот шаг.',

    channelsTitle: 'Где агент будет отвечать?',
    channelsText: 'Один агент отвечает во всех каналах. Подключите хотя бы один, остальные можно добавить потом.',
    channelConnectedNote: 'Канал подключён. Нажмите «Дальше».',
    channelsLater: 'Без канала агента не запустить. Если сейчас некогда, подключите его позже: черновик сохранён в разделе «Агенты».',
    channelsSkip: 'Подключу позже',
    instagramConnected: 'Instagram подключён',

    launchTitle: 'Запуск',
    launchText: 'Проверьте список и нажмите «Запустить». После этого агент начнёт отвечать клиентам.',
    channelsLabel: 'Каналы',
    noChannelYet: 'Канал не подключён',
    balanceLabel: 'Баланс кошелька',
    balanceEnough: (n) => `хватит примерно на ${n} ответов`,
    lowBalance: 'Без баланса клиент получит только заготовку «Мы скоро ответим»',
    topUp: 'Пополнить',
    modeTitle: 'Как отвечать клиентам',
    modeActive: 'Отвечать клиентам сразу',
    modeActiveHint: 'Агент отвечает сам и мгновенно. Все ответы видны в «Диалогах».',
    modeActiveSalonHint: 'Записи он готовит в планировщике, вы их подтверждаете.',
    modeTraining: 'Сначала показывать ответы мне',
    modeTrainingHint: 'Каждый ответ ждёт вашего одобрения в разделе «На проверку».',
    modeTrainingWarn: 'В WhatsApp ответить можно только в течение 24 часов после сообщения клиента — не успеете одобрить, ответ уже не уйдёт. Чат для сайта всё равно отвечает сразу: посетитель ждёт на странице.',
    launchButton: 'Запустить',
    launching: 'Запускаем…',
    launchNeedsChannel: 'Подключите хотя бы один канал — без него агенту некуда отвечать.',
    launchNeedsBusiness: 'Сначала расскажите о себе на шаге 2: опишите бизнес хотя бы в 80 символах.',
    toChannelStep: 'Подключить канал',
    launchError: 'Не удалось запустить. Попробуйте ещё раз.',

    draftBadge: 'Черновик',
    continueSetup: 'Продолжить настройку',
    draftNotice: 'Агент ещё не запущен. Клиентам он пока не отвечает.',

    waTitle: 'Бесплатные ответы WhatsApp',
    waUsageLine: (u, l) => `${u.toLocaleString('ru-RU')} из ${l.toLocaleString('ru-RU')} бесплатных в этом месяце`,
    waResets: 'обнулится 1-го',
    waApprox: 'примерно, по всем WhatsApp-диалогам агента',
    waApproxHint: 'Считаем ответы агента и рассылки по всем WhatsApp-диалогам этого агента — если у него несколько номеров, цифра общая. Meta считает лимит на каждый номер отдельно и по своему времени, поэтому цифра примерная.',
    waOver: 'Сверх лимита ≈ $0.018 за сообщение — платите Meta напрямую. Проверьте способ оплаты в WhatsApp-аккаунте. Агент продолжает отвечать.',
    waUnavailable: 'Счётчик сейчас недоступен',
    waKpiLabel: 'Бесплатных ответов WhatsApp',
    waKpiSub: (l) => `из ${l.toLocaleString('ru-RU')} в этом месяце · примерно, по всем WhatsApp-диалогам агента`,

    lapsedTitle: 'Продлите Про, чтобы агент снова отвечал',
    lapsedText: 'Пока тариф не продлён, агент не отвечает клиентам и ничего не списывает, но их новые сообщения сохраняются — диалоги доступны для чтения. После продления агент заработает сам — настраивать заново не нужно.',
    lapsedNoAgentsText: 'Тариф Про закончился. Продлите его, чтобы снова создавать агентов и отвечать клиентам в WhatsApp, Instagram, Telegram и на сайте.',
    lapsedCta: 'Продлить Про',
    lapsedDialogsLink: 'Открыть диалоги (только чтение)',

    dialogsTitle: 'Диалоги',
    dialogsSubtitle: 'Живая переписка с клиентами по всем каналам — перехватите диалог, просто ответив',
    dialogsSubtitleReadOnly: 'Переписка с клиентами по всем каналам — только чтение',
  },

  kk: {
    pageTitle: 'Жаңа агент',
    stepLabels: ['Бизнес', 'Сіз туралы', 'Тексеру', 'Арналар', 'Іске қосу'],
    stepOf: (s, t) => `Қадам ${s} / ${t}`,
    next: 'Әрі қарай',
    back: 'Артқа',
    fineTuneLink: 'Кеңейтілген баптаулар',
    fineTuneText: 'Сөйлеу мәнері, мақсаты, сценарийлері және жиналатын деректер. Бәрі алдын ала толтырылған, өзгерту міндетті емес.',
    saveError: 'Сақтау мүмкін болмады. Қайталап көріңіз.',
    offlineError: 'Интернет байланысы жоқ. Жазғаныңыз орнында, байланыс қалпына келгенде қайталап көріңіз.',

    businessTitle: 'Бизнесіңіз қандай?',
    businessText: 'Жауабыңызға қарай агент дайын баптауларды алады. Сәйкес карточканы басыңыз.',
    businessOffNote: 'Агент әзірге өшірулі. Ол клиенттерге соңғы қадамдағы «Іске қосу» батырмасын басқаннан кейін ғана жауап бере бастайды.',
    templates: {
      salon: { title: 'Сұлулық салоны', text: 'Қызметтер туралы жауап береді және жоспарлағышта жазылу өтінімдерін жасайды. Оларды сіз растайсыз.' },
      shop: { title: 'Дүкен', text: 'Тауарлар туралы жауап береді және өтінім беру үшін клиенттің атын, телефон нөмірін және қаласын сұрайды.' },
      services: { title: 'Қызмет көрсету', text: 'Автосервис, жөндеу, тазалау және басқа қызметтер. Қызметтер туралы ақпарат береді және өтінім беру үшін клиенттің атын, телефон нөмірін және қандай қызмет қажет екенін сұрайды.' },
      other: { title: 'Басқа', text: 'Ісіңіз туралы жиі қойылатын сұрақтарға жауап береді.' },
    },
    templateSelected: 'Таңдалды',
    creating: 'Агент дайындалуда…',
    createError: 'Агентті құру мүмкін болмады. Карточканы қайта басыңыз.',
    changeError: 'Таңдауды сақтау мүмкін болмады. Карточканы қайта басыңыз.',
    resumeTitle: 'Сізде агенттің жобасы бар',
    resumeText: 'Оны жалғастырсаңыз, ол салон агентіне айналады. Жоба басқа іске арналған болса, жаңа агент құрыңыз.',
    resumeContinue: (n) => `Жалғастыру: ${n}`,
    resumeNew: 'Жаңа агент құру',
    resumeCreated: (d) => `құрылған: ${d}`,

    aboutTitle: 'Өзіңіз туралы айтып беріңіз',
    aboutText: 'Агент клиенттерге осыны айтады. Өрістерді тексеріп, «Әрі қарай» батырмасын басыңыз.',
    // № 38, 29.12.2026: templateLabel, templateChange, templateNone, templateChoose и примеры в карточке «Қызмет көрсету» на вычитке
    templateLabel: 'Үлгі',
    templateChange: 'Өзгерту',
    templateNone: 'таңдалмаған',
    templateChoose: 'Таңдау',
    nameLabel: 'Атауы',
    nameNeeded: 'Атауын жазыңыз, онсыз әрі қарай өту мүмкін емес',
    phoneLabel: 'Клиенттерге арналған телефон',
    addressLabel: 'Мекенжай',
    addressPlaceholder: 'Алматы, Абай көшесі, 10',
    hoursLabel: 'Жұмыс уақыты',
    hoursPlaceholder: 'Күн сайын 10:00-ден 20:00-ге дейін',
    hoursFromPlanner: 'жоспарлағыштан',
    descLabel: 'Немен айналысасыз',
    optional: 'міндетті емес',
    descPlaceholder: {
      salon: 'Мысалы: Маникюр 8\u00a0000\u00a0₸, шаш қию 6\u00a0000\u00a0₸-ден. Алдын ала жазылу арқылы жұмыс істейміз. Аулада көлік тұрағы бар.',
      shop: 'Мысалы: 0-ден 7 жасқа дейінгі балалар киімін сатамыз. Футболкалар 3\u00a0500\u00a0₸-ден. Алматы бойынша жеткізу 1\u00a0500\u00a0₸, басқа қалаларға Қазпошта арқылы.',
      services: 'Мысалы: Кір жуғыш машиналарды үйге барып жөндейміз. Шығу 3\u00a0000\u00a0₸, жөндеу 10\u00a0000\u00a0₸-ден. Кепілдік 6 ай. Бүкіл Астана бойынша жұмыс істейміз.',
      other: 'Мысалы: Қарағандыдағы балалар орталығы. 4 пен 12 жас аралығындағы балаларға ағылшын тілі мен сурет салу. Абонемент айына 25\u00a0000\u00a0₸, алғашқы сабақ тегін.',
    },
    descMore: (n) => `Тағы ${n} таңба: не ұсынасыз, бағалар, шарттар`,
    descEnough: 'Агент нақты жауап беруі үшін жеткілікті',
    descReachedShort: (m) => `Сипаттама ${m} таңбадан қысқа`,
    descSalonHint: 'Қызметтердің бағасы мен ұзақтығын агент жоспарлағыштан алады, егер олар сонда көрсетілсе. Мұнда қалғанын жазыңыз: акциялар, көлік тұрағы, жазылудан бас тарту ережелері.',
    descSalonPlaceholder: 'Мысалы: Алдын ала жазылу арқылы жұмыс істейміз. Алғашқы келгенде 10% жеңілдік. Аулада көлік тұрағы бар.',
    salonLinkedTitle: 'Қызметтер мен шеберлерді агент жоспарлағыштан алады',
    salonLinkedCounts: (a, b) => `${a} қызмет, ${b} шебер`,
    salonLinkedEmpty: 'Жоспарлағышта әзірге қызмет жоқ. Оларды қосыңыз немесе салонды төменде сипаттаңыз.',
    salonEditLink: 'Қызметтер мен шеберлерді өзгерту',
    noSalonTitle: 'Алдымен жоспарлағыш құрыңыз',
    noSalonText: 'Сонда агент қызметтеріңізді, шеберлеріңізді және бос уақытты біліп, жазылу өтінімдерін жасай алады, ал сіз оларды растайсыз. Бұл бірнеше минут алады.',
    noSalonCreate: 'Жоспарлағыш құру',
    noSalonContinue: 'Жоспарлағышсыз жалғастыру',
    noSalonNote: 'Жоспарлағышсыз агент клиенттерді жазбайды, тек өтінім жинайды: аты мен телефоны.',
    linkSalonTitle: 'Сізде салон жоспарлағышы бар',
    linkSalonText: 'Бұл агент салонға арналған болса, оларды байланыстырыңыз. Агент қызметтерді, шеберлерді және бос уақытты біліп, жазылу өтінімдерін жасайды, ал сіз оларды растайсыз.',
    linkSalonButton: 'Жоспарлағышпен байланыстыру',
    linkSalonBusy: 'Байланыстырылуда…',
    linkSalonError: 'Байланыстыру мүмкін болмады. Қайта басыңыз.',
    kaspiCardTitle: 'Kaspi Bot-тағы тауарлар',
    kaspiCardText: (s) => `Бағалар мен қолда бар-жоғын агент «${s}» дүкенінен алады. Әр тауарды сипаттаудың қажеті жоқ.`,
    kaspiStoreLabel: 'Дүкен',
    invoicesNote: 'Төлем шоттарын агент профильдегі деректемелеріңіз бойынша жасайды.',
    invoicesFillLink: 'Деректемелерді толтыру',

    testTitle: 'Агенттің қалай жауап беретінін тексеріңіз',
    testText: 'Клиент ретінде жазыңыз немесе дайын сұрақты басыңыз. Жауаптар ұнаса, «Әрі қарай» батырмасын басыңыз. Бұл қадамды өткізіп жіберуге болады.',
    suggestions: {
      salon: ['Қандай қызметтеріңіз бар?', 'Ертең 15:00-ге бола ма?', 'Менеджерді шақырыңызшы'],
      shop: ['Қандай тауарлар бар?', 'Жеткізу бар ма?', 'Менеджерді шақырыңызшы'],
      services: ['Бағасы қанша?', 'Қашан келе аласыз?', 'Менеджерді шақырыңызшы'],
      other: ['Немен айналысасыз?', 'Қай жердесіз?', 'Менеджерді шақырыңызшы'],
    },
    suggestionsNoPlanner: ['Қандай қызметтеріңіз бар?', 'Қай жердесіз?', 'Менеджерді шақырыңызшы'],
    replyPrice: (p) => `AI жауабы ${p} ₸ тұрады`,
    testEmptyWallet: (b, p) => `Әмиянда ${b} ₸, AI жауабы ${p} ₸ тұрады.`,
    testEmptyWalletHint: 'Жауаптарды тексеру үшін әмиянды толтырыңыз немесе бұл қадамды өткізіп жіберіңіз.',

    channelsTitle: 'Агент қай жерде жауап береді?',
    channelsText: 'Бір агент барлық арнада жауап береді. Кемінде біреуін қосыңыз, қалғандарын кейін қосуға болады.',
    channelConnectedNote: 'Арна қосылды. «Әрі қарай» батырмасын басыңыз.',
    channelsLater: 'Арнасыз агентті іске қосу мүмкін емес. Қазір уақытыңыз болмаса, арнаны кейін қосыңыз: жоба «Агенттер» бөлімінде сақталған.',
    channelsSkip: 'Кейін қосамын',
    instagramConnected: 'Instagram қосылды',

    launchTitle: 'Іске қосу',
    launchText: 'Тізімді тексеріп, «Іске қосу» батырмасын басыңыз. Содан кейін агент клиенттерге жауап бере бастайды.',
    channelsLabel: 'Арналар',
    noChannelYet: 'Арна қосылмаған',
    balanceLabel: 'Әмиян балансы',
    balanceEnough: (n) => `шамамен ${n} жауапқа жетеді`,
    lowBalance: 'Баланс болмаса, клиент тек «Жақында жауап береміз» деген дайын хабарды алады',
    topUp: 'Толтыру',
    modeTitle: 'Клиенттерге қалай жауап беру керек',
    modeActive: 'Клиенттерге бірден жауап беру',
    modeActiveHint: 'Агент өзі, лезде жауап береді. Барлық жауап «Диалогтар» бөлімінде көрінеді.',
    modeActiveSalonHint: 'Ол жоспарлағышта жазылу өтінімдерін жасайды, сіз оларды растайсыз.',
    modeTraining: 'Алдымен жауаптарды маған көрсету',
    modeTrainingHint: 'Әр жауап «Тексеруге» бөлімінде сіздің мақұлдауыңызды күтеді.',
    modeTrainingWarn: 'WhatsApp-та клиент хабарынан кейін тек 24 сағат ішінде жауап беруге болады — мақұлдап үлгермесеңіз, жауап енді кетпейді. Сайттағы чат бәрібір бірден жауап береді: келуші бетте күтіп отыр.',
    launchButton: 'Іске қосу',
    launching: 'Іске қосылуда…',
    launchNeedsChannel: 'Кемінде бір арнаны қосыңыз — онсыз агенттің жауап беретін жері жоқ.',
    launchNeedsBusiness: 'Алдымен 2-қадамда өзіңіз туралы айтып беріңіз: бизнесті кемінде 80 таңбамен сипаттаңыз.',
    toChannelStep: 'Арнаны қосу',
    launchError: 'Іске қосу мүмкін болмады. Қайталап көріңіз.',

    draftBadge: 'Жоба',
    continueSetup: 'Баптауды жалғастыру',
    draftNotice: 'Агент әлі іске қосылмаған. Әзірге клиенттерге жауап бермейді.',

    waTitle: 'WhatsApp тегін жауаптары',
    waUsageLine: (u, l) => `Осы айда: ${u.toLocaleString('ru-RU')} / ${l.toLocaleString('ru-RU')} тегін жауап`,
    waResets: 'айдың 1-күні нөлденеді',
    waApprox: 'шамамен, агенттің барлық WhatsApp диалогтары бойынша',
    waApproxHint: 'Агенттің барлық WhatsApp диалогтарындағы жауаптары мен таратылымдары есептеледі — нөмірі бірнешеу болса, сан ортақ. Meta лимитті әр нөмірге бөлек және өз уақыты бойынша есептейді, сондықтан сан шамамен.',
    waOver: 'Лимиттен тыс ≈ $0.018 бір хабарламаға — Meta-ға тікелей төлейсіз. WhatsApp аккаунтындағы төлем тәсілін тексеріңіз. Агент жауап беруін тоқтатпайды.',
    waUnavailable: 'Есептегіш қазір қолжетімсіз',
    waKpiLabel: 'WhatsApp тегін жауаптары',
    waKpiSub: (l) => `осы айда ${l.toLocaleString('ru-RU')} ішінен · шамамен, агенттің барлық WhatsApp диалогтары бойынша`,

    lapsedTitle: 'Агент қайта жауап беруі үшін Про тарифін ұзартыңыз',
    lapsedText: 'Тариф ұзартылмайынша агент клиенттерге жауап бермейді және ештеңе есептен шығармайды, бірақ олардың жаңа хабарлары сақталады — диалогтарды оқуға болады. Ұзартқаннан кейін агент өзі қайта жұмыс істейді — қайта баптаудың қажеті жоқ.',
    lapsedNoAgentsText: 'Про тарифі аяқталды. Агенттерді қайта құру және клиенттерге WhatsApp, Instagram, Telegram мен сайтта жауап беру үшін оны ұзартыңыз.',
    lapsedCta: 'Проны ұзарту',
    lapsedDialogsLink: 'Диалогтарды ашу (тек оқу)',

    dialogsTitle: 'Диалогтар',
    dialogsSubtitle: 'Барлық арна бойынша клиенттермен жанды хат алмасу — жай ғана жауап беріп, диалогты өзіңізге алыңыз',
    dialogsSubtitleReadOnly: 'Барлық арна бойынша клиенттермен хат алмасу — тек оқу',
  },

  en: {
    pageTitle: 'New agent',
    stepLabels: ['Business', 'About you', 'Test', 'Channels', 'Launch'],
    stepOf: (s, t) => `Step ${s} of ${t}`,
    next: 'Next',
    back: 'Back',
    fineTuneLink: 'Advanced settings',
    fineTuneText: 'Tone, goal, scenarios and which details to collect. Everything is already filled in, changes are optional.',
    saveError: 'Could not save. Please try again.',
    offlineError: 'No internet connection. What you entered is still here, try again when you are back online.',

    businessTitle: 'What kind of business do you have?',
    businessText: 'Your answer gives the agent ready-made settings. Tap the card that fits.',
    businessOffNote: 'The agent is off for now. It replies to customers only after you press “Launch” on the last step.',
    templates: {
      salon: { title: 'Beauty salon', text: 'Answers questions about services and prepares bookings in your planner. You confirm them.' },
      shop: { title: 'Shop', text: 'Answers questions about products and collects requests: name, phone and city.' },
      services: { title: 'Services', text: 'Car service, repairs, cleaning and other services. Explains your services and collects requests: name, phone and what the customer needs.' },
      other: { title: 'Something else', text: 'Answers common questions about what you do.' },
    },
    templateSelected: 'Selected',
    creating: 'Preparing the agent…',
    createError: 'Could not create the agent. Tap the card again.',
    changeError: 'Could not save your choice. Tap the card again.',
    resumeTitle: 'You already have a draft agent',
    resumeText: 'Continue it and it becomes the salon’s agent. If the draft is for another business, create a new one.',
    resumeContinue: (n) => `Continue: ${n}`,
    resumeNew: 'Create a new agent',
    resumeCreated: (d) => `created ${d}`,

    aboutTitle: 'Tell us about yourself',
    aboutText: 'The agent will tell this to customers. Check the fields and press “Next”.',
    templateLabel: 'Template',
    templateChange: 'Change',
    templateNone: 'not selected',
    templateChoose: 'Choose',
    nameLabel: 'Name',
    nameNeeded: 'Enter a name to continue',
    phoneLabel: 'Phone for customers',
    addressLabel: 'Address',
    addressPlaceholder: 'Almaty, Abay street 10',
    hoursLabel: 'Opening hours',
    hoursPlaceholder: 'Every day from 10:00 to 20:00',
    hoursFromPlanner: 'from the planner',
    descLabel: 'What you do',
    optional: 'optional',
    descPlaceholder: {
      salon: 'For example: Manicure 8,000\u00a0₸, haircut from 6,000\u00a0₸. By appointment. Parking in the yard.',
      shop: 'For example: We sell clothes for children aged 0 to 7. T-shirts from 3,500\u00a0₸. Delivery in Almaty 1,500\u00a0₸, other cities by Kazpost.',
      services: 'For example: We repair washing machines at your home. Call-out 3,000\u00a0₸, repairs from 10,000\u00a0₸. 6-month warranty. We cover all of Astana.',
      other: 'For example: A children’s centre in Karaganda. English and drawing for ages 4 to 12. Monthly pass 25,000\u00a0₸, first lesson free.',
    },
    descMore: (n) => `${n} more ${n === 1 ? 'character' : 'characters'}: what you offer, prices, terms`,
    descEnough: 'Enough for the agent to give useful answers',
    descReachedShort: (m) => `The description is shorter than ${m} characters`,
    descSalonHint: 'The agent takes service prices and durations from the planner if they are filled in there. Add the rest here: offers, parking, cancellation rules.',
    descSalonPlaceholder: 'For example: By appointment. 10% off the first visit. Parking in the yard.',
    salonLinkedTitle: 'The agent takes services and staff from the planner',
    salonLinkedCounts: (a, b) => `${a} ${a === 1 ? 'service' : 'services'}, ${b} ${b === 1 ? 'specialist' : 'specialists'}`,
    salonLinkedEmpty: 'There are no services in the planner yet. Add them or describe the salon below.',
    salonEditLink: 'Edit services and staff',
    noSalonTitle: 'Create a planner first',
    noSalonText: 'Then the agent will know your services, staff and free time, and can prepare bookings for you to confirm. It takes a few minutes.',
    noSalonCreate: 'Create planner',
    noSalonContinue: 'Continue without a planner',
    noSalonNote: 'Without a planner the agent does not book customers. It collects requests: name and phone.',
    linkSalonTitle: 'You have a salon planner',
    linkSalonText: 'If this agent is for the salon, link them. The agent will know services, staff and free time and prepare bookings for you to confirm.',
    linkSalonButton: 'Link to the planner',
    linkSalonBusy: 'Linking…',
    linkSalonError: 'Could not link. Tap again.',
    kaspiCardTitle: 'Products from Kaspi Bot',
    kaspiCardText: (s) => `The agent takes prices and stock from the “${s}” store. No need to describe every product.`,
    kaspiStoreLabel: 'Store',
    invoicesNote: 'The agent issues invoices with the company details from your profile.',
    invoicesFillLink: 'Fill in company details',

    testTitle: 'Check how the agent replies',
    testText: 'Write as a customer or tap a ready-made question. If you like the replies, press “Next”. You can skip this step.',
    suggestions: {
      salon: ['What services do you offer?', 'Is tomorrow at 15:00 free?', 'Can I talk to a manager?'],
      shop: ['What is in stock?', 'Do you deliver?', 'Can I talk to a manager?'],
      services: ['How much is it?', 'When can you come?', 'Can I talk to a manager?'],
      other: ['What do you do?', 'Where are you located?', 'Can I talk to a manager?'],
    },
    suggestionsNoPlanner: ['What services do you offer?', 'Where are you located?', 'Can I talk to a manager?'],
    replyPrice: (p) => `An AI reply costs ${p} ₸`,
    testEmptyWallet: (b, p) => `Your wallet has ${b} ₸, an AI reply costs ${p} ₸.`,
    testEmptyWalletHint: 'Top up the wallet to test the replies, or skip this step.',

    channelsTitle: 'Where will the agent reply?',
    channelsText: 'One agent replies in every channel. Connect at least one, you can add the others later.',
    channelConnectedNote: 'Channel connected. Press “Next”.',
    channelsLater: 'The agent cannot be launched without a channel. No time right now? Connect one later: the draft is saved under Agents.',
    channelsSkip: 'Connect later',
    instagramConnected: 'Instagram connected',

    launchTitle: 'Launch',
    launchText: 'Check the list and press “Launch”. After that the agent starts replying to customers.',
    channelsLabel: 'Channels',
    noChannelYet: 'No channel connected',
    balanceLabel: 'Wallet balance',
    balanceEnough: (n) => `enough for about ${n} replies`,
    lowBalance: 'With no balance, customers only get the canned “We’ll reply soon” message',
    topUp: 'Top up',
    modeTitle: 'How to reply to customers',
    modeActive: 'Reply to customers right away',
    modeActiveHint: 'The agent replies on its own, instantly. Every reply is visible under Conversations.',
    modeActiveSalonHint: 'It prepares bookings in the planner, and you confirm them.',
    modeTraining: 'Show replies to me first',
    modeTrainingHint: 'Each reply waits for your approval under To review.',
    modeTrainingWarn: 'WhatsApp only allows a reply within 24 hours of the customer’s message — if you don’t approve in time, the reply can no longer be sent. The website chat still replies right away: the visitor is waiting on the page.',
    launchButton: 'Launch',
    launching: 'Launching…',
    launchNeedsChannel: 'Connect at least one channel — without it the agent has nowhere to reply.',
    launchNeedsBusiness: 'First tell us about yourself on step 2: describe the business in at least 80 characters.',
    toChannelStep: 'Connect a channel',
    launchError: 'Could not launch. Please try again.',

    draftBadge: 'Draft',
    continueSetup: 'Continue setup',
    draftNotice: 'The agent is not launched yet. It does not reply to customers for now.',

    waTitle: 'Free WhatsApp replies',
    waUsageLine: (u, l) => `${u.toLocaleString('en-US')} of ${l.toLocaleString('en-US')} free this month`,
    waResets: 'resets on the 1st',
    waApprox: 'approximate, across all of this agent’s WhatsApp chats',
    waApproxHint: 'Counts the agent’s replies and broadcasts across all of this agent’s WhatsApp chats — if it has several numbers, the figure is combined. Meta counts the limit per number and by its own clock, so the figure is approximate.',
    waOver: 'Over the limit ≈ $0.018 per message — you pay Meta directly. Check the payment method in your WhatsApp account. The agent keeps replying.',
    waUnavailable: 'The counter is unavailable right now',
    waKpiLabel: 'Free WhatsApp replies',
    waKpiSub: (l) => `of ${l.toLocaleString('en-US')} this month · approximate, across all of the agent’s WhatsApp chats`,

    lapsedTitle: 'Renew Pro so the agent replies again',
    lapsedText: 'Until the plan is renewed, the agent doesn’t reply to customers and charges nothing, but their new messages are saved — conversations stay readable. Once you renew, the agent starts working again on its own — no need to set it up again.',
    lapsedNoAgentsText: 'Your Pro plan has expired. Renew it to create agents again and reply to customers on WhatsApp, Instagram, Telegram and your website.',
    lapsedCta: 'Renew Pro',
    lapsedDialogsLink: 'Open conversations (read-only)',

    dialogsTitle: 'Conversations',
    dialogsSubtitle: 'Live conversations with customers across every channel — take over a conversation just by replying',
    dialogsSubtitleReadOnly: 'Conversations with customers across every channel — read-only',
  },
}
