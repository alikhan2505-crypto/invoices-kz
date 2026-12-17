'use client'
// «Из салона»: подтверждённые визиты салонов организации → черновики реализации. Документ создаёт
// сервер от имени вошедшего (RLS и роли как в кабинете), проводит и проверяет человек.

import Link from 'next/link'
import { useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { createSaleDrafts, loadSalonVisits, type SalonVisit, type SyncResult } from '@/lib/crm/client/salon'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { formatDateTime } from '@/lib/crm/period'
import { fill } from '@/lib/i18n/crm'
import { CRM_SALON_TEXT } from '@/lib/i18n/crmSalon'
import {
  Badge, CrmPage, EmptyState, MoneyCell, NoRights, Notice, PrimaryButton, RegistryTable, TableSkeleton, type Column,
} from '../ui'

export default function CrmSalonPage() {
  const { lang } = useLanguage()
  const { org, roles } = useCrm()
  const access = crmAccess(roles)
  const t = CRM_SALON_TEXT[lang]
  const { state, retry } = useLoad(`salon-visits|${org.id}`, () => loadSalonVisits(org.id))
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<{ created: number; failed: { visit: SalonVisit | null; error: string }[] } | null>(null)

  if (!access.writeLedger) {
    return <CrmPage title={t.title}><NoRights lang={lang} /></CrmPage>
  }

  const view = state.status === 'ready' ? state.data : null
  const pending = view?.pending ?? []
  const pickedIds = pending.filter((v) => picked.has(v.id)).map((v) => v.id)

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  async function create() {
    if (pickedIds.length === 0 || busy) return
    setBusy(true)
    setReport(null)
    const out = await createSaleDrafts(org.id, pickedIds)
    const byId = new Map(pending.map((v) => [v.id, v]))
    if (out.ok) {
      const failed = out.results.filter((r): r is Extract<SyncResult, { ok: false }> => !r.ok)
      setReport({
        created: out.results.length - failed.length,
        failed: failed.map((r) => ({ visit: byId.get(r.visitId) ?? null, error: r.error })),
      })
    } else {
      setReport({ created: 0, failed: [{ visit: null, error: out.error }] })
    }
    setPicked(new Set())
    setBusy(false)
    retry()
  }

  const errorText = (code: string) => (t.errors as Record<string, string>)[code] ?? t.errors.internal
  const docStatusText = (status: string) =>
    status === 'posted' ? t.postedStatus : status === 'marked_deleted' ? t.deletedStatus : t.draftStatus

  const sourceCell = (v: SalonVisit) =>
    v.source === 'ai_draft' ? <Badge tone="accent">{t.sourceAgent}</Badge> : <Badge>{t.sourceManual}</Badge>

  const clientCell = (v: SalonVisit) => (
    <span>
      {v.clientName || t.noName}
      {v.clientPhone ? <span className="crm-muted">, {v.clientPhone}</span> : null}
    </span>
  )

  const pendingColumns: Column<SalonVisit>[] = [
    {
      key: 'pick',
      label: '',
      render: (v) => (
        <input
          type="checkbox"
          aria-label={t.select}
          checked={picked.has(v.id)}
          onChange={() => toggle(v.id)}
          disabled={view?.vatPayer === true}
        />
      ),
    },
    { key: 'date', label: t.colDate, primary: true, render: (v) => formatDateTime(v.startsAt) },
    { key: 'client', label: t.colClient, render: clientCell },
    { key: 'service', label: t.colService, wide: true, render: (v) => v.serviceName },
    { key: 'amount', label: t.colAmount, num: true, render: (v) => <MoneyCell value={v.amount} lang={lang} currency /> },
    { key: 'source', label: t.colSource, render: sourceCell },
  ]

  const doneColumns: Column<SalonVisit>[] = [
    { key: 'date', label: t.colDate, primary: true, render: (v) => formatDateTime(v.startsAt) },
    { key: 'client', label: t.colClient, render: clientCell },
    { key: 'service', label: t.colService, wide: true, render: (v) => v.serviceName },
    { key: 'amount', label: t.colAmount, num: true, render: (v) => <MoneyCell value={v.amount} lang={lang} currency /> },
    { key: 'source', label: t.colSource, render: sourceCell },
    {
      key: 'doc',
      label: t.colDocument,
      // Помеченный на удаление документ остаётся здесь со своим статусом: второй на тот же визит
      // не создаётся, бухгалтер снимает пометку с прежнего.
      render: (v) =>
        v.document ? (
          <Link href={`/crm/ledger/documents/${v.document.id}`}>
            {v.document.number ? `№ ${v.document.number}` : '№'} · {docStatusText(v.document.status)}
          </Link>
        ) : v.documentId ? (
          <span className="crm-muted">{t.docElsewhere}</span>
        ) : null,
    },
  ]

  const createButton = (
    <PrimaryButton onClick={create} disabled={busy || pickedIds.length === 0 || view?.vatPayer === true}>
      {busy ? t.creating : fill(t.create, { n: pickedIds.length })}
    </PrimaryButton>
  )

  return (
    <CrmPage title={t.title} subtitle={t.subtitle} actions={view && view.salons.length > 0 ? createButton : undefined}>
      {state.status === 'loading' && <TableSkeleton />}
      {state.status === 'error' && <LoadErrorCard onRetry={retry} />}

      {view && view.salons.length === 0 && <EmptyState title={t.noSalonTitle} text={t.noSalonText} />}

      {view && view.salons.length > 0 && (
        <>
          {view.vatPayer && <Notice tone="warn">{t.vatPayer}</Notice>}
          {report && report.created > 0 && <Notice tone="ok">{fill(t.created, { n: report.created })}</Notice>}
          {report && report.failed.length > 0 && (
            <Notice tone="bad">
              {fill(t.skipped, { n: report.failed.length })}{' '}
              {report.failed
                .map((f) => `${f.visit ? `${formatDateTime(f.visit.startsAt)} ${f.visit.serviceName}` : ''}${f.visit ? ': ' : ''}${errorText(f.error)}`)
                .join('; ')}
            </Notice>
          )}

          {view.truncated && <Notice tone="warn">{fill(t.truncated, { n: pending.length })}</Notice>}
          <div className="crm-h2">{t.pendingTitle} ({pending.length}{view.truncated ? '+' : ''})</div>
          {pending.length === 0 ? (
            <p className="crm-muted">{t.pendingEmpty}</p>
          ) : (
            <>
              <label className="crm-actions">
                <input
                  type="checkbox"
                  checked={pickedIds.length === pending.length}
                  onChange={(e) => setPicked(e.target.checked ? new Set(pending.map((v) => v.id)) : new Set())}
                  disabled={view.vatPayer}
                />
                <span>{t.selectAll}</span>
              </label>
              <RegistryTable caption={t.pendingTitle} columns={pendingColumns} rows={pending} rowKey={(v) => v.id} />
            </>
          )}
          <p className="crm-muted">{t.hint}</p>

          {view.done.length > 0 && (
            <>
              <div className="crm-h2">{t.doneTitle} ({view.done.length})</div>
              <RegistryTable caption={t.doneTitle} columns={doneColumns} rows={view.done} rowKey={(v) => v.id} />
            </>
          )}
        </>
      )}
    </CrmPage>
  )
}
