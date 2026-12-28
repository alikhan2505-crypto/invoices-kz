'use client'
import type { Ref } from 'react'
import type { AiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import { TEMPLATE_KEYS, type TemplateKey } from '@/lib/aiAgent/agentTemplates'
import { CheckIcon, PRIMARY_BTN, PRIMARY_STYLE } from './wizardUi'

// Шаг 1 «Бизнес»: четыре карточки. Нажатие само создаёт черновик (или меняет
// шаблон у уже созданного) и ведёт дальше, отдельной кнопки «Создать» нет.

const PATHS: Record<TemplateKey, string[]> = {
  // ножницы
  salon: ['M6 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', 'M20 4 8.1 15.9', 'M14.5 14.5 20 20', 'M8.1 8.1 12 12'],
  // пакет
  shop: ['M6 7h12l1.2 13H4.8L6 7Z', 'M9 10V6a3 3 0 0 1 6 0v4'],
  // портфель
  services: ['M4 8h16v11H4z', 'M9 8V5h6v3', 'M4 13h16'],
  // три точки в круге
  other: ['M8 12h.01', 'M12 12h.01', 'M16 12h.01', 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z'],
}

function TemplateIcon({ name }: { name: TemplateKey }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {PATHS[name].map(d => <path key={d} d={d} />)}
    </svg>
  )
}

export default function BusinessStep({ s, headingRef, selected, busy, error, onPick, onNext }: {
  s: AiAgentSetupDict
  headingRef: Ref<HTMLHeadingElement>
  selected: TemplateKey | null
  busy: TemplateKey | null
  error: boolean
  onPick: (key: TemplateKey) => void
  onNext: () => void
}) {
  return (
    <div>
      <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold mb-1 outline-none" style={{ color: 'var(--nav-text-primary)' }}>{s.businessTitle}</h2>
      <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{s.businessText}</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {TEMPLATE_KEYS.map(key => {
          const current = selected === key
          return (
            <button key={key} type="button" onClick={() => onPick(key)} disabled={busy !== null} aria-pressed={current} aria-busy={busy === key || undefined}
              data-template={key}
              className="nav-glass rounded-2xl p-4 text-left flex items-start gap-3 transition-colors hover:bg-[color:var(--nav-accent-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--nav-accent)] disabled:cursor-default"
              style={{ outline: current ? '2px solid var(--nav-accent)' : undefined, outlineOffset: current ? -2 : undefined, opacity: busy !== null && busy !== key ? 0.55 : 1 }}>
              <span className="flex items-center justify-center w-11 h-11 rounded-xl flex-shrink-0" style={{ background: 'var(--nav-bg)', color: 'var(--nav-accent)' }}>
                <TemplateIcon name={key} />
              </span>
              <span className="min-w-0">
                <span className="block text-base font-semibold" style={{ color: 'var(--nav-text-primary)' }}>{s.templates[key].title}</span>
                <span className="block text-sm mt-0.5" style={{ color: 'var(--nav-text-secondary)' }}>{s.templates[key].text}</span>
                {(busy === key || current) && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold mt-1.5" style={{ color: 'var(--nav-accent)' }}>
                    {busy === key ? s.creating : <><CheckIcon /> {s.templateSelected}</>}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      <div role="alert" className="text-sm mt-3 empty:hidden" style={{ color: 'var(--nav-critical)' }}>{error ? s.createError : null}</div>
      <p className="text-sm mt-4" style={{ color: 'var(--nav-text-muted)' }}>{s.businessOffNote}</p>
      {selected && (
        <div className="flex justify-end mt-4">
          <button type="button" onClick={onNext} disabled={busy !== null} className={PRIMARY_BTN} style={PRIMARY_STYLE}>{s.next}</button>
        </div>
      )}
    </div>
  )
}
