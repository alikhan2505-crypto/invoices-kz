// kk: вычитка носителем ждёт основателя
import type { Metadata } from 'next'
import { toolMetadata } from '@/lib/tools-i18n'
import ToolJsonLd from '@/lib/tools-i18n/ToolJsonLd'
import ToolFaqJsonLd from '@/lib/tools-i18n/ToolFaqJsonLd'
import { normsYearAt } from '@/lib/kzNorms'
import ZarplataTool from '../../zarplata/ZarplataTool'
import { zarplataDictFor } from '../../zarplata/dict'

// Языковая версия /tools/zarplata (kk). Серверная обёртка: metadata
// (canonical + hreflang ru/kk/en), schema.org (WebApplication + FAQPage),
// сам калькулятор это клиентский ZarplataTool. Схема: docs/tools-i18n-pattern.md.
// Картинка превью пока общая с /tools/nalogi (отдельную tool-zarplata.png ещё
// не нарисовали): четвёртый аргумент toolMetadata.
const LANG = 'kk' as const

// Год норм (задача № 34): страница статическая и пересобирается раз в час (ISR),
// год берётся по времени Алматы при сборке. 1 января калькулятор сам переходит
// на нормы нового года без деплоя. Год уходит в клиентский компонент пропсом,
// чтобы сервер и браузер показали одно и то же.
export const revalidate = 3600

export function generateMetadata(): Metadata {
  return toolMetadata('zarplata', LANG, zarplataDictFor(normsYearAt(new Date()))[LANG].seo, '/og/tool-nalogi.png')
}

export default function Page() {
  const now = new Date()
  const year = normsYearAt(now)
  const t = zarplataDictFor(year)[LANG]
  return (
    <>
      <ToolJsonLd slug="zarplata" lang={LANG} name={t.h1} description={t.seo.description} />
      <ToolFaqJsonLd slug="zarplata" lang={LANG} items={t.faq} />
      <ZarplataTool lang={LANG} year={year} now={now.getTime()} />
    </>
  )
}
