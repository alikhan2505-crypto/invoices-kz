'use client'
// Общие части экранов CRM. Цвет только классами crm-theme.css: у всего текста класс вида
// .crm-root .crm-*, иначе ручная тёмная тема перекрасит его (см. комментарий про сброс в css).
// Здесь и на страницах CRM запрещены h2/h3, font-bold/semibold/medium на span и div, text-white,
// bg-white, text-gray-*, border-b и порталы в body (план этапа 1а, D3).

import { usePathname } from 'next/navigation'
import { useEffect, useId, useRef } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import PageContainer from '@/components/PageContainer'
import PageHeader from '@/components/PageHeader'
import { crmLinks } from '@/components/SiteNav'
import Skeleton from '@/components/Skeleton'
import type { KgdRisk } from '@/lib/crm/kgdRisk'
import { formatMoney } from '@/lib/crm/money'
import { almatyDate, formatDay, shiftMonth } from '@/lib/crm/period'
import type { DocStatus } from '@/lib/crm/client/types'
import type { Lang } from '@/lib/crm/types'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'

export function CrmPage({
  title,
  subtitle,
  backHref,
  actions,
  children,
}: {
  title: string
  subtitle?: React.ReactNode
  backHref?: string
  actions?: React.ReactNode
  children: React.ReactNode
}) {
  const { lang } = useLanguage()
  const crumb = useCrumb(lang)
  return (
    <main className="crm-main">
      <PageContainer variant="full" className="crm-wide">
        {crumb && <div className="crm-crumb">{crumb}</div>}
        <PageHeader
          title={title}
          subtitle={subtitle}
          backHref={backHref}
          right={actions}
          titleClassName="crm-page-title"
          animate={false}
          stackRightOnMobile
        />
        <div className="crm-stack">{children}</div>
      </PageContainer>
    </main>
  )
}

/** Группа меню над заголовком страницы («Учёт», «Продажи и клиенты»): та же, что в левом меню. */
function useCrumb(lang: Lang): string | null {
  const path = usePathname()
  const link = crmLinks
    .filter((l) => !l.soon && (path === l.href || path.startsWith(`${l.href}/`)))
    .sort((a, b) => b.href.length - a.href.length)[0]
  return link ? link.group[lang] : null
}

