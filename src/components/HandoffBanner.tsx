'use client'
import { useEffect, useRef, useState } from 'react'
import { usePathname } from 'next/navigation'
import { useLanguage, type Lang } from '@/components/LanguageProvider'
import { handoffFor, handoffProductName, handoffReturnHref, parseHandoff, type Handoff } from '@/lib/crossProduct'

const STORAGE_KEY = 'product_handoff'

const TEXT: Record<Lang, { from: (n: string) => string; back: (n: string) => string; close: string }> = {
  ru: { from: (n) => `Вы пришли из «${n}»`, back: (n) => `← Вернуться в «${n}»`, close: 'Закрыть' },
  kk: { from: (n) => `Сіз «${n}» бөлімінен келдіңіз`, back: (n) => `← «${n}» бөліміне оралу`, close: 'Жабу' },
  en: { from: (n) => `You came from ${n}`, back: (n) => `← Back to ${n}`, close: 'Close' },
}

// Keep the address clean; the banner lives on from storage. На следующем тике:
// при первой загрузке роутер Next перехватывает replaceState уже после нашего
// эффекта, и запись истории без его данных ломала «Назад» на эту страницу.
function cleanAddress() {
  setTimeout(() => {
    if (!parseHandoff(window.location.search)) return
    const url = new URL(window.location.href)
    url.searchParams.delete('from')
    url.searchParams.delete('back')
    window.history.replaceState(null, '', url.pathname + url.search + url.hash)
  }, 0)
}

function readStored(): Handoff | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const h = JSON.parse(raw) as Handoff
    return parseHandoff(`?from=${encodeURIComponent(h.from)}&back=${encodeURIComponent(h.back)}`)
  } catch {
    return null
  }
}

export default function HandoffBanner() {
  const { lang } = useLanguage()
  const pathname = usePathname()
  const [handoff, setHandoff] = useState<Handoff | null>(null)

  const barRef = useRef<HTMLDivElement>(null)

  const prevPathname = useRef<string | null>(null)
  const dismissed = useRef<Handoff | null>(null)
  // Хранилище недоступно (приватный режим): плашка живёт хотя бы до перезагрузки.
  const shown = useRef<Handoff | null>(null)

  // На каждой новой странице, а не один раз: переход внутри сайта (router.push)
  // этот компонент не пересоздаёт, и плашки после него не было (qa 29.12.2026).
  useEffect(() => {
    const fromUrl = parseHandoff(window.location.search)
    const next = handoffFor({ fromUrl, stored: readStored() ?? shown.current, pathname, prevPathname: prevPathname.current, dismissed: dismissed.current })
    prevPathname.current = pathname
    shown.current = next
    try {
      if (next) sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      else sessionStorage.removeItem(STORAGE_KEY)
    } catch { /* private mode */ }
    if (fromUrl) cleanAddress()
    setHandoff(prev => (prev && next && prev.from === next.from && prev.back === next.back ? prev : next))
  }, [pathname])

  // Плашка закреплена внизу экрана и раньше закрывала кнопку покупки Про в конце страницы
  // (прогон воронки Kaspi 07.11.2026, blocker). Теперь странице добавляется нижний отступ ровно
  // по высоте плашки: любой конец страницы можно прокрутить выше неё.
  useEffect(() => {
    const el = barRef.current
    if (!handoff || !el) return
    const prev = document.body.style.paddingBottom
    const apply = () => { document.body.style.paddingBottom = `${Math.ceil(el.getBoundingClientRect().height) + 32}px` }
    apply()
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(apply) : null
    ro?.observe(el)
    return () => { ro?.disconnect(); document.body.style.paddingBottom = prev }
  }, [handoff])

  if (!handoff) return null
  const t = TEXT[lang]
  const name = handoffProductName(handoff)

  function dismiss() {
    dismissed.current = handoff
    shown.current = null
    try { sessionStorage.removeItem(STORAGE_KEY) } catch { /* ignore */ }
    setHandoff(null)
  }

  return (
    <div
      ref={barRef}
      role="status"
      className="nav-glass"
      style={{
        position: 'fixed', left: 16, right: 16, marginInline: 'auto', width: 'fit-content', zIndex: 60,
        bottom: 'calc(env(safe-area-inset-bottom, 0px) + 16px)',
        display: 'flex', alignItems: 'center', gap: 4,
        maxWidth: 'calc(100vw - 32px)', padding: '4px 4px 4px 16px', borderRadius: 16, fontSize: 13,
      }}
    >
      <span style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, minWidth: 0 }}>
        <span style={{ color: 'var(--nav-text-secondary)' }}>{t.from(name)}</span>
        <a href={handoffReturnHref(handoff, window.location.hostname)} style={{ color: 'var(--nav-accent)', fontWeight: 600, display: 'inline-flex', alignItems: 'center', minHeight: 44 }}>{t.back(name)}</a>
      </span>
      <button type="button" onClick={dismiss} aria-label={t.close} style={{ color: 'var(--nav-text-muted)', fontSize: 20, lineHeight: 1, minWidth: 44, minHeight: 44, flexShrink: 0 }}>×</button>
    </div>
  )
}
