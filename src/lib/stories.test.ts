import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import StoriesView from '@/app/tools/stories/StoriesView'
import sitemap from '@/app/sitemap'
import {
  STORIES_CHANNEL_URL, publishedStories, stories, storiesJsonLd, storiesMetadata, storiesSection,
  storyEmbedUrl, storyMetaLine, storyMinutes, type Story,
} from './stories'
import { TOOL_LANGS, toolAlternates, toolPath, toolUrl } from './tools-i18n'
import { toolsIndexCards, toolsIndexJsonLd, toolsIndexStoriesCard } from './tools-i18n/toolsIndex'

const CYRILLIC = /[А-Яа-яЁёӘәҒғҚқҢңӨөҰұҮүҺһІі]/

const make = (over: Partial<Story>): Story => ({ ...stories[0], ...over })
const SAMPLE: Story[] = [
  make({ slug: 'old', youtubeId: 'old', date: '2026-01-05' }),
  make({ slug: 'hidden', youtubeId: 'hidden', date: '2027-03-01', published: false }),
  make({ slug: 'new', youtubeId: 'new', date: '2027-02-01' }),
]

describe('список роликов', () => {
  it('slug и youtubeId уникальны, поля по формату', () => {
    expect(new Set(stories.map(s => s.slug)).size).toBe(stories.length)
    expect(new Set(stories.map(s => s.youtubeId)).size).toBe(stories.length)
    for (const s of stories) {
      expect(s.slug).toMatch(/^[a-z0-9-]+$/)
      expect(s.youtubeId, s.slug).toMatch(/^[A-Za-z0-9_-]{11}$/)
      expect(s.date, s.slug).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(s.duration, s.slug).toMatch(/^PT(\d+H)?(\d+M)?(\d+S)?$/)
    }
  })

  it('название и описание заполнены на трёх языках, в en нет кириллицы', () => {
    for (const s of stories) {
      for (const lang of TOOL_LANGS) {
        expect(s.title[lang].trim(), `${s.slug}.${lang}`).not.toBe('')
        expect(s.text[lang].trim(), `${s.slug}.${lang}`).not.toBe('')
      }
      expect(s.title.en + s.text.en, s.slug).not.toMatch(CYRILLIC)
    }
  })

  it('новые сверху, published: false не попадает ни в список, ни в разметку, ни в <head>', () => {
    expect(publishedStories(SAMPLE).map(s => s.slug)).toEqual(['new', 'old'])
    expect(storiesJsonLd('ru', SAMPLE)).not.toContain('hidden')
    expect(JSON.stringify(storiesMetadata('ru', SAMPLE))).not.toContain('hidden')
    expect(JSON.stringify(storiesMetadata('ru', SAMPLE))).toContain('/vi/new/')
  })
})

