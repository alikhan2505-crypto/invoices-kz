'use client'
import { useEffect, useState } from 'react'
import { track } from '@vercel/analytics'
import { useLanguage } from '@/components/LanguageProvider'
import { TOOL_CHROME, type ToolLang } from './index'
import { anonymousToolHref } from './signedInDestination'
import { logToolEvent, readVisitorId } from './toolEvents'
import { isToolEventTool } from '@/lib/toolEvents/schema'
import { AFTER_DOC_REPEAT_ON, afterDocRepeatCopy, isAfterDocRepeatPreview, type RepeatDocTool } from './afterDocRepeat'

// Приглашение в кабинет сразу после созданного документа (13.11.2026). Раньше
// человек, сделавший один документ и ушедший, не видел ни одной кнопки
// регистрации: единственная кнопка в самом инструменте стояла в карточке «лимит
// исчерпан» (после трёх документов), а общая карточка внизу страницы уходит за
// экран. Показывается только анонимному человеку после успешного документа и
// пока лимит не исчерпан (тогда стоит своя карточка лимита). Клик пишется в
// tool_events как cta / after_doc, показы считаются по событиям doc.
//
// Текст честный: реквизиты из документа правда лежат в браузере и в кабинете
// сохраняются одним нажатием (ToolRequisitesOffer в /create). Про тарифы ничего
// не обещаем, КП, акты и накладные в кабинете платные.
//
// 23.12.2026 (Г1): гостю, который уже делал документ в другой день, другой текст
// (afterDocRepeat.ts) и метка after_doc_repeat. Пока проверка идёт (до 3 секунд),
// карточку не рисуем, чтобы текст не сменился на глазах; ошибка — прежний текст.

type Variant = 'base' | 'repeat'
const CHECK_TIMEOUT_MS = 3000

export default function ToolAfterDocCard({ source, lang, show }: { source: string; lang: ToolLang; show: boolean }) {
  const { setLang } = useLanguage()
  const t = TOOL_CHROME[lang]
  const repeatCopy = afterDocRepeatCopy(lang, source as RepeatDocTool)
  // Предпросмотр (?after_doc=repeat) читается после монтирования: адрес на сервере не виден.
  const [preview, setPreview] = useState(false)
  const [checked, setChecked] = useState<Variant | null>(null)

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (repeatCopy && isAfterDocRepeatPreview(window.location.search)) setPreview(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const needsCheck = show && !preview && AFTER_DOC_REPEAT_ON && !!repeatCopy
  useEffect(() => {
    if (!needsCheck || checked) return
    const visitor = readVisitorId()
    // Id браузера живёт только в localStorage, поэтому читается здесь, после монтирования.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!visitor) { setChecked('base'); return }
    const ctrl = new AbortController()
    const timer = setTimeout(() => ctrl.abort(), CHECK_TIMEOUT_MS)
    fetch(`/api/tools/repeat-visitor?visitor=${encodeURIComponent(visitor)}`, { cache: 'no-store', signal: ctrl.signal })
      .then(r => (r.ok ? r.json() : null))
      .then(d => setChecked(d?.repeat === true ? 'repeat' : 'base'))
      .catch(() => setChecked('base'))
      .finally(() => clearTimeout(timer))
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [needsCheck, checked])

  const variant: Variant | null = preview ? 'repeat' : !needsCheck ? 'base' : checked
  const visible = (show || preview) && variant !== null
  const isRepeat = variant === 'repeat' && !!repeatCopy
  const medium = isRepeat ? 'after_doc_repeat' : 'after_doc'
  const title = isRepeat ? repeatCopy.title : t.afterDocTitle
  const body = isRepeat ? repeatCopy.body : t.afterDocBody
  const button = isRepeat ? repeatCopy.button : t.afterDocButton

  return (
    <div aria-live="polite">
      {visible && (
        <div className="nav-glass nav-card-accent rounded-2xl p-5 mb-4" data-testid="tool-after-doc" data-variant={isRepeat ? 'repeat' : 'base'}>
          <div className="text-sm font-bold mb-1" style={{ color: 'var(--nav-text-primary)' }}>{title}</div>
          <p className="text-[13px] mb-3" style={{ color: 'var(--nav-text-secondary)' }}>{body}</p>
          <a
            href={anonymousToolHref(source, medium)}
            onClick={() => {
              setLang(lang)
              track('tool_after_doc_click', { source, lang, variant: isRepeat ? 'repeat' : 'base' })
              if (isToolEventTool(source)) logToolEvent('cta', source, { lang, medium })
            }}
            className="inline-flex items-center justify-center min-h-11 rounded-xl px-5 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5"
            style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}
          >
            {button}
          </a>
        </div>
      )}
    </div>
  )
}
