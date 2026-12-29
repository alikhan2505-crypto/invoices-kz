import type { ToolLang } from '@/lib/tools-i18n'

// Блок «Финансовые истории» на странице бесплатных инструментов (/tools, /tools/kk, /tools/en):
// короткие документальные ролики о крахах компаний (задание основателя от 29.12.2026, тексты
// его, посимвольно). Рисует src/lib/tools-i18n/StoriesBlock.tsx.
//
// НОВЫЙ РОЛИК = одна запись в stories: плеер, ряд обложек и разметка VideoObject берутся
// отсюда. В sitemap.ts при этом поднять дату toolsIndex. Ставить published: true после того,
// как на YouTube загружены субтитры ru, kk и en. Ролик с published: false не виден нигде.

export const STORIES_CHANNEL_URL = 'https://www.youtube.com/@DottedLineDisasters'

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
    ru: 'Канал Dotted Line Disasters на YouTube',
    kk: 'YouTube-тағы Dotted Line Disasters арнасы',
    en: 'Dotted Line Disasters on YouTube',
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

/** Обложка для ряда роликов и JSON-LD. В самом плеере её показывает YouTube. */
export function storyCoverUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/maxresdefault.jpg`
}

/** Запасная обложка: есть у каждого ролика, даже если maxresdefault YouTube не сделал. */
export function storyCoverFallbackUrl(youtubeId: string): string {
  return `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`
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

/** Ролик на языке страницы, готовый для показа. */
export interface StoryItem {
  slug: string
  title: string
  text: string
  meta: string
  embedUrl: string
  coverUrl: string
  coverFallbackUrl: string
}

/** Что уходит в браузер: только опубликованные ролики и только на языке страницы. */
export function storyItems(lang: ToolLang, list: readonly Story[] = stories): StoryItem[] {
  return publishedStories(list).map(s => ({
    slug: s.slug,
    title: s.title[lang],
    text: s.text[lang],
    meta: storyMetaLine(s.duration, lang),
    embedUrl: storyEmbedUrl(s.youtubeId, lang),
    coverUrl: storyCoverUrl(s.youtubeId),
    coverFallbackUrl: storyCoverFallbackUrl(s.youtubeId),
  }))
}

/** schema.org VideoObject на каждый опубликованный ролик, для JSON-LD страницы /tools. */
export function storyVideoObjects(lang: ToolLang, list: readonly Story[] = stories) {
  return publishedStories(list).map(s => ({
    '@type': 'VideoObject',
    name: s.title[lang],
    description: s.text[lang],
    thumbnailUrl: storyCoverUrl(s.youtubeId),
    uploadDate: `${s.date}T00:00:00+05:00`,
    duration: s.duration,
    embedUrl: `https://www.youtube.com/embed/${s.youtubeId}`,
    inLanguage: 'en',
  }))
}