describe('плеер', () => {
  it('адрес с языком страницы (казахский именно kk), без autoplay', () => {
    for (const lang of TOOL_LANGS) {
      const url = storyEmbedUrl('fNf5-V0ztCI', lang)
      expect(url).toBe(`https://www.youtube.com/embed/fNf5-V0ztCI?cc_load_policy=1&cc_lang_pref=${lang}&hl=${lang}&playsinline=1`)
      expect(url).not.toContain('autoplay')
    }
  })

  it('минуты из длительности и строка про язык', () => {
    expect(storyMinutes('PT8M25S')).toBe(8)
    expect(storyMinutes('PT1H2M')).toBe(62)
    expect(storyMinutes('PT20S')).toBe(1)
    expect(storyMetaLine('PT8M25S', 'ru')).toBe('8 минут · на английском, субтитры на русском')
    expect(storyMetaLine('PT8M25S', 'kk')).toBe('8 минут · ағылшын тілінде, қазақша субтитрмен')
    expect(storyMetaLine('PT8M25S', 'en')).toBe('8 minutes · in English, with English subtitles')
    const ru = (m: number) => storyMetaLine(`PT${m}M`, 'ru').split(' ')[1]
    expect([1, 3, 5, 11, 12, 21, 22].map(ru)).toEqual(['минута', 'минуты', 'минут', 'минут', 'минут', 'минута', 'минуты'])
    expect(storyMetaLine('PT1M', 'en')).toMatch(/^1 minute ·/)
  })

  for (const lang of TOOL_LANGS) {
    it(`${lang}: страница рисует плеер каждого опубликованного ролика с обязательными атрибутами`, () => {
      const html = renderToStaticMarkup(createElement(StoriesView, { lang }))
      const frames = html.match(/<iframe[^>]*>/g) ?? []
      expect(frames).toHaveLength(publishedStories().length)
      frames.forEach((f, i) => {
        const s = publishedStories()[i]
        expect(f).toContain(`src="${storyEmbedUrl(s.youtubeId, lang).replaceAll('&', '&amp;')}"`)
        expect(f).toContain('allow="encrypted-media; fullscreen; picture-in-picture"')
        expect(f).toMatch(/allowfullscreen/i)
        expect(f).toMatch(/referrerpolicy="strict-origin-when-cross-origin"/i)
        expect(f).not.toContain('autoplay')
        expect(f.includes('loading="lazy"')).toBe(i > 0)
      })
      expect(html).toContain(storiesSection.title[lang])
      expect(html).toContain(storyMetaLine(stories[0].duration, lang))
      expect(html.split(STORIES_CHANNEL_URL)).toHaveLength(2)
    })
  }
})

describe('SEO', () => {
  it('canonical на себя, взаимный hreflang, свой заголовок, обложка ролика в og', () => {
    for (const lang of TOOL_LANGS) {
      const m = storiesMetadata(lang)
      expect(m.title).toBe(`${storiesSection.title[lang]} | invoices.kz`)
      expect(m.description).toBe(storiesSection.text[lang])
      expect(m.alternates?.canonical).toBe(toolUrl('stories', lang))
      expect(m.alternates?.languages).toEqual(toolAlternates('stories'))
      expect(JSON.stringify(m.openGraph?.images)).toContain(`/vi/${publishedStories()[0].youtubeId}/maxresdefault.jpg`)
    }
  })

  it('VideoObject со всеми полями на каждый ролик, строка безопасна для <script>', () => {
    const raw = storiesJsonLd('kk')
    expect(raw).not.toContain('<')
    const video = JSON.parse(raw)['@graph'][0].mainEntity.itemListElement[0].item
    expect(video).toMatchObject({
      '@type': 'VideoObject',
      name: stories[0].title.kk,
      description: stories[0].text.kk,
      uploadDate: '2026-12-29T00:00:00+05:00',
      duration: 'PT8M25S',
      embedUrl: 'https://www.youtube.com/embed/fNf5-V0ztCI',
    })
  })

  it('страница есть на трёх адресах и в sitemap, lastmod это дата нового ролика', () => {
    const byUrl = new Map(sitemap().map(e => [e.url, e]))
    for (const lang of TOOL_LANGS) {
      expect(fs.existsSync(path.join(process.cwd(), 'src/app', toolPath('stories', lang), 'page.tsx')), lang).toBe(true)
      const e = byUrl.get(toolUrl('stories', lang))
      expect(e?.lastModified, lang).toBe(publishedStories()[0].date)
      expect(e?.alternates?.languages).toEqual(toolAlternates('stories'))
    }
  })
})

describe('плитка на /tools', () => {
  it('последняя в разметке индекса, но не в списке инструментов (его показывают и гайды)', () => {
    for (const lang of TOOL_LANGS) {
      const card = toolsIndexStoriesCard(lang)
      expect(card).toEqual({ slug: 'stories', title: storiesSection.title[lang], text: storiesSection.text[lang] })
      expect(toolsIndexCards(lang).some(c => c.slug === 'stories')).toBe(false)
      const items = JSON.parse(toolsIndexJsonLd(lang))['@graph'][0].mainEntity.itemListElement
      expect(items).toHaveLength(toolsIndexCards(lang).length + 1)
      expect(items.at(-1)).toMatchObject({ position: items.length, name: card!.title, url: toolUrl('stories', lang) })
    }
  })
})
