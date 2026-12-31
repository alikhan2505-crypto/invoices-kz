'use client'
import { useId, useLayoutEffect, useRef } from 'react'

// Столько после открытия окно нажатий не принимает: второе касание двойного нажатия на карточке попадало бы
// в кнопку окна, оказавшуюся под пальцем.
const OPENING_MS = 400

// Окно вопроса в планировщике вместо системного confirm(). Нативный <dialog>: фокус внутри, Escape, возврат
// фокуса и слой поверх страницы даёт браузер. Вид в planner-form.css (.plnr-dialog).
export function PlannerDialog({ title, backLabel, onClose, action, children }: {
  title: string
  backLabel: string
  onClose: () => void
  // Кнопка действия; без неё окно только закрывается.
  action?: { label: string; disabled?: boolean; onClick: () => void }
  children?: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const openedAtRef = useRef(0)
  const titleId = useId()

  useLayoutEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    const page = document.documentElement
    if (window.innerWidth > page.clientWidth) page.style.scrollbarGutter = 'stable'
    dialog.showModal()
    openedAtRef.current = Date.now()
    // Не на кнопке: случайный Enter ничего не сделает, а программа чтения с экрана прочтёт вопрос.
    dialog.focus()
    return () => {
      dialog.close()
      page.style.scrollbarGutter = ''
    }
  }, [])

  function act() {
    // Кнопка может погаснуть на время запроса, и фокус ушёл бы из окна.
    ref.current?.focus()
    action?.onClick()
  }

  return (
    <dialog
      ref={ref}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
      className="plnr-dialog plnr-card"
      onCancel={e => { e.preventDefault(); onClose() }}
      onClickCapture={e => {
        if (Date.now() - openedAtRef.current >= OPENING_MS) return
        e.preventDefault()
        e.stopPropagation()
      }}
      // Само окно занимает всё своё место содержимым: щелчок именно по нему это щелчок мимо.
      onClick={e => { if (e.target === e.currentTarget) onClose() }}
    >
      <div className="plnr-dialog-inner">
        <h3 id={titleId} className="font-medium">{title}</h3>
        {children && <div className="plnr-dialog-body text-sm">{children}</div>}
        <div className="plnr-dialog-actions">
          {action && (
            <button type="button" disabled={action.disabled} onClick={act} className="plnr-accent disabled:opacity-50 rounded-lg text-sm font-medium">
              {action.label}
            </button>
          )}
          <button type="button" onClick={onClose} className="plnr-quiet rounded-lg text-sm">{backLabel}</button>
        </div>
      </div>
    </dialog>
  )
}
