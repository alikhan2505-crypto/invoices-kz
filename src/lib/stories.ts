import type { Metadata } from 'next'
import { SITE_ORIGIN, TOOL_CHROME, TOOL_LOCALE, toolMetadata, toolUrl, toolsIndexUrl, type ToolLang } from '@/lib/tools-i18n'

// Раздел «Финансовые истории» в бесплатных инструментах (/tools/stories): короткие
// документальные ролики о крахах компаний (задание основателя от 29.12.2026, тексты его,
// посимвольно).
//
// НОВЫЙ РОЛИК = одна запись в stories, страницы править не нужно: список, разметка, картинка
// превью и дата в sitemap берутся отсюда. Ставить published: true после того, как на YouTube
// загружены субтитры ru, kk и en. Ролик с published: false не виден нигде.

export const STORIES_SLUG = 'stories'
export const STORIES_CHANNEL_URL = 'https://www.youtube.com/@WhoSignedThisHQ'

type Localized = Record<ToolLang, string>

export interface Story {
  slug: string
  /** Из адреса ролика: youtube.com/watch?v=<youtubeId>. */
  youtubeId: string
  /** Дата выхода по Алматы, YYYY-MM-DD. По ней сортируем: новые сверху. */
  date: string
  /** Длительность ISO 8601: PT8M25S. */
  duration: string
  published: boolean
  title: Localized
  text: Localized
}

export const storiesSection: { title: Localized; text: Localized; channel: Localized } = {
  title: {
    ru: 'Финансовые истории',
    kk: 'Қаржы тарихынан оқиғалар',
    en: 'Financial stories',
  },
  text: {
    ru: 'Короткие документальные ролики о том, как одна подпись меняла судьбу компаний.',
    kk: 'Бір қолтаңба компания тағдырын қалай өзгерткені туралы қысқа деректі роликтер.',
    en: 'Short documentaries about how one signature changed a company’s fate.',
  },
  channel: {
    ru: 'Канал Who Signed This? на YouTube',
    kk: 'YouTube-тағы Who Signed This? арнасы',
    en: 'Who Signed This? on YouTube',
  },
}

export const stories: readonly Story[] = [
  {
    slug: 'barings',
    youtubeId: 'fNf5-V0ztCI',
    date: '2026-12-29',
    duration: 'PT8M25S',
    published: true,
    title: {
      ru: 'Как банк с 233-летней историей продали за £1',
      kk: '233 жылдық тарихы бар банк қалай £1-ға сатылды',
      en: 'How a 233-year-old bank sold for £1',
    },
    text: {
      ru: 'Аудиторы попросили трейдера Ника Лисона доказать, что £50 млн существуют. Он прислал факс из собственной квартиры. Через три недели банка Barings не стало.',
      kk: 'Аудиторлар трейдер Ник Лисоннан £50 млн шынымен бар екенін дәлелдеуді сұрады. Ол өз пәтерінен факс жіберді. Үш аптадан кейін Barings банкі күйреді.',
      en: 'Auditors asked trader Nick Leeson to prove that £50 million was real. He sent a fax from his own apartment. Three weeks later Barings was gone.',
    },
  },
]

/** Опубликованные ролики, новые сверху. Всё, что видит посетитель и робот, берётся отсюда. */
export function publishedStories(list: readonly Story[] = stories): Story[] {
  return list.filter(s => s.published).sort((a, b) => b.date.localeCompare(a.date))
}

/**
 * Адрес плеера. autoplay сюда не добавлять: просмотры встроенных роликов с автозапуском
 * YouTube не засчитывает (задание основателя, 29.12.2026).
 */
export function storyEmbedUrl(youtubeId: string, lang: ToolLang): string {
  return `https://www.youtube.com/embed/${youtubeId}?cc_load_policy=1&cc_lang_pref=${lang}&hl=${lang}&playsinline=1`
}

/** Обложка для og и JSON-LD. На странице её показывает сам YouTube. */
export function storyCoverUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`
}

/** 'PT8M25S' -> 8. Округляем до ближайшей минуты, но не меньше одной. */
export function storyMinutes(duration: string): number {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(duration)
  if (!m) return 1
  const seconds = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)
  return Math.max(1, Math.round(seconds / 60))
}

function ruMinutes(n: number): string {
  const tens = n % 100
  const ones = n % 10
  if (tens >= 11 && tens <= 14) return 'минут'
  if (ones === 1) return 'минута'
  return ones >= 2 && ones <= 4 ? 'минуты' : 'минут'
}

/** Строка под плеером: длительность и язык. Озвучка у всех роликов английская. */
export function storyMetaLine(duration: string, lang: ToolLang): string {
  const n = storyMinutes(duration)
  if (lang === 'kk') return `${n} минут · ағылшын тілінде, қазақша субтитрмен`
  if (lang === 'en') return `${n} ${n === 1 ? 'minute' : 'minutes'} · in English, with English subtitles`
  return `${n} ${ruMinutes(n)} · на английском, субтитры на русском`
}

/**
 * <head> страницы: как у остальных инструментов (canonical, hreflang, og), но картинка
 * превью это обложка самого нового ролика, а не общая картинка про документы.
 */
export function storiesMetadata(lang: ToolLang, list: readonly Story[] = stories): Metadata {
  const title = storiesSection.title[lang]
  const text = storiesSection.text[lang]
  const visible = publishedStories(list)
  const meta = toolMetadata(STORIES_SLUG, lang, {
    title,
    description: text,
    keywords: [title, ...visible.map(s => s.title[lang])].join(', '),
    ogTitle: title,
    ogDescription: text,
    ogImageAlt: title,
  }, '/og/tools-index.png')
  if (visible.length === 0) return meta
  const cover = storyCoverUrl(visible[0].youtubeId)
  return {
    ...meta,
    openGraph: { ...meta.openGraph, images: [{ url: cover, width: 1280, height: 720, alt: visible[0].title[lang] }] },
    twitter: { ...meta.twitter, images: [cover] },
  }
}

/** schema.org: CollectionPage со списком VideoObject и хлебные крошки; '<' экранирован. */
export function storiesJsonLd(lang: ToolLang, list: readonly Story[] = stories): string {
  const url = toolUrl(STORIES_SLUG, lang)
  const chrome = TOOL_CHROME[lang]
  const name = storiesSection.title[lang]
  const data = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${url}#page`,
        name,
        description: storiesSection.text[lang],
        url,
        inLanguage: TOOL_LOCALE[lang],
        publisher: { '@id': `${SITE_ORIGIN}/#organization` },
        mainEntity: {
          '@type': 'ItemList',
          itemListElement: publishedStories(list).map((s, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            item: {
              '@type': 'VideoObject',
              name: s.title[lang],
              description: s.text[lang],
              thumbnailUrl: storyCoverUrl(s.youtubeId),
              uploadDate: `${s.date}T00:00:00+05:00`,
              duration: s.duration,
              embedUrl: `https://www.youtube.com/embed/${s.youtubeId}`,
              inLanguage: 'en',
            },
          })),
        },
      },
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: chrome.breadcrumbHome, item: SITE_ORIGIN },
          { '@type': 'ListItem', position: 2, name: chrome.breadcrumbTools, item: toolsIndexUrl(lang) },
          { '@type': 'ListItem', position: 3, name, item: url },
        ],
      },
    ],
  }
  return JSON.stringify(data).replace(/</g, '\\u003c')
}