export function Panel({
  title,
  aside,
  children,
  className = '',
  caps = false,
}: {
  title?: React.ReactNode
  aside?: React.ReactNode
  children: React.ReactNode
  className?: string
  /** заголовок прописными, как у разделов рабочего стола */
  caps?: boolean
}) {
  return (
    <section className={`crm-panel ${className}`}>
      {title && (
        <div className="crm-panel-head">
          <div className={caps ? 'crm-h2 crm-caps' : 'crm-h2'}>{title}</div>
          {aside}
        </div>
      )}
      {children}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Кнопки и поля

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement>

const button = (kind: string) =>
  function CrmButton({ className = '', type = 'button', ...rest }: ButtonProps) {
    return <button {...rest} type={type} className={`crm-btn ${kind} ${className}`} />
  }

export const PrimaryButton = button('crm-btn--primary')
export const GhostButton = button('')
export const PostButton = button('crm-btn--post')
export const QuietButton = button('crm-btn--quiet')

export function IconButton({ label, children, ...rest }: ButtonProps & { label: string }) {
  return (
    <button {...rest} type="button" aria-label={label} title={label} className="crm-btn crm-btn--icon">
      {children}
    </button>
  )
}

/** Подпись, подсказка и ошибка поля. children получает id и описание ошибки для самого поля. */
export function Field({
  label,
  hint,
  error,
  className = '',
  children,
}: {
  label: string
  hint?: string
  error?: string | null
  className?: string
  children: (control: { id: string; 'aria-invalid'?: true; 'aria-describedby'?: string }) => React.ReactNode
}) {
  const id = useId()
  const noteId = `${id}-note`
  const note = error ?? hint
  return (
    <div className={`crm-field ${className}`}>
      <label htmlFor={id} className="crm-label">{label}</label>
      {children({
        id,
        ...(error ? { 'aria-invalid': true as const } : {}),
        ...(note ? { 'aria-describedby': noteId } : {}),
      })}
      {note && <span id={noteId} className={error ? 'crm-error' : 'crm-hint'}>{note}</span>}
    </div>
  )
}

export function SearchInput({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      type="search"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      aria-label={placeholder}
      autoComplete="off"
      spellCheck={false}
      className="crm-input"
    />
  )
}

// ---------------------------------------------------------------------------
// Значения и метки

/** Сумма обычным шрифтом с табличными цифрами: в моноширинном может не быть знака ₸. */
export function MoneyCell({ value, lang, currency = false }: { value: string; lang: Lang; currency?: boolean }) {
  return <span className="crm-num">{formatMoney(value, lang, { currency })}</span>
}

export function Mono({ children }: { children: React.ReactNode }) {
  return <span className="crm-mono">{children}</span>
}

export type Tone = 'ok' | 'bad' | 'warn' | 'accent' | 'neutral'

export function Badge({ tone = 'neutral', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className="crm-badge" data-tone={tone}>{children}</span>
}

const STATUS_TONE: Record<DocStatus, Tone> = { draft: 'neutral', posted: 'ok', marked_deleted: 'bad' }

export function StatusBadge({ status, lang }: { status: DocStatus; lang: Lang }) {
  return <Badge tone={STATUS_TONE[status]}>{CRM_LEDGER_TEXT[lang].status[status]}</Badge>
}

/** Полоса КГД словами: цвет только повторяет текст. */
export function KgdBadge({ risk, lang }: { risk: KgdRisk | null; lang: Lang }) {
  const t = CRM_TEXT[lang].cp
  if (!risk) return <span className="crm-muted">{t.notChecked}</span>
  const tone: Tone = risk.band === 'clean' ? 'ok' : risk.band === 'critical' ? 'bad' : risk.band === 'warning' ? 'warn' : 'neutral'
  const flags = risk.flags.map((f) =>
    fill(t.flag[f], { sum: risk.totalArrear === null ? '' : formatMoney(String(risk.totalArrear), lang) }),
  )
  return (
    <span className="crm-actions">
      <Badge tone={tone}>{t.band[risk.band]}</Badge>
      <span className="crm-muted">
        {[...flags, fill(t.checkedAt, { date: formatDay(almatyDate(risk.checkedAt)) })].join(', ')}
      </span>
    </span>
  )
}

/** Отметка проверки: галочка, крестик или точка ожидания. */
export function CheckMark({ state }: { state: 'ok' | 'bad' | 'wait' }) {
  return (
    <svg
      className={`crm-check-mark ${state === 'ok' ? 'crm-ok' : state === 'bad' ? 'crm-bad' : 'crm-muted'}`}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {state === 'ok' && <path d="M3 8.5 6.5 12 13 4.5" />}
      {state === 'bad' && <path d="M4 4l8 8M12 4l-8 8" />}
      {state === 'wait' && <circle cx="8" cy="8" r="2" fill="currentColor" />}
    </svg>
  )
}

/** Уведомление рядом с действием. Ошибки читаются сразу, остальное спокойно. */
export function Notice({ tone = 'neutral', actions, children }: { tone?: Tone; actions?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="crm-notice" data-tone={tone} role={tone === 'bad' ? 'alert' : 'status'}>
      {children}
      {actions && <div className="crm-actions">{actions}</div>}
    </div>
  )
}

export function EmptyState({ title, text, actions }: { title: string; text: string; actions?: React.ReactNode }) {
  return (
    <div className="crm-panel crm-empty">
      <div className="crm-h2">{title}</div>
      <p className="crm-muted">{text}</p>
      {actions && <div className="crm-actions">{actions}</div>}
    </div>
  )
}

export function NoRights({ lang }: { lang: Lang }) {
  const t = CRM_TEXT[lang].common
  return <EmptyState title={t.noRightsTitle} text={t.noRightsText} />
}

/** Заготовка таблицы на время загрузки: заголовок страницы уже на экране. */
export function TableSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div className="crm-panel crm-panel-body" aria-busy="true">
      <div className="crm-stack">
        {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className="h-5" />)}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Реестр

export interface Column<T> {
  key: string
  label: string
  render: (row: T) => React.ReactNode
  /** главная ячейка: на телефоне становится заголовком карточки */
  primary?: boolean
  num?: boolean
  /** длинный текст: на телефоне занимает всю ширину под подписью */
  wide?: boolean
}

/**
 * Таблица-реестр. На телефоне строка превращается в карточку «подпись: значение», поэтому роли
 * таблицы заданы явно: смена display отнимает их у некоторых браузеров.
 */
export function RegistryTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  onOpen,
}: {
  caption: string
  columns: readonly Column<T>[]
  rows: readonly T[]
  rowKey: (row: T) => string
  /** Открыть строку щелчком. Для клавиатуры в главной ячейке обязана быть ссылка. */
  onOpen?: (row: T) => void
}) {
  return (
    <div className="crm-panel">
      <div className="crm-table-wrap">
        <table role="table" aria-label={caption} className={`crm-table crm-table--stack ${onOpen ? 'crm-table--rows' : ''}`}>
          <thead role="rowgroup">
            <tr role="row">
              {columns.map((c) => (
                <th key={c.key} role="columnheader" scope="col" className={c.num ? 'crm-num' : undefined}>{c.label}</th>
              ))}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                role="row"
                onClick={onOpen ? (e) => {
                  if ((e.target as HTMLElement).closest('a, button')) return
                  if (window.getSelection()?.toString()) return
                  onOpen(row)
                } : undefined}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    role="cell"
                    data-label={c.label}
                    data-primary={c.primary ? 'true' : undefined}
                    data-wide={c.wide ? 'true' : undefined}
                    className={c.num ? 'crm-num' : undefined}
                  >
                    {c.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Месяц

export const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/

export function monthLabel(ym: string, lang: Lang): string {
  return `${CRM_TEXT[lang].months[Number(ym.slice(5)) - 1]} ${ym.slice(0, 4)}`
}

const MONTHS_BACK = 36

/** Последние три года, следующий месяц и выбранный месяц, даже если он старше. */
export function monthOptions(current: string, selected: string): string[] {
  const list = Array.from({ length: MONTHS_BACK + 2 }, (_, i) => shiftMonth(current, 1 - i))
  if (selected && !list.includes(selected)) list.push(selected)
  return list.sort().reverse()
}

/** Выбор месяца списком; со стрелками там, где месяц обязателен. */
export function MonthPicker({
  value,
  current,
  lang,
  onChange,
  allowAll = false,
}: {
  /** 'YYYY-MM' или '' (все месяцы) */
  value: string
  /** текущий месяц по Алматы */
  current: string
  lang: Lang
  onChange: (ym: string) => void
  allowAll?: boolean
}) {
  const t = CRM_TEXT[lang].common
  return (
    <Field label={t.month}>
      {(control) => (
        <div className="crm-actions" style={{ flexWrap: 'nowrap' }}>
          {!allowAll && (
            <IconButton label={t.prevMonth} onClick={() => onChange(shiftMonth(value, -1))}><Arrow flip /></IconButton>
          )}
          <select {...control} value={value} onChange={(e) => onChange(e.target.value)} className="crm-input">
            {allowAll && <option value="">{t.allMonths}</option>}
            {monthOptions(current, value).map((m) => (
              <option key={m} value={m}>{monthLabel(m, lang)}</option>
            ))}
          </select>
          {!allowAll && (
            <IconButton label={t.nextMonth} onClick={() => onChange(shiftMonth(value, 1))}><Arrow /></IconButton>
          )}
        </div>
      )}
    </Field>
  )
}

function Arrow({ flip = false }: { flip?: boolean }) {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={flip ? 'M10 3 5 8l5 5' : 'm6 3 5 5-5 5'} />
    </svg>
  )
}

export function CrossIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <path d="m4 4 8 8M12 4l-8 8" />
    </svg>
  )
}

// ---------------------------------------------------------------------------
// Диалог

/**
 * Диалог на нативном <dialog> в верхнем слое: остаётся внутри .crm-root (правила и токены CRM
 * действуют), не зависит от прокрутки каркаса, фокус внутри держит сам браузер, Esc закрывает.
 * Закрытие по щелчку мимо выключено: в форме это потеря введённого.
 */
export function CrmDialog({
  title,
  closeLabel,
  onClose,
  size = 'form',
  children,
}: {
  title: string
  closeLabel: string
  onClose: () => void
  size?: 'form' | 'wide'
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (!d.open) d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      className="crm-dialog"
      data-size={size}
      // Esc: закрывает страница, а не браузер, чтобы её состояние не разошлось с окном
      onCancel={(e) => {
        if (e.target !== e.currentTarget) return
        e.preventDefault()
        onClose()
      }}
    >
      <div className="crm-dialog-head">
        <div id={titleId} className="crm-h2">{title}</div>
        <IconButton label={closeLabel} onClick={onClose}><CrossIcon /></IconButton>
      </div>
      <div className="crm-dialog-body">{children}</div>
    </dialog>
  )
}
