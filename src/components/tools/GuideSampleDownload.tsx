import SampleDownloadLink from '@/components/tools/SampleDownloadLink'
import type { ToolLang } from '@/lib/tools-i18n'
import type { SampleCtaTool } from '@/lib/tools-i18n/sampleCta'
import { sampleDownload } from '@/lib/tools-i18n/sampleDownload'

// Кнопка «Скачать образец PDF» внутри гайда (15.11.2026: гайд про накладную З-2; 29.11.2026:
// гайд про АВР, tool="avr"). Гайд собирает запросы «образец», но образца в нём не было,
// только ссылка в генератор. Готовые PDF (public/samples) это те же формы приказа № 562,
// поэтому отдельные файлы не нужны. Тексты те же, что на страницах инструментов (вычитаны
// основателем 15.11.2026), новых строк нет. Событие аналитики cta / sample_guide, отдельно
// от sample_download.

export default function GuideSampleDownload({ lang, tool = 'nakladnaya' }: { lang: ToolLang; tool?: SampleCtaTool }) {
  const dl = sampleDownload(tool, lang)
  if (!dl) return null
  return (
    <div
      className="not-prose my-5 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl p-4"
      style={{ border: '1px solid var(--nav-border)', background: 'var(--nav-surface-chrome)' }}
      data-testid="guide-sample-download"
    >
      <SampleDownloadLink tool={tool} lang={lang} file={dl.file} label={dl.copy.button} variant="button" place="guide" />
      <span className="text-[12px]" style={{ color: 'var(--nav-text-muted)' }}>{dl.copy.hint}</span>
    </div>
  )
}
