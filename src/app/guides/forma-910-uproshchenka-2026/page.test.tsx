import { describe, it, expect } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import RuPage from './page'
import KkPage from '../kk/forma-910-uproshchenka-2026/page'

// Декларация за II полугодие 2026 заполняется по нормам 2026 года, а калькулятор
// с 01.01.2027 открывается на 2027: ссылки в тексте гайда должны нести год.
// Плашка говорит про нормы 2027 года, её ссылка остаётся без параметра.
describe('гайд 910 за 2026 год ведёт в калькулятор с годом 2026', () => {
  for (const [lang, page, path] of [['ru', <RuPage key="ru" />, '/tools/nalogi'], ['kk', <KkPage key="kk" />, '/tools/kk/nalogi']] as const) {
    it(lang, () => {
      const markup = renderToStaticMarkup(page)
      const from = markup.indexOf('data-norms-2027-notice')
      const lead = markup.indexOf('class="lead"')
      expect(from).toBeGreaterThan(0)
      expect(lead).toBeGreaterThan(from)
      const links = (part: string) => [...part.matchAll(/href="([^"]*\/tools\/(?:kk\/)?nalogi[^"]*)"/g)].map(m => m[1])
      expect(links(markup.slice(from, lead))).toEqual([path])
      const body = [...markup.slice(lead).matchAll(/<p>[\s\S]*?<\/p>/g)].flatMap(m => links(m[0]))
      expect(body).toEqual(Array(3).fill(`${path}?year=2026`))
    })
  }
})
