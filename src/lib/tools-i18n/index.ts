import type { Metadata } from 'next'

// Общие помощники для языковых версий бесплатных инструментов /tools.
// Схема та же, что у /guides: у каждого языка свой адрес (поисковик видит три
// отдельные страницы, связанные hreflang), русский остаётся на старом адресе
// без префикса — чтобы не потерять уже набранный им вес в выдаче.
//
//   ru  https://invoices.kz/tools/<slug>
//   kk  https://invoices.kz/tools/kk/<slug>
//   en  https://invoices.kz/tools/en/<slug>
//
// Язык страницы задаёт АДРЕС, а не кука/localStorage посетителя: робот куки не
// носит, и одна и та же ссылка должна всегда отдавать один и тот же текст.
// Описание схемы целиком — docs/tools-i18n-pattern.md.
//
// Файл серверо-безопасный (без 'use client'): его импортируют и page.tsx с
// metadata, и клиентские компоненты. Сигнатуры — стабильный контракт для
// остальных инструментов, менять только с обратной совместимостью.

export type ToolLang = 'ru' | 'kk' | 'en'

export const TOOL_LANGS: readonly ToolLang[] = ['ru', 'kk', 'en'] as const

export const SITE_ORIGIN = 'https://invoices.kz'

/** Путь страницы инструмента на нужном языке: '/tools/kontragent', '/tools/kk/kontragent'. */
export function toolPath(slug: string, lang: ToolLang): string {
  return lang === 'ru' ? `/tools/${slug}` : `/tools/${lang}/${slug}`
}

/** Абсолютный адрес — для canonical, hreflang, og:url и sitemap. */
export function toolUrl(slug: string, lang: ToolLang): string {
  return `${SITE_ORIGIN}${toolPath(slug, lang)}`
}

/**
 * hreflang-набор для metadata.alternates.languages и для sitemap.ts.
 * x-default указывает на русский адрес без префикса — это исторический
 * «нейтральный» адрес инструмента, на него уже ведут все внешние ссылки.
 */
export function toolAlternates(slug: string): Record<ToolLang | 'x-default', string> {
  return {
    ru: toolUrl(slug, 'ru'),
    kk: toolUrl(slug, 'kk'),
    en: toolUrl(slug, 'en'),
    'x-default': toolUrl(slug, 'ru'),
  }
}

/**
 * Инструменты, у которых уже есть все три языковые версии
 * (/tools/<slug>, /tools/kk/<slug>, /tools/en/<slug>). Единый источник для
 * sitemap.ts и индекса /tools: инструмент без перевода живёт только на
 * русском адресе и в sitemap идёт без hreflang (с 14.10.2026 переведены все
 * восемь, 24.10.2026 добавлен девятый, zarplata). Перевели новый инструмент:
 * добавить slug сюда, а ещё в TOOL_SLUGS_IN_SITEMAP в src/app/sitemap.ts.
 */
export const LOCALIZED_TOOL_SLUGS: readonly string[] = [
  'avr', 'kontragent', 'kp', 'margin', 'nakladnaya', 'nalogi', 'schet', 'waybills', 'zarplata',
] as const

export function isToolLocalized(slug: string): boolean {
  return LOCALIZED_TOOL_SLUGS.includes(slug)
}

/**
 * Путь инструмента для ссылки со страницы на языке `lang`: своя языковая
 * версия, если она есть, иначе русский адрес (а не 404).
 */
export function toolLinkPath(slug: string, lang: ToolLang): string {
  return isToolLocalized(slug) ? toolPath(slug, lang) : toolPath(slug, 'ru')
}

// Дата обнуления квартального лимита словами: '2027-01-01' → «1 января» /
// «1 қаңтарда» / «1 January». Квартал всегда начинается первого числа одного
// из четырёх месяцев; всё прочее возвращаем как есть. Общая для КП, Счёта,
// АВР и накладной (лимит 3 в квартал на IP).
const QUARTER_MONTHS: Record<ToolLang, Record<string, string>> = {
  ru: { '01': 'января', '04': 'апреля', '07': 'июля', '10': 'октября' },
  kk: { '01': 'қаңтарда', '04': 'сәуірде', '07': 'шілдеде', '10': 'қазанда' },
  en: { '01': 'January', '04': 'April', '07': 'July', '10': 'October' },
}

