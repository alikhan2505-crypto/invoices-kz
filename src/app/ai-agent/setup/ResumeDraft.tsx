'use client'
import type { Ref } from 'react'
import type { AiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import type { Lang } from '@/lib/i18n/aiAgent'
import { localizeDate } from '@/lib/date'
import type { DraftOffer } from './salonIntent'
import { PRIMARY_BTN, PRIMARY_STYLE, SECONDARY_BTN } from './wizardUi'

// «Подключить агента» на /salon, а непривязанный черновик уже есть: второго
// молча не создаём, решает владелец.

const LOCALES: Record<Lang, string> = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-US' }

// Черновики часто называются одинаково (название из профиля): различаем датой.
function createdLabel(iso: string | undefined, lang: Lang): string | null {
  const d = iso ? new Date(iso) : null
  if (!d || Number.isNaN(d.getTime())) return null
  return localizeDate(d, LOCALES[lang], { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })
}

export default function ResumeDraft({ s, lang, headingRef, drafts, onResume, onNew }: {
  s: AiAgentSetupDict
  lang: Lang
  headingRef: Ref<HTMLHeadingElement>
  drafts: DraftOffer[]
  onResume: (id: string) => void
  onNew: () => void
}) {
  return (
    <div>
      <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold mb-1 outline-none" style={{ color: 'var(--nav-text-primary)' }}>{s.resumeTitle}</h2>
      <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{s.resumeText}</p>
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
        {drafts.map(d => {
          const created = drafts.length > 1 ? createdLabel(d.createdAt, lang) : null
          return (
            <button key={d.id} type="button" onClick={() => onResume(d.id)} className={`${PRIMARY_BTN} min-w-0 flex-col !gap-0`} style={PRIMARY_STYLE}>
              <span className="max-w-full break-words">{s.resumeContinue(d.name)}</span>
              {created && <span className="text-xs font-normal">{s.resumeCreated(created)}</span>}
            </button>
          )
        })}
        <button type="button" onClick={onNew} className={SECONDARY_BTN} style={{ color: 'var(--nav-text-primary)' }}>{s.resumeNew}</button>
      </div>
    </div>
  )
}
