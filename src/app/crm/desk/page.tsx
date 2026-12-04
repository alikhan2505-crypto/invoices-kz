'use client'
// Рабочий стол: деньги, долги и запасы на конец месяца, итог месяца и сверка книг.

import Link from 'next/link'
import { useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import Skeleton from '@/components/Skeleton'
import { booksVerdict } from '@/lib/crm/booksCheck'
import { fetchBooks, fetchNames, fetchOsvRaw, listDocuments } from '@/lib/crm/client/data'
import type { CrmDocument } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { formatMoney } from '@/lib/crm/money'
import { buildOsv, deskKpis, type DeskKpis } from '@/lib/crm/osv'
import { almatyMonth, formatDay, monthBounds } from '@/lib/crm/period'
import type { Lang } from '@/lib/crm/types'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import DocumentsTable from '../ledger/documents/DocumentsTable'
import { CheckMark, CrmPage, EmptyState, NoRights, Panel, QuietButton, TableSkeleton, monthLabel } from '../ui'

const RECENT = 8

interface DeskData {
  kpis: DeskKpis
  recent: CrmDocument[]
  documentCount: number
  names: Map<string, string>
  /** нет ни оборотов, ни остатков, ни документов: показываем, с чего начать */
  isEmpty: boolean
}

async function loadDesk(orgId: string, month: string): Promise<DeskData> {
  const { from, to } = monthBounds(month)
  const [raw, documents] = await Promise.all([fetchOsvRaw(orgId, from, to), listDocuments(orgId, { month })])
  const osv = buildOsv(raw)
  const recent = documents.slice(0, RECENT)
  return {
    kpis: deskKpis(osv),
    recent,
    documentCount: documents.length,
    names: await fetchNames('crm_counterparties', orgId, recent.map((d) => d.counterpartyId)),
    isEmpty: osv.rows.length === 0 && documents.length === 0,
  }
}

export default function DeskPage() {
  const { lang } = useLanguage()
  const { org, roles } = useCrm()
  const access = crmAccess(roles)
  const [month] = useState(() => almatyMonth(new Date()))
  const { state, retry } = useLoad(access.readLedger ? `${org.id}|${month}` : null, () => loadDesk(org.id, month))
  const t = CRM_TEXT[lang].desk

  return (
    <CrmPage title={t.title} subtitle={monthLabel(month, lang)}>
      {!access.readLedger && <NoRights lang={lang} />}
      {access.readLedger && state.status === 'loading' && (
        <>
          <div className="crm-panel crm-panel-body" aria-busy="true"><Skeleton className="h-24" /></div>
          <TableSkeleton rows={4} />
        </>
      )}
      {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
      {state.status === 'ready' && (
        <>
          {state.data.isEmpty ? (
            <EmptyState
              title={t.emptyTitle}
              text={t.emptyText}
              actions={access.writeLedger && (
                <Link href="/crm/ledger/documents/new?type=opening_balance" className="crm-btn crm-btn--primary">
                  {t.emptyAction}
                </Link>
              )}
            />
          ) : (
            <>
              <Kpis kpis={state.data.kpis} month={month} lang={lang} />
              <RecentDocuments data={state.data} lang={lang} />
            </>
          )}
          <Books lang={lang} />
        </>
      )}
    </CrmPage>
  )
}

function Kpis({ kpis, month, lang }: { kpis: DeskKpis; month: string; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const loss = kpis.grossProfit.startsWith('-')
  const cells = [
    { label: t.cash, sub: t.cashSub, value: kpis.cash },
    { label: t.receivables, sub: t.receivablesSub, value: kpis.receivables },
    { label: t.payables, sub: t.payablesSub, value: kpis.payables },
    { label: t.inventory, sub: t.inventorySub, value: kpis.inventory },
    { label: t.revenue, sub: t.revenueSub, value: kpis.revenue, third: true },
    { label: t.cogs, sub: t.cogsSub, value: kpis.cogs, third: true },
    { label: t.profit, sub: t.profitSub, value: kpis.grossProfit, third: true, bad: loss },
  ]
  return (
    <div>
      <div className="crm-kpis">
        {cells.map((c) => (
          <div key={c.label} className={`crm-kpi ${c.third ? 'crm-kpi--third' : ''}`}>
            <div className="crm-muted">{c.label}</div>
            <div className={`crm-kpi-value ${c.bad ? 'crm-bad' : ''}`}>{formatMoney(c.value, lang)}</div>
            <div className="crm-muted">{c.sub}</div>
          </div>
        ))}
      </div>
      <p className="crm-hint">{fill(t.balancesAt, { date: formatDay(monthBounds(month).to) })}</p>
    </div>
  )
}

function RecentDocuments({ data, lang }: { data: DeskData; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  return (
    <div className="crm-stack">
      <div className="crm-toolbar">
        <div className="crm-grow crm-h2">
          {t.documents}{' '}
          <span className="crm-muted">{fill(CRM_TEXT[lang].common.count, { n: data.documentCount })}</span>
        </div>
        <Link href="/crm/ledger/documents" className="crm-link crm-text">{t.allDocuments}</Link>
        <Link href="/crm/accounting/osv" className="crm-link crm-text">{t.openOsv}</Link>
      </div>
      {data.recent.length === 0
        ? <p className="crm-muted">{t.noDocuments}</p>
        : <DocumentsTable documents={data.recent} names={data.names} lang={lang} caption={t.documents} />}
    </div>
  )
}

function Books({ lang }: { lang: Lang }) {
  const { org, accounts } = useCrm()
  const { state, refreshing, retry } = useLoad(`books|${org.id}`, () => fetchBooks(org.id, accounts))
  const [open, setOpen] = useState(false)
  const t = CRM_TEXT[lang].desk
  const checks = CRM_LEDGER_TEXT[lang].check

  // Во время повторной сверки прежний вывод не показываем: он может быть уже неверным
  if (state.status !== 'ready' || refreshing) {
    const failed = state.status === 'error'
    return (
      <Panel
        title={
          <span className="crm-books-state">
            <CheckMark state={failed ? 'bad' : 'wait'} />
            <span role="status">{failed ? t.booksFailed : t.booksRunning}</span>
          </span>
        }
        aside={failed && <QuietButton onClick={retry}>{t.booksRetry}</QuietButton>}
      >
        {null}
      </Panel>
    )
  }

  const verdict = booksVerdict(state.data)
  // Непройденные проверки видны сразу, не дожидаясь щелчка
  const shown = open ? state.data : state.data.filter((c) => !c.ok)
  return (
    <Panel
      title={
        <span className="crm-books-state">
          <CheckMark state={verdict.ok ? 'ok' : 'bad'} />
          <span role="status">
            <span className={verdict.ok ? 'crm-ok' : 'crm-bad'}>{verdict.ok ? t.booksOk : t.booksBad}</span>{' '}
            <span className="crm-muted">
              {fill(t.booksPassed, { ok: state.data.length - verdict.failed.length, total: state.data.length })}
            </span>
          </span>
        </span>
      }
      aside={
        <span className="crm-actions">
          <QuietButton onClick={retry}>{t.booksRetry}</QuietButton>
          <QuietButton onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? t.booksHide : t.booksShow}
          </QuietButton>
        </span>
      }
    >
      {shown.length > 0 && (
        <ul className="crm-checks">
          {shown.map((c) => (
            <li key={c.id}>
              <CheckMark state={c.ok ? 'ok' : 'bad'} />
              <span className="crm-text">{checks[c.id]}</span>
              {!c.ok && c.problemCount > 0 && (
                <span className="crm-muted">{fill(t.problems, { n: c.problemCount })}</span>
              )}
              {!c.ok && DOCUMENT_CHECKS.has(c.id) && c.sample.map((id, i) => (
                <Link key={id} href={`/crm/ledger/documents/${id}`} className="crm-link crm-text">
                  {t.openDocument} {i + 1}
                </Link>
              ))}
            </li>
          ))}
        </ul>
      )}
      {open && <p className="crm-panel-foot crm-muted">{t.booksNote}</p>}
    </Panel>
  )
}

/** Проверки, у которых sample состоит из id документов, а не проводок или счетов. */
const DOCUMENT_CHECKS: ReadonlySet<string> = new Set(['posted_have_entries', 'posted_have_hash', 'hash_matches'])