export function quarterStartLabel(lang: ToolLang, iso: string): string {
  const s = String(iso)
  const month = s.slice(8, 10) === '01' ? QUARTER_MONTHS[lang][s.slice(5, 7)] : undefined
  return month ? `1 ${month}` : s
}

/** Языки, для которых есть индекс /tools на этом языке (с 14.10.2026 — все три). */
export const LOCALIZED_TOOLS_INDEX: readonly ToolLang[] = TOOL_LANGS

export function toolsIndexPath(lang: ToolLang): string {
  return lang !== 'ru' && LOCALIZED_TOOLS_INDEX.includes(lang) ? `/tools/${lang}` : '/tools'
}

export function toolsIndexUrl(lang: ToolLang): string {
  return `${SITE_ORIGIN}${toolsIndexPath(lang)}`
}

/** hreflang-набор индекса /tools — та же форма, что toolAlternates(). */
export function toolsIndexAlternates(): Record<ToolLang | 'x-default', string> {
  return {
    ru: toolsIndexUrl('ru'),
    kk: toolsIndexUrl('kk'),
    en: toolsIndexUrl('en'),
    'x-default': toolsIndexUrl('ru'),
  }
}

/** Гайды есть на ru и kk; английских нет — en-страницы ведут на русские. */
export function guidesIndexPath(lang: ToolLang): string {
  return lang === 'kk' ? '/guides/kk' : '/guides'
}

/** BCP-47 для JSON-LD inLanguage и форматирования. */
export const TOOL_LOCALE: Record<ToolLang, string> = { ru: 'ru-KZ', kk: 'kk-KZ', en: 'en-KZ' }

/** og:locale (подчёркивание, как требует Open Graph). */
export const TOOL_OG_LOCALE: Record<ToolLang, string> = { ru: 'ru_KZ', kk: 'kk_KZ', en: 'en_US' }

/**
 * Гайд-«ступенька» под инструментом: у гайдов есть ru и kk, английских нет —
 * en-страницы ведут на русский гайд (ссылку помечают hrefLang="ru").
 */
export function toolGuidePath(guideSlug: string, lang: ToolLang): string {
  return lang === 'kk' ? `/guides/kk/${guideSlug}` : `/guides/${guideSlug}`
}

/** Бренд в конце <title>. */
export const TOOL_TITLE_BRAND = ' | invoices.kz'
/** Длиннее заголовок в выдаче обрезается. */
export const TOOL_TITLE_MAX = 60

/**
 * <title> страницы: «заголовок | invoices.kz», но бренд идёт только если вся
 * строка укладывается в TOOL_TITLE_MAX — иначе он съел бы конец заголовка в
 * выдаче, а ключевая фраза важнее бренда.
 */
export function toolTitle(title: string): string {
  const withBrand = `${title}${TOOL_TITLE_BRAND}`
  return withBrand.length <= TOOL_TITLE_MAX ? withBrand : title
}

/** Тексты для <head> одной языковой версии инструмента. */
export interface ToolSeoCopy {
  /** <title> без хвоста « | invoices.kz» — он добавляется в toolTitle(), если помещается в 60 знаков. */
  title: string
  description: string
  keywords: string
  /** Короче title — для og:title / twitter:title. */
  ogTitle: string
  ogDescription: string
  /** alt картинки превью. */
  ogImageAlt: string
}

/**
 * Полный объект Metadata для языковой версии инструмента: canonical на себя,
 * hreflang на все три языка, og:locale + og:locale:alternate.
 * `ogImage` — путь от корня сайта, обычно '/og/tool-<slug>.png' (картинка
 * общая для всех языков, пока не нарисованы локализованные).
 */
