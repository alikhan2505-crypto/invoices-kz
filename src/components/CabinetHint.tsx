'use client'
import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { supabase } from '@/lib/supabase'
import { useLanguage } from '@/components/LanguageProvider'
import { avrToolHref, CABINET_HINTS_TEXTS, cabinetHintsLang } from '@/lib/i18n/cabinetHints'
import { BIN_WATCH_PAGE_PATH } from '@/lib/binWatch/pendingIntent'
import type { HintKey, HintVariant } from '@/lib/cabinetHints/rules'
import { ADD_EMAIL_HREF } from '@/components/AddEmailCard'

// Подсказка «попробуйте соседний сервис» на /history и /invoice/[id] (спека
// docs/superpowers/specs/2026-12-21-cabinet-hints-design.md). Что показать, решает
// сервер (/api/cabinet-hints); здесь только отрисовка и события показа, нажатия и «Скрыть».
// Русский и казахский интерфейс; при английском ничего не запрашивается и не рисуется.
// Админ открывает любую подсказку параметром ?hint=<ключ>; в предпросмотре события не пишутся.
// Без анимации появления: подсказка необязательна, контент не прячется до анимации.

type HintEvent = 'view' | 'click' | 'dismiss'

interface Hint {
  key: HintKey
  variant: HintVariant
  invoiceId: string | null
  clientName: string | null
  bin: string | null
  watchLimit: number | null
  preview: boolean
}

type Props =
  | { page: 'history'; className?: string }
  | { page: 'invoice'; invoiceId: string; onRemind: () => void; className?: string }

type WatchPhase = { kind: 'idle' } | { kind: 'busy' } | { kind: 'done' } | { kind: 'error'; message: string }

/** Событие подсказки; в предпросмотре и без токена ничего не шлёт. Сбой сети не мешает странице. */
function postHintEvent(token: string | null, h: Hint, event: HintEvent) {
  if (!token || h.preview) return
  fetch('/api/cabinet-hints', {
    method: 'POST',
    keepalive: true,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ hint: h.key, event, ...(h.invoiceId ? { invoice: h.invoiceId } : {}) }),
  }).catch(() => {})
}

function previewParam(): string | null {
  try {
    return new URLSearchParams(window.location.search).get('hint')
  } catch {
    return null
  }
}

