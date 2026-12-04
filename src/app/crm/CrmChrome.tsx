'use client'
// Рабочая рамка CRM (эскиз 04.12.2026): верхняя строка с организацией, поиском и периодом, окно
// быстрого перехода по Ctrl K и строка состояния внизу. Меню слева живёт в SiteNav.tsx (crmLinks).

import { useRouter } from 'next/navigation'
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { crmLinks } from '@/components/SiteNav'
import { listCounterparties, listItems, searchDocuments } from '@/lib/crm/client/data'
import type { CrmCounterparty, CrmDocument, CrmItem } from '@/lib/crm/client/types'
import { crmAccess, type CrmContextValue } from '@/lib/crm/client/useCrm'
import { formatMoney } from '@/lib/crm/money'
import { almatyDate, almatyMonth, formatDay } from '@/lib/crm/period'
import type { Lang } from '@/lib/crm/types'
import { CRM_TEXT } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { CRM_SHELL_TEXT } from '@/lib/i18n/crmShell'
import { CrmDialog, Mono, monthLabel, monthOptions } from './ui'

// ---------------------------------------------------------------------------
// Верхняя строка

export function CrmTopBar({ value, lang, onSearch }: { value: CrmContextValue; lang: Lang; onSearch: () => void }) {
  const t = CRM_SHELL_TEXT[lang]
  const w = CRM_TEXT[lang].workspace
  const [current] = useState(() => almatyMonth(new Date()))
  // На Mac подсказка ⌘ K; узнаём только в браузере, на сервере и при гидрации Ctrl K
  const mac = useSyncExternalStore(noSubscribe, isMac, () => false)

  return (
    <header className="crm-topbar">
      <div className="crm-topbar-org">
        {value.orgs.length > 1 ? (
          <select
            aria-label={w.org}
            value={value.org.id}
            onChange={(e) => value.setActiveOrg(e.target.value)}
            className="crm-input crm-topbar-select"
          >
            {value.orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
          </select>
        ) : (
          <span className="crm-text crm-strong crm-topbar-name">{value.org.name}</span>
        )}
        {value.org.bin && <span className="crm-muted">{w.bin} <Mono>{value.org.bin}</Mono></span>}
      </div>

      <button type="button" className="crm-search-trigger" onClick={onSearch} aria-keyshortcuts="Control+K Meta+K">
        <SearchIcon />
        <span className="crm-search-label">{t.search}</span>
        <span className="crm-search-short">{t.searchShort}</span>
        <kbd className="crm-kbd">{mac ? '⌘ K' : 'Ctrl K'}</kbd>
      </button>

      <div className="crm-topbar-period">
        <span className="crm-muted" aria-hidden="true">{t.period}</span>
        <select
          aria-label={t.period}
          value={value.period}
          onChange={(e) => value.setPeriod(e.target.value)}
          className="crm-input crm-topbar-select"
        >
          {monthOptions(current, value.period).map((m) => <option key={m} value={m}>{monthLabel(m, lang)}</option>)}
        </select>
      </div>
    </header>
  )
}

const noSubscribe = () => () => {}
const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent)

function SearchIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true">
      <circle cx="7" cy="7" r="4.5" />
      <path d="m10.5 10.5 3 3" />
    </svg>
  )
}

/** Ctrl K / ⌘ K открывает быстрый переход. По коду клавиши: в русской раскладке key = «л». */
export function useSearchShortcut(open: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyK') {
        e.preventDefault()
        open()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
}

// ---------------------------------------------------------------------------
// Быстрый переход

interface Hit {
  id: string
  group: 'sections' | 'actions' | 'counterparties' | 'documents' | 'items'
  label: string
  hint: string
  href: string
}

const GROUP_ORDER: readonly Hit['group'][] = ['sections', 'actions', 'documents', 'counterparties', 'items']
const PER_GROUP = 5

const norm = (s: string) => s.toLocaleLowerCase('ru').replace(/ё/g, 'е')