export function toolMetadata(slug: string, lang: ToolLang, copy: ToolSeoCopy, ogImage = `/og/tool-${slug}.png`): Metadata {
  const url = toolUrl(slug, lang)
  const image = `${SITE_ORIGIN}${ogImage}`
  return {
    title: toolTitle(copy.title),
    description: copy.description,
    keywords: copy.keywords,
    alternates: { canonical: url, languages: toolAlternates(slug) },
    openGraph: {
      type: 'website',
      locale: TOOL_OG_LOCALE[lang],
      alternateLocale: TOOL_LANGS.filter(l => l !== lang).map(l => TOOL_OG_LOCALE[l]),
      url,
      siteName: 'INVOICES.KZ',
      title: copy.ogTitle,
      description: copy.ogDescription,
      images: [{ url: image, width: 1200, height: 630, alt: copy.ogImageAlt }],
    },
    twitter: {
      card: 'summary_large_image',
      title: copy.ogTitle,
      description: copy.ogDescription,
      images: [image],
    },
  }
}

/** Подписи переключателя языков — каждая на своём языке, как принято. */
export const TOOL_LANG_LABEL: Record<ToolLang, string> = { ru: 'Рус', kk: 'Қаз', en: 'Eng' }
export const TOOL_LANG_NAME: Record<ToolLang, string> = { ru: 'Русский', kk: 'Қазақша', en: 'English' }

/**
 * Общая обвязка страницы инструмента (не сам инструмент): ссылки внизу,
 * карточка-призыв к регистрации, подпись переключателя языков.
 */
export interface ToolChromeCopy {
  allTools: string
  guides: string
  langSwitchAria: string
  ctaTitle: string
  ctaBody: string
  ctaButton: string
  /** Приглашение сразу после созданного документа (ToolAfterDocCard, 13.11.2026). kk здесь намеренно те же уже вычитанные строки, что у карточки внизу. */
  afterDocTitle: string
  afterDocBody: string
  afterDocButton: string
  /** Та же карточка для вошедшего (с 15.10.2026): не «попробуйте», а «вы уже здесь». */
  ctaSignedInTitle: string
  ctaSignedInBody: string
  /** Кнопка вошедшего — и в карточке, и в блоках «лимит исчерпан». */
  ctaSignedInButton: string
  /** Кнопка в блоке «лимит исчерпан» КП/АВР/накладной у вошедшего без Про (29.11.2026): сразу на оплату. amount — уже отформатированная цена Про в месяц. */
  limitUpgradeButton: (amount: string) => string
  /** Карточка маржи для вошедшего — про Kaspi Bot, а не про счета: с доступом к боту (Про/админ)… */
  ctaSignedInKaspiBody: string
  ctaSignedInKaspiButton: string
  /** …и без доступа (ведёт на лендинг Kaspi Bot, не в кабинет). */
  ctaSignedInKaspiLandingBody: string
  ctaSignedInKaspiLandingButton: string
  breadcrumbHome: string
  breadcrumbTools: string
}

