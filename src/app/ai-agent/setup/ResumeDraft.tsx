'use client'
import type { Ref } from 'react'
import type { AiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import { PRIMARY_BTN, PRIMARY_STYLE, SECONDARY_BTN } from './wizardUi'

// «Подключить агента» на /salon, а непривязанный черновик уже есть: второго
// молча не создаём, решает владелец.

export default function ResumeDraft({ s, headingRef, drafts, onResume, onNew }: {
  s: AiAgentSetupDict
  headingRef: Ref<HTMLHeadingElement>
  drafts: { id: string; name: string }[]
  onResume: (id: string) => void
  onNew: () => void
}) {
  return (
    <div>
      <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold mb-1 outline-none" style={{ color: 'var(--nav-text-primary)' }}>{s.resumeTitle}</h2>
      <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{s.resumeText}</p>
      <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2">
        {drafts.map(d => (
          <button key={d.id} type="button" onClick={() => onResume(d.id)} className={`${PRIMARY_BTN} min-w-0 break-words`} style={PRIMARY_STYLE}>{s.resumeContinue(d.name)}</button>
        ))}
        <button type="button" onClick={onNew} className={SECONDARY_BTN} style={{ color: 'var(--nav-text-primary)' }}>{s.resumeNew}</button>
      </div>
    </div>
  )
}