export function CommandPalette({ value, lang, onClose }: { value: CrmContextValue; lang: Lang; onClose: () => void }) {
  const router = useRouter()
  const t = CRM_SHELL_TEXT[lang]
  const docText = CRM_LEDGER_TEXT[lang]
  const access = crmAccess(value.roles)
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState('')
  const [refs, setRefs] = useState<{ cps: CrmCounterparty[]; items: CrmItem[] } | null>(null)
  const [docs, setDocs] = useState<{ query: string; list: CrmDocument[] | 'error' } | null>(null)
  const [active, setActive] = useState(0)
  const orgId = value.org.id

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  // Справочники один раз на открытие окна: поиск по ним мгновенный, в браузере
  useEffect(() => {
    let alive = true
    Promise.all([listCounterparties(orgId), listItems(orgId)]).then(
      ([cps, items]) => alive && setRefs({ cps, items }),
      () => alive && setRefs({ cps: [], items: [] }),
    )
    return () => {
      alive = false
    }
  }, [orgId])

  // Документы ищет база по номеру; ответ на старый запрос не перекрывает новый
  const q = query.trim()
  useEffect(() => {
    if (!q || !access.readLedger) return
    let alive = true
    const timer = setTimeout(() => {
      searchDocuments(orgId, q).then(
        (list) => alive && setDocs({ query: q, list }),
        () => alive && setDocs({ query: q, list: 'error' }),
      )
    }, 180)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [q, orgId, access.readLedger])

  const hits = useMemo<Hit[]>(() => {
    const n = norm(q)
    const has = (s: string | null | undefined) => !n || (s ? norm(s).includes(n) : false)
    const out: Hit[] = []
    for (const l of crmLinks) {
      if (l.soon || !(has(l.label[lang]) || has(l.group[lang]))) continue
      out.push({ id: `s:${l.href}`, group: 'sections', label: l.label[lang], hint: l.group[lang], href: l.href })
    }
    if (access.writeLedger) {
      const actions = [
        ['sale', t.actions.sale],
        ['receipt', t.actions.receipt],
        ['opening_balance', t.actions.opening],
      ] as const
      for (const [type, label] of actions) {
        if (has(label)) out.push({ id: `a:${type}`, group: 'actions', label, hint: '', href: `/crm/ledger/documents/new?type=${type}` })
      }
    }
    if (n && docs?.query === q && docs.list !== 'error') {
      for (const d of docs.list) {
        out.push({
          id: `d:${d.id}`,
          group: 'documents',
          label: `${docText.docTypeShort[d.docType as keyof typeof docText.docTypeShort] ?? d.docType} ${d.number ?? ''}`.trim(),
          hint: `${formatDay(almatyDate(d.docDate))}, ${formatMoney(d.amount, lang)}`,
          href: `/crm/ledger/documents/${d.id}`,
        })
      }
    }
    if (n && refs) {
      let c = 0
      for (const cp of refs.cps) {
        if (!(has(cp.name) || has(cp.binIin))) continue
        out.push({ id: `c:${cp.id}`, group: 'counterparties', label: cp.name, hint: cp.binIin ?? t.palette.cpHint, href: `/crm/ledger/documents?cp=${cp.id}` })
        if (++c >= PER_GROUP) break
      }
      c = 0
      for (const it of refs.items) {
        if (!(has(it.name) || has(it.sku))) continue
        out.push({ id: `i:${it.id}`, group: 'items', label: it.name, hint: t.palette.itemHint, href: `/crm/refs/items?q=${encodeURIComponent(it.name)}` })
        if (++c >= PER_GROUP) break
      }
    }
    return GROUP_ORDER.flatMap((g) => out.filter((h) => h.group === g))
  }, [q, lang, refs, docs, access.writeLedger, t, docText])

  const index = hits.length === 0 ? -1 : Math.min(active, hits.length - 1)
  const go = (h: Hit) => {
    onClose()
    router.push(h.href)
  }
  const searching = Boolean(q) && access.readLedger && docs?.query !== q

  return (
    <CrmDialog title={t.palette.title} closeLabel={CRM_TEXT[lang].common.close} onClose={onClose}>
      <div className="crm-palette">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={index >= 0 ? `${listId}-${index}` : undefined}
          aria-label={t.palette.input}
          placeholder={t.palette.input}
          autoComplete="off"
          spellCheck={false}
          className="crm-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setActive(0)
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault()
              setActive((i) => (hits.length ? (Math.min(i, hits.length - 1) + 1) % hits.length : 0))
            } else if (e.key === 'ArrowUp') {
              e.preventDefault()
              setActive((i) => (hits.length ? (Math.min(i, hits.length - 1) - 1 + hits.length) % hits.length : 0))
            } else if (e.key === 'Enter' && index >= 0) {
              e.preventDefault()
              go(hits[index])
            }
          }}
        />
        <ul id={listId} role="listbox" aria-label={t.palette.title} className="crm-palette-list">
          {hits.map((h, i) => (
            <PaletteRow
              key={h.id}
              hit={h}
              id={`${listId}-${i}`}
              active={i === index}
              heading={i === 0 || hits[i - 1].group !== h.group ? t.palette[h.group] : null}
              onPick={() => go(h)}
              onHover={() => setActive(i)}
            />
          ))}
        </ul>
        <p className="crm-muted crm-palette-foot" role="status">
          {docs?.query === q && docs.list === 'error'
            ? t.palette.failed
            : searching
              ? t.palette.searching
              : hits.length === 0
                ? t.palette.empty
                : t.palette.keys}
        </p>
      </div>
    </CrmDialog>
  )
}

function PaletteRow({
  hit, id, active, heading, onPick, onHover,
}: { hit: Hit; id: string; active: boolean; heading: string | null; onPick: () => void; onHover: () => void }) {
  const ref = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [active])
  return (
    <>
      {heading && <li role="presentation" className="crm-palette-head">{heading}</li>}
      <li
        ref={ref}
        id={id}
        role="option"
        aria-selected={active}
        className="crm-palette-item"
        data-active={active ? 'true' : undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onPick}
        onMouseMove={active ? undefined : onHover}
      >
        <span className="crm-text crm-palette-label">{hit.label}</span>
        {hit.hint && <span className="crm-muted crm-palette-hint">{hit.hint}</span>}
      </li>
    </>
  )
}

// ---------------------------------------------------------------------------
// Строка состояния

export function CrmStatusBar({ value, lang }: { value: CrmContextValue; lang: Lang }) {
  const t = CRM_SHELL_TEXT[lang]
  const roles = value.roles.map((r) => t.roles[r]).join(', ')
  return (
    <footer className="crm-statusbar">
      <span><span className="crm-statusbar-key">{t.status.base}:</span> {value.org.name}</span>
      {roles && <span><span className="crm-statusbar-key">{t.status.role}:</span> {roles}</span>}
      <span><span className="crm-statusbar-key">{t.status.period}:</span> {monthLabel(value.period, lang)}</span>
      <span className="crm-statusbar-end">{t.status.adminOnly}</span>
    </footer>
  )
}