export const TOOL_CHROME: Record<ToolLang, ToolChromeCopy> = {
  ru: {
    allTools: '← Все инструменты',
    guides: 'Гайды по документам →',
    langSwitchAria: 'Язык страницы',
    // Честно (правка основателя 14.10): «платформа — тоже бесплатная» было
    // неправдой — бесплатный тариф даёт 3 счёта в месяц, остальное платное.
    ctaTitle: 'Понравилось? В кабинете — больше.',
    ctaBody:
      'Счета с оплатой Kaspi прямо в счёте, клиенты и история, проверка контрагентов без лимита. Бесплатный тариф — 3 счёта в месяц, а первые 7 дней — тариф Базовый бесплатно. Вход по ссылке на почту, карта не нужна.',
    ctaButton: 'Попробовать бесплатно',
    afterDocTitle: 'Документ готов. Не вводите реквизиты заново',
    afterDocBody:
      'Войдите по ссылке на почту: реквизиты из этого документа сохранятся в кабинете одним нажатием, а клиенты и история документов будут в одном месте. Карта не нужна.',
    afterDocButton: 'Сохранить реквизиты в кабинете',
    ctaSignedInTitle: 'Вы уже в invoices.kz',
    ctaSignedInBody: 'Продолжите в кабинете: счета с оплатой Kaspi, клиенты и история документов.',
    ctaSignedInButton: 'Открыть кабинет',
    limitUpgradeButton: amount => `Подключить Про за ${amount} ₸/мес`,
    ctaSignedInKaspiBody: 'Задайте товарам минимальную цену в Kaspi Bot — бот будет держать вас в топе Kaspi и не опустится ниже порога.',
    ctaSignedInKaspiButton: 'Открыть Kaspi Bot',
    ctaSignedInKaspiLandingBody: 'Kaspi Bot держит ваши цены в топе Kaspi и не опускает их ниже заданного вами порога. Он входит в тариф Про.',
    ctaSignedInKaspiLandingButton: 'Посмотреть Kaspi Bot',
    breadcrumbHome: 'Главная',
    breadcrumbTools: 'Бесплатные инструменты',
  },
  kk: {
    allTools: '← Барлық құралдар',
    guides: 'Құжаттар бойынша нұсқаулықтар →',
    langSwitchAria: 'Бет тілі',
    ctaTitle: 'Ұнады ма? Кабинетте мүмкіндік көбірек.',
    ctaBody:
      'Kaspi төлемі тікелей шоттың ішінде, клиенттер мен тарих, контрагенттерді шектеусіз тексеру. Тегін тариф — айына 3 шот, ал алғашқы 7 күн Базалық тариф тегін. Кіру поштаға келген сілтеме арқылы, карта қажет емес.',
    ctaButton: 'Тегін байқап көру',
    // Новых kk-строк не пишем (реестр вычитки src/lib/kkReview.ts): берём уже вычитанные.
    afterDocTitle: 'Ұнады ма? Кабинетте мүмкіндік көбірек.',
    afterDocBody:
      'Kaspi төлемі тікелей шоттың ішінде, клиенттер мен тарих, контрагенттерді шектеусіз тексеру. Тегін тариф — айына 3 шот, ал алғашқы 7 күн Базалық тариф тегін. Кіру поштаға келген сілтеме арқылы, карта қажет емес.',
    afterDocButton: 'Тегін байқап көру',
    ctaSignedInTitle: 'Сіз invoices.kz жүйесіне кіріп тұрсыз',
    ctaSignedInBody: 'Жұмысты кабинетте жалғастырыңыз: Kaspi арқылы төленетін шоттар, клиенттер және құжаттар тарихы.',
    ctaSignedInButton: 'Кабинетті ашу',
    // 29.11.2026, на вычитку основателю: собрано из уже вычитанных «… ₸/ай — қосылу» (тарифы).
    limitUpgradeButton: amount => `Про, ${amount} ₸/ай — қосылу`,
    ctaSignedInKaspiBody: 'Kaspi Bot-та тауарларға ең төмен бағаны белгілеңіз — бот сізді Kaspi-де ұсыныстар тізімінің басында ұстап тұрады және шектен төмен түспейді.',
    ctaSignedInKaspiButton: 'Kaspi Bot-ты ашу',
    ctaSignedInKaspiLandingBody: 'Kaspi Bot бағаларыңызды Kaspi-де ұсыныстар тізімінің басында ұстап тұрады және сіз белгілеген шектен төмен түсірмейді. Ол Про тарифіне кіреді.',
    ctaSignedInKaspiLandingButton: 'Kaspi Bot туралы толығырақ',
    breadcrumbHome: 'Басты бет',
    breadcrumbTools: 'Тегін құралдар',
  },
  en: {
    allTools: '← All tools',
    guides: 'Document guides (in Russian) →',
    langSwitchAria: 'Page language',
    ctaTitle: 'Like it? There is more in your account.',
    ctaBody:
      'Kaspi payment right inside the invoice, clients and history, unlimited counterparty checks. The free plan gives 3 invoices a month, and your first 7 days are on the Basic plan for free. Sign in with an email link, no card required.',
    ctaButton: 'Try it free',
    afterDocTitle: 'Your document is ready. Do not retype your details',
    afterDocBody:
      'Sign in with an email link and the details from this document are saved in your account in one click, with your clients and document history in one place. No card needed.',
    afterDocButton: 'Save my details in the account',
    ctaSignedInTitle: 'You are already signed in to invoices.kz',
    ctaSignedInBody: 'Carry on in your account: invoices with Kaspi payment, clients and your document history.',
    ctaSignedInButton: 'Open my account',
    limitUpgradeButton: amount => `Subscribe to Pro for ${amount} ₸/mo`,
    ctaSignedInKaspiBody: 'Set a floor price for your products in Kaspi Bot — it keeps you at the top of the Kaspi offer list and never goes below that floor.',
    ctaSignedInKaspiButton: 'Open Kaspi Bot',
    ctaSignedInKaspiLandingBody: 'Kaspi Bot keeps your prices at the top of the Kaspi offer list and never drops below the floor you set. It comes with the Pro plan.',
    ctaSignedInKaspiLandingButton: 'See Kaspi Bot',
    breadcrumbHome: 'Home',
    breadcrumbTools: 'Free tools',
  },
}

