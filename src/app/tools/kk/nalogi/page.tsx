import type { Metadata } from 'next'
import { toolMetadata } from '@/lib/tools-i18n'
import ToolJsonLd from '@/lib/tools-i18n/ToolJsonLd'
import { normsYearAt } from '@/lib/kzNorms'
import NalogiTool from '../../nalogi/NalogiTool'
import { nalogiDictFor, nalogiFaqJsonLd } from '../../nalogi/dict'

// Языковая версия /tools/nalogi (kk). Серверная обёртка: metadata
// (canonical + hreflang ru/kk/en), schema.org (WebApplication + FAQPage),
// сам калькулятор — клиентский NalogiTool. Схема — docs/tools-i18n-pattern.md.
const LANG = 'kk' as const

// Год норм (задача № 34): страница статическая и пересобирается раз в час (ISR),
// год берётся по времени Алматы при сборке. 1 января калькулятор сам переходит
// на нормы нового года без деплоя. Год уходит в клиентский компонент пропсом,
// чтобы сервер и браузер показали одно и то же.
export const revalidate = 3600

export function generateMetadata(): Metadata {
  return toolMetadata('nalogi', LANG, nalogiDictFor(normsYearAt(new Date()))[LANG].seo)
}

export default function Page() {
  const now = new Date()
  const year = normsYearAt(now)
  const t = nalogiDictFor(year)[LANG]
  return (
    <>
      <ToolJsonLd slug="nalogi" lang={LANG} name={t.h1} description={t.seo.description} />
      {/* Строка из своего словаря, '<' уже экранирован в nalogiFaqJsonLd. */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: nalogiFaqJsonLd(LANG, year) }} />
      <NalogiTool lang={LANG} year={year} now={now.getTime()} />
    </>
  )
}
