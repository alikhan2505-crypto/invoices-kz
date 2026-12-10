'use client'
import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

export function XIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

// Bottom sheet on a phone, centred dialog from lg up. Portalled to <body>:
// the page now sits inside DesktopShell / .page-surface-in-shell, whose
// backdrop-filter makes it the containing block for `position: fixed` -- an
// in-tree overlay would be pinned to the (tall) page, not the viewport.
// Module-level so it is never re-created (and its content remounted) on a
// re-render of the page.
export function Sheet({ children, zClass, labelledBy, onBackdrop, onEscape }: {
  children: ReactNode; zClass: string; labelledBy?: string; onBackdrop?: () => void
  /** Если задан: Esc закрывает окно, а Tab не уходит из него на страницу под ним. */
  onEscape?: () => void
}) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const escapeRef = useRef(onEscape)
  useEffect(() => { escapeRef.current = onEscape })
  const trap = onEscape !== undefined
  useEffect(() => {
    if (!trap) return
    const dialog = dialogRef.current
    if (!dialog) return
    const opener = document.activeElement as HTMLElement | null
    if (!dialog.contains(document.activeElement)) dialog.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); escapeRef.current?.(); return }
      if (e.key !== 'Tab') return
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(
        'button:not([disabled]):not([tabindex="-1"]), input:not([disabled]), [href], select, textarea, [tabindex]:not([tabindex="-1"])',
      ))
      if (items.length === 0) { e.preventDefault(); return }
      const first = items[0]
      const last = items[items.length - 1]
      const active = document.activeElement
      if (e.shiftKey && (active === first || active === dialog || !dialog.contains(active))) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (active === last || !dialog.contains(active))) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (opener && document.contains(opener)) opener.focus()
    }
  }, [trap])
  if (typeof document === 'undefined') return null
  return createPortal(
    <div className={`fixed inset-0 ${zClass} flex items-end lg:items-center justify-center lg:p-6`}
      style={{ background: 'rgba(15, 17, 23, 0.55)' }}
      onClick={onBackdrop}>
      <div ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={labelledBy}
        className="outline-none w-full max-w-lg lg:max-w-md max-h-[92dvh] overflow-y-auto overscroll-contain rounded-t-3xl lg:rounded-3xl px-6 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))] shadow-2xl"
        style={{ background: 'var(--nav-surface-chrome)', color: 'var(--nav-text-primary)', border: '1px solid var(--nav-border-soft)' }}
        onClick={e => e.stopPropagation()}>
        {children}
      </div>
    </div>,
    document.body,
  )
}

export function SheetCloseButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-label={label}
      className="w-11 h-11 -mr-2 flex items-center justify-center rounded-xl flex-shrink-0 transition-colors hover:bg-[var(--nav-surface-glass)]"
      style={{ color: 'var(--nav-text-muted)' }}>
      <XIcon />
    </button>
  )
}