/**
 * schema.org-разметка языковой версии инструмента (WebApplication +
 * BreadcrumbList) как готовая JSON-строка для <script type="application/ld+json">.
 * Строка уже экранирована от '</script>' — вставлять через
 * dangerouslySetInnerHTML как есть (см. ToolJsonLd в ./ToolJsonLd.tsx).
 */
export function toolJsonLd(slug: string, lang: ToolLang, name: string, description: string): string {
  const url = toolUrl(slug, lang)
  const chrome = TOOL_CHROME[lang]
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebApplication',
        '@id': `${url}#app`,
        name,
        description,
        url,
        inLanguage: TOOL_LOCALE[lang],
        applicationCategory: 'BusinessApplication',
        operatingSystem: 'Any',
        isAccessibleForFree: true,
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'KZT' },
        publisher: { '@id': `${SITE_ORIGIN}/#organization` },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: chrome.breadcrumbHome, item: SITE_ORIGIN },
          { '@type': 'ListItem', position: 2, name: chrome.breadcrumbTools, item: `${SITE_ORIGIN}${toolsIndexPath(lang)}` },
          { '@type': 'ListItem', position: 3, name, item: url },
        ],
      },
    ],
  }
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/** Один вопрос с ответом — то, что видно на странице и уходит в FAQPage. */
export interface ToolFaqItem {
  q: string
  a: string
}

/**
 * schema.org FAQPage языковой версии инструмента: те же вопросы и ответы
 * слово в слово, что видны на странице (items берутся из того же словаря,
 * что рисует блок FAQ). Строка уже экранирована от '</script>' — вставлять через
 * dangerouslySetInnerHTML как есть (см. ToolFaqJsonLd). Форма та же, что у
 * schetFaqJsonLd / nalogiFaqJsonLd / kontragentFaqJsonLd.
 */
export function toolFaqJsonLd(slug: string, lang: ToolLang, items: ReadonlyArray<ToolFaqItem>): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    '@id': `${toolUrl(slug, lang)}#faq`,
    inLanguage: TOOL_LOCALE[lang],
    mainEntity: items.map(item => ({
      '@type': 'Question',
      name: item.q,
      acceptedAnswer: { '@type': 'Answer', text: item.a },
    })),
  }
  return JSON.stringify(data).replace(/</g, '\\u003c')
}

/** «2024-03-05» → «05.03.2024»; всё, что не похоже на ISO-дату, — как есть. */
export function formatIsoDate(value: string | null | undefined): string | null {
  if (!value) return null
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})/)
  return m ? `${m[3]}.${m[2]}.${m[1]}` : value
}

/** Сумма в тенге с пробелами-разделителями — так пишут в РК на любом языке. */
export function formatTenge(n: number): string {
  return `${Math.round(n).toLocaleString('ru-RU')} ₸`
}
