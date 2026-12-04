'use client'
// Панель проводок. До проведения показывает, что получится, после: что записано в книге.

import { useState } from 'react'
import { formatMoney, formatQty } from '@/lib/crm/money'
import { shortHash } from '@/lib/crm/posting/hash'
import { describeRule } from '@/lib/crm/posting/templates'
import type { Issue, Lang, Movement } from '@/lib/crm/types'
import { fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { CheckMark, Mono, QuietButton } from '../../ui'

export type PanelContent =
  | { kind: 'empty' | 'fixRows' | 'loadingStock' }
  | { kind: 'stockFailed'; retry: () => void }
  | { kind: 'issues'; issues: readonly Issue[] }
  /** hash = null, пока считается */
  | { kind: 'live'; movements: readonly Movement[]; hash: string | null }
  /** hash: сохранён в документе; matches: совпал ли с ним хеш, пересчитанный по записям книги */
  | { kind: 'stored'; movements: readonly Movement[]; hash: string | null; matches: boolean }

/** id аналитики → название */
export type NameOf = (id: string) => string | undefined

const OPEN_KEY = 'crm_postings_panel'

/** Открыта ли панель: выбор человека, запоминается в этом браузере. */
export function usePanelOpen(): [boolean, () => void] {
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(OPEN_KEY) !== 'closed'
    } catch {
      return true
    }
  })
  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      localStorage.setItem(OPEN_KEY, next ? 'open' : 'closed')
    } catch {
      // запомнится только до перезагрузки
    }
  }
  return [open, toggle]
}

export function issueText(issue: Issue, lang: Lang): string {
  const params: Record<string, string> = { ...issue.params }
  // Количества в замечании движка ровно с тремя знаками, человеку хвостовые нули не нужны
  for (const key of ['available', 'requested']) {
    if (params[key] !== undefined) params[key] = formatQty(params[key], lang)
  }
  return fill(CRM_LEDGER_TEXT[lang].issue[issue.code], params)
}

export default function PostingsPanel({
  content,
  nameOf,
  open,
  onToggle,
  lang,
}: {
  content: PanelContent
  nameOf: NameOf
  open: boolean
  onToggle: () => void
  lang: Lang
}) {
  const t = CRM_LEDGER_TEXT[lang].panel
  return (
    <section className="crm-panel crm-postings" aria-label={t.title}>
      <div className="crm-panel-head">
        <div>
          <span className="crm-h2">{t.title}</span>{' '}
          <span className="crm-muted">{content.kind === 'stored' ? t.stored : t.live}</span>
        </div>
        <QuietButton onClick={onToggle} aria-expanded={open} aria-label={`${open ? t.hide : t.show}: ${t.title}`}>
          {open ? t.hide : t.show}
        </QuietButton>
      </div>
      {open && <PanelBody content={content} nameOf={nameOf} lang={lang} />}
    </section>
  )
}

function PanelBody({ content, nameOf, lang }: { content: PanelContent; nameOf: NameOf; lang: Lang }) {
  const t = CRM_LEDGER_TEXT[lang].panel
  switch (content.kind) {
    case 'empty':
    case 'fixRows':
    case 'loadingStock':
      return <p className="crm-panel-body crm-muted">{t[content.kind]}</p>
    case 'stockFailed':
      return (
        <div className="crm-panel-body">
          <p className="crm-text">{t.stockFailed}</p>
          <QuietButton onClick={content.retry}>{t.retry}</QuietButton>
        </div>
      )
    case 'issues':
      return (
        <>
          <p className="crm-panel-body crm-text crm-strong">{fill(t.issues, { n: content.issues.length })}</p>
          <ul className="crm-issues">
            {content.issues.map((issue, i) => (
              <li key={i}>
                <span className="crm-muted">
                  {issue.lineNo === null ? t.document : fill(t.line, { n: issue.lineNo })}
                </span>
                <div className="crm-text crm-bad">{issueText(issue, lang)}</div>
              </li>
            ))}
          </ul>
        </>
      )
    case 'live':
    case 'stored':
      return (
        <>
          <ol className="crm-entries">
            {content.movements.map((m) => <Entry key={m.lineNo} movement={m} nameOf={nameOf} lang={lang} />)}
          </ol>
          <div className="crm-panel-body">
            <div className="crm-hash">
              <span className="crm-muted">{t.hash}</span>
              {content.hash && <span className="crm-text"><Mono>{shortHash(content.hash)}</Mono></span>}
            </div>
            {content.kind === 'live' ? (
              <p className="crm-hint">{t.hashHint}</p>
            ) : (
              <p className="crm-hash">
                <CheckMark state={content.matches ? 'ok' : 'bad'} />
                <span className={`crm-muted ${content.matches ? '' : 'crm-bad'}`}>
                  {content.matches ? t.storedOk : t.storedBad}
                </span>
              </p>
            )}
          </div>
        </>
      )
  }
}

function Entry({ movement: m, nameOf, lang }: { movement: Movement; nameOf: NameOf; lang: Lang }) {
  const { panel: t, doc } = CRM_LEDGER_TEXT[lang]
  // Порядок как у человека в голове: кто, что, где
  const analytics = [
    m.drCounterpartyId, m.crCounterpartyId, m.drItemId, m.crItemId, m.drWarehouseId, m.crWarehouseId,
  ].filter((id): id is string => id !== null)
  const facts = [
    describeRule(m.ruleId, lang),
    m.sourceLineNo === null ? null : fill(t.line, { n: m.sourceLineNo }),
    m.qty === null ? null : fill(t.qty, { n: formatQty(m.qty, lang) }),
  ].filter(Boolean)
  return (
    <li>
      <div className="crm-entry-head">
        <span className="crm-entry-accounts">
          {doc.sideDr} <b className="crm-mono">{m.dr}</b> {doc.sideCr} <b className="crm-mono">{m.cr}</b>
        </span>
        <span className="crm-text crm-strong crm-num">{formatMoney(m.amount, lang)}</span>
      </div>
      <div className="crm-muted">{facts.join(', ')}</div>
      {analytics.length > 0 && (
        <div className="crm-muted">{analytics.map((id) => nameOf(id) ?? t.missingRef).join(', ')}</div>
      )}
    </li>
  )
}