export default function CabinetHint(props: Props) {
  const { lang } = useLanguage()
  const hintsLang = cabinetHintsLang(lang)
  const T = CABINET_HINTS_TEXTS[hintsLang ?? 'ru']
  const page = props.page
  const invoiceId = props.page === 'invoice' ? props.invoiceId : null
  const [hint, setHint] = useState<Hint | null>(null)
  const [watch, setWatch] = useState<WatchPhase>({ kind: 'idle' })
  const tokenRef = useRef<string | null>(null)
  const sendEvent = (h: Hint, event: HintEvent) => postHintEvent(tokenRef.current, h, event)

  useEffect(() => {
    if (!hintsLang) return
    let alive = true
    const preview = previewParam()
    const query = new URLSearchParams({ page })
    if (invoiceId) query.set('invoice', invoiceId)
    if (preview) query.set('preview', preview)
    ;(async () => {
      const { data } = await supabase.auth.getSession()
      const token = data.session?.access_token
      if (!token) return
      tokenRef.current = token
      const res = await fetch(`/api/cabinet-hints?${query}`, { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' })
      if (!res.ok) return
      const json = await res.json().catch(() => null)
      const next = (json?.hint ?? null) as Hint | null
      if (!alive || !next) return
      setHint(next)
      postHintEvent(token, next, 'view')
    })().catch(() => {})
    return () => { alive = false }
  }, [hintsLang, page, invoiceId])

  if (!hintsLang || !hint) return null
  const current = hint

  function dismiss() {
    if (watch.kind !== 'done') sendEvent(current, 'dismiss')
    setHint(null)
  }

  function remind() {
    sendEvent(current, 'click')
    setHint(null)
    if (props.page === 'invoice') props.onRemind()
  }

  async function startWatch() {
    if (watch.kind === 'busy' || watch.kind === 'done') return
    if (!current.bin) { setWatch({ kind: 'error', message: T.watchNoBin }); return }
    setWatch({ kind: 'busy' })
    try {
      const res = await fetch('/api/bin-watch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokenRef.current ?? ''}` },
        body: JSON.stringify({ bin: current.bin }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.ok) { sendEvent(current, 'click'); setWatch({ kind: 'done' }); return }
      if (data?.error === 'limit') { setWatch({ kind: 'error', message: T.watchLimit(Number(data?.limit) || current.watchLimit || 0) }); return }
      if (data?.error === 'invalid_bin') { setWatch({ kind: 'error', message: T.watchInvalid }); return }
      setWatch({ kind: 'error', message: T.watchError })
    } catch {
      setWatch({ kind: 'error', message: T.watchError })
    }
  }

  const title = current.key === 'avr'
    ? T.avrTitle
    : current.key === 'bin_watch'
      ? T.watchTitle
      : current.variant === 'overdue' ? T.reminderOverdueTitle : T.reminderViewedTitle
  // Вошедшему через WhatsApp без почты письмо слать некуда: сначала добавить почту (карточка на дашборде).
  const noEmail = current.key === 'bin_watch' && current.variant === 'no_email'
  const body = current.key === 'avr'
    ? T.avrBody
    : current.key === 'bin_watch'
      ? (noEmail ? T.watchNoEmailBody : T.watchBody(current.watchLimit ?? 5))
      : T.reminderBody

  const primaryClass = 'rounded-xl px-4 min-h-11 inline-flex items-center justify-center text-sm font-semibold disabled:opacity-60'
  const primaryStyle = { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }
  const secondaryClass = 'rounded-xl px-3 min-h-11 inline-flex items-center text-sm'

  return (
    <section className={`nav-glass rounded-xl px-4 py-4 ${props.className ?? ''}`} aria-label={title}>
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-sm font-semibold" style={{ color: 'var(--nav-text-primary)' }}>{title}</h2>
        {current.preview && (
          <span className="text-[11px] px-2 py-0.5 rounded-full flex-shrink-0"
            style={{ color: 'var(--nav-text-muted)', border: '1px solid var(--nav-border)' }}>
            {T.previewBadge}
          </span>
        )}
      </div>

      {watch.kind === 'done' ? (
        <p role="status" className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--nav-success)' }}>{T.watchDone}</p>
      ) : (
        <p className="text-xs mt-1 leading-relaxed" style={{ color: 'var(--nav-text-secondary)' }}>{body}</p>
      )}
      {watch.kind === 'error' && (
        <p role="alert" className="text-xs mt-2" style={{ color: 'var(--nav-critical)' }}>{watch.message}</p>
      )}

      <div className="flex flex-wrap items-center gap-2 mt-3">
        {current.key === 'avr' && (
          <Link href={avrToolHref(hintsLang)} prefetch={false} onClick={() => sendEvent(current, 'click')} className={primaryClass} style={primaryStyle}>
            {T.avrAction}
          </Link>
        )}
        {current.key === 'reminder' && (
          <button type="button" onClick={remind} className={primaryClass} style={primaryStyle}>{T.reminderAction}</button>
        )}
        {noEmail && (
          <Link href={ADD_EMAIL_HREF} prefetch={false} onClick={() => sendEvent(current, 'click')} className={primaryClass} style={primaryStyle}>
            {T.watchNoEmailAction}
          </Link>
        )}
        {current.key === 'bin_watch' && !noEmail && (watch.kind === 'done' ? (
          <Link href={BIN_WATCH_PAGE_PATH} prefetch={false} className={primaryClass} style={primaryStyle}>{T.watchOpenList}</Link>
        ) : (
          <button type="button" onClick={startWatch} disabled={watch.kind === 'busy'} className={primaryClass} style={primaryStyle}>
            {watch.kind === 'busy' ? T.watchBusy : T.watchAction}
          </button>
        ))}
        <button type="button" onClick={dismiss} className={secondaryClass} style={{ color: 'var(--nav-text-muted)' }}>{T.dismiss}</button>
      </div>
    </section>
  )
}
