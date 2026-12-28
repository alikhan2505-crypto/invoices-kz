import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import sitemap from '@/app/sitemap'
import {
  STORIES_CHANNEL_URL, publishedStories, stories, storiesSection, storyEmbedUrl, storyItems, storyMetaLine,
  storyMinutes, storyVideoObjects, type Story,
} from './stories'
import { TOOL_LANGS, toolsIndexUrl, type ToolLang } from './tools-i18n'
import StoriesBlock from './tools-i18n/StoriesBlock'
import ToolsIndexView from './tools-i18n/ToolsIndexView'
import { toolsIndexCards, toolsIndexJsonLd } from './tools-i18n/toolsIndex'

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

  it('новые сверху, published: false не попадает ни на страницу, ни в разметку', () => {
    expect(publishedStories(SAMPLE).map(s => s.slug)).toEqual(['new', 'old'])
    expect(storyItems('ru', SAMPLE).map(s => s.slug)).toEqual(['new', 'old'])
    expect(JSON.stringify(storyItems('ru', SAMPLE))).not.toContain('hidden')
    expect(JSON.stringify(storyVideoObjects('ru', SAMPLE))).not.toContain('hidden')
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

})

const block = (lang: ToolLang, list?: readonly Story[]) => renderToStaticMarkup(createElement(StoriesBlock, {
  title: storiesSection.title[lang],
  text: storiesSection.text[lang],
  channel: { label: storiesSection.channel[lang], href: STORIES_CHANNEL_URL },
  items: storyItems(lang, list),
}))
const framesOf = (html: string) => html.match(/<iframe[^>]*>/g) ?? []
const buttonsOf = (html: string) => html.match(/<button.*?<\/button>/g) ?? []

describe('блок на /tools', () => {
  for (const lang of TOOL_LANGS) {
    it(`${lang}: на странице один плеер новейшего ролика с обязательными атрибутами`, () => {
      const html = renderToStaticMarkup(createElement(ToolsIndexView, { lang }))
      const newest = publishedStories()[0]
      const frames = framesOf(html)
      expect(frames).toHaveLength(1)
      expect(frames[0]).toContain(`src="${storyEmbedUrl(newest.youtubeId, lang).replaceAll('&', '&amp;')}"`)
      expect(frames[0]).toContain('allow="encrypted-media; fullscreen; picture-in-picture"')
      expect(frames[0]).toMatch(/allowfullscreen/i)
      expect(frames[0]).toMatch(/referrerpolicy="strict-origin-when-cross-origin"/i)
      expect(frames[0]).toContain('loading="lazy"')
      expect(frames[0]).not.toContain('autoplay')
      for (const s of [storiesSection.title[lang], storiesSection.text[lang], newest.title[lang], newest.text[lang], storyMetaLine(newest.duration, lang)]) {
        expect(html).toContain(s)
      }
      expect(html.split(STORIES_CHANNEL_URL)).toHaveLength(2)
      // Отдельной страницы нет, и ссылок на неё тоже.
      expect(html).not.toContain('/stories"')
    })
  }

  it('один ролик: ряда обложек нет', () => {
    const html = block('ru', [SAMPLE[0]])
    expect(framesOf(html)).toHaveLength(1)
    expect(buttonsOf(html)).toHaveLength(0)
    expect(html).not.toContain('<img')
  })

  it('несколько роликов: плеер один, под ним обложки-кнопки с названиями, отмечен текущий', () => {
    const list = SAMPLE.map(s => ({ ...s, title: { ...s.title, ru: `Ролик ${s.slug}` } }))
    const html = block('ru', list)
    expect(framesOf(html)).toHaveLength(1)
    expect(framesOf(html)[0]).toContain('/embed/new?')
    const buttons = buttonsOf(html)
    expect(buttons).toHaveLength(2)
    expect(buttons[0]).toContain('aria-pressed="true"')
    expect(buttons[0]).toContain('Ролик new')
    expect(buttons[0]).toContain('https://i.ytimg.com/vi/new/maxresdefault.jpg')
    expect(buttons[1]).toContain('aria-pressed="false"')
    expect(buttons[1]).toContain('Ролик old')
    expect(html).not.toContain('/hidden')
    expect(html.indexOf('<iframe')).toBeLessThan(html.indexOf('<button'))
  })

  it('роликов нет: блока нет', () => {
    expect(block('ru', [])).toBe('')
  })
})

describe('SEO', () => {
  it('VideoObject каждого ролика в разметке /tools, список инструментов прежний', () => {
    for (const lang of TOOL_LANGS) {
      const raw = toolsIndexJsonLd(lang)
      expect(raw).not.toContain('<')
      const graph: Record<string, unknown>[] = JSON.parse(raw)['@graph']
      const videos = graph.filter(n => n['@type'] === 'VideoObject')
      expect(videos).toHaveLength(publishedStories().length)
      expect(videos[0]).toEqual({
        '@type': 'VideoObject',
        name: stories[0].title[lang],
        description: stories[0].text[lang],
        thumbnailUrl: 'https://i.ytimg.com/vi/fNf5-V0ztCI/maxresdefault.jpg',
        uploadDate: '2026-12-29T00:00:00+05:00',
        duration: 'PT8M25S',
        embedUrl: 'https://www.youtube.com/embed/fNf5-V0ztCI',
        inLanguage: 'en',
      })
      const list = (graph[0].mainEntity as { itemListElement: { name: string }[] }).itemListElement
      expect(list.map(i => i.name)).toEqual(toolsIndexCards(lang).map(c => c.title))
      // Этот же список показывают /guides и /guides/kk: ролики туда не попадают.
      expect(JSON.stringify(toolsIndexCards(lang))).not.toContain(storiesSection.title[lang])
    }
  })

  it('отдельной страницы роликов нет: ни маршрутов, ни строк в sitemap', () => {
    for (const dir of ['', 'kk/', 'en/']) {
      expect(fs.existsSync(path.join(process.cwd(), `src/app/tools/${dir}stories`)), dir).toBe(false)
    }
    const urls = sitemap().map(e => e.url)
    expect(urls.filter(u => u.includes('stories'))).toEqual([])
    for (const lang of TOOL_LANGS) expect(urls).toContain(toolsIndexUrl(lang))
  })
})
