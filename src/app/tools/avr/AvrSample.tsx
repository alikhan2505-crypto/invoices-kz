import ToolSampleSwitch from '@/components/tools/ToolSampleSwitch'
import ToolSampleCta from '@/components/tools/ToolSampleCta'
import { SampleDownloadTopLink } from '@/components/tools/ToolSampleDownload'
import type { ToolLang } from '@/lib/tools-i18n'
import { avrDict } from './dict'
import { sampleCtaCopy, SAMPLE_CTA_TARGET_ID } from '@/lib/tools-i18n/sampleCta'
import { avrSampleGuidePath, avrSampleAnchorLabel, avrSampleCopy, buildAvrSampleDoc, SAMPLE_ANCHOR_ID } from './sample'

// Серверная обёртка блока «Образец» для /tools/avr на трёх языках. Не
// клиентский компонент: страница передаёт его в AvrTool как children, так что
// образец попадает в серверный HTML и не утяжеляет браузерный бандл.
export default function AvrSample({ lang }: { lang: ToolLang }) {
  const cta = sampleCtaCopy('avr', lang)
  return (
    <>
      <ToolSampleSwitch
        tool="avr"
        lang={lang}
        id={SAMPLE_ANCHOR_ID}
        idPrefix="avr-sample"
        copy={avrSampleCopy[lang]}
        docs={{ no_vat: buildAvrSampleDoc('no_vat'), vat_16: buildAvrSampleDoc('vat_16') }}
        guide={{ href: avrSampleGuidePath(lang), label: avrDict[lang].sampleGuideLink }}
        labels={avrDict[lang].vatOptions}
      />
      {/* Кнопка под образцом: возвращает к форме (макет согласован 14.11.2026). */}
      {cta && <ToolSampleCta tool="avr" lang={lang} copy={cta} targetId={SAMPLE_CTA_TARGET_ID.avr} />}
    </>
  )
}

// Ссылка-якорь «Смотреть образец акта ↓» над формой: тем, кто пришёл за
// образцом, не надо листать форму. Серверный компонент, обычный <a href="#…">
// (стандартный переход по фрагменту, без JS), фокусируется с клавиатуры. Фон
// --nav-bg совпадает с фоном инструмента, чтобы не было шва.
export function AvrSampleLink({ lang }: { lang: ToolLang }) {
  return (
    <div style={{ background: 'var(--nav-bg)' }}>
      <div className="max-w-3xl mx-auto px-4 lg:px-6 pt-4 flex flex-wrap gap-x-5 gap-y-1">
        <a href={`#${SAMPLE_ANCHOR_ID}`} className="text-sm font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--nav-accent)' }}>
          {avrSampleAnchorLabel[lang]}
        </a>
        <SampleDownloadTopLink tool="avr" lang={lang} />
      </div>
    </div>
  )
}
