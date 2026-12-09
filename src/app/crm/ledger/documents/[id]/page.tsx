'use client'
// Документ по адресу: черновик открывается формой, всё остальное текстом.

import Link from 'next/link'
import { useParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { fetchDocumentMovements, fetchNames, fetchPeriodLock, getDocument, listUnits } from '@/lib/crm/client/data'
import type { CrmAccount, CrmDocument, CrmDocumentLine } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { almatyDate, formatDay } from '@/lib/crm/period'
import { movementsHash } from '@/lib/crm/posting/hash'
import type { CrmDocType } from '@/lib/crm/types'
import { fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { Badge, CrmPage, EmptyState, NoRights, Notice, QuietButton, StatusBadge, TableSkeleton } from '../../../ui'
import DocumentForm from '../DocumentForm'
import { docTypeLabel } from '../DocumentsTable'
import DocumentView, { type DocumentViewData } from '../DocumentView'
import { clearPendingFlash, loadDocRefs, peekPendingFlash, type DocRefs, type Flash } from '../shared'

const TYPES: readonly CrmDocType[] = ['opening_balance', 'receipt', 'sale']
const JOURNAL = '/crm/ledger/documents'

type Loaded =
  | { mode: 'missing' }
  | { mode: 'unsupported'; doc: CrmDocument }
  | { mode: 'edit'; docType: CrmDocType; doc: CrmDocument; lines: CrmDocumentLine[]; refs: DocRefs }
  | ({ mode: 'view' } & DocumentViewData)

async function load(orgId: string, id: string, canEdit: boolean, accounts: readonly CrmAccount[]): Promise<Loaded> {
  const found = await getDocument(orgId, id)
  if (!found) return { mode: 'missing' }
  const { doc, lines } = found
  const docType = TYPES.find((v) => v === doc.docType)
  if (!docType) return { mode: 'unsupported', doc }
  if (doc.status === 'draft' && canEdit) {
    return { mode: 'edit', docType, doc, lines, refs: await loadDocRefs(orgId) }
  }

  const posted = doc.status === 'posted'
  const movements = posted ? await fetchDocumentMovements(orgId, id, accounts) : []
  const [counterparties, items, warehouses, units, recomputedHash, lock] = await Promise.all([
    fetchNames('crm_counterparties', orgId, [
      doc.counterpartyId,
      ...lines.map((l) => l.counterpartyId),
      ...movements.flatMap((m) => [m.drCounterpartyId, m.crCounterpartyId]),
    ]),
    fetchNames('crm_items', orgId, [
      ...lines.map((l) => l.itemId),
      ...movements.flatMap((m) => [m.drItemId, m.crItemId]),
    ]),
    fetchNames('crm_warehouses', orgId, [
      doc.warehouseId,
      ...movements.flatMap((m) => [m.drWarehouseId, m.crWarehouseId]),
    ]),
    listUnits(orgId),
    posted ? movementsHash(movements) : null,
    // Блокировку видят не все роли; не видно = не мешаем просмотру
    fetchPeriodLock(orgId).catch(() => null),
  ])
  return {
    mode: 'view',
    doc,
    lines,
    units,
    names: new Map([...counterparties, ...items, ...warehouses]),
    movements,
    recomputedHash,
    lockDate: lock?.lockDate ?? null,
  }
}

export default function DocumentPage() {
  // key: переход между документами начинает с чистого состояния и без чужого сообщения
  const { id } = useParams<{ id: string }>()
  return <DocumentScreen key={id} id={id} />
}

function DocumentScreen({ id }: { id: string }) {
  const { lang } = useLanguage()
  const { org, roles, accounts } = useCrm()
  const access = crmAccess(roles)
  const { state, refreshing, retry } = useLoad(
    access.readLedger ? ['document', org.id, id, access.writeLedger].join('|') : null,
    () => load(org.id, id, access.writeLedger, accounts),
  )
  const [flash, setFlash] = useState<Flash | null>(() => peekPendingFlash(id))
  useEffect(() => clearPendingFlash, [])

  const t = CRM_LEDGER_TEXT[lang]
  const data = state.status === 'ready' ? state.data : null
  const doc = data && data.mode !== 'missing' ? data.doc : null
  const title = doc
    ? fill(t.doc.title, {
        type: docTypeLabel(doc.docType, lang),
        number: doc.number ?? t.journal.noNumber,
        date: formatDay(almatyDate(doc.docDate)),
      })
    : t.journal.title

  const done = (_docId: string, next: Flash) => {
    setFlash(next)
    retry()
  }
  const clearFlash = () => setFlash(null)
  const reload = () => {
    clearFlash()
    retry()
  }
  // Новая версия или другое состояние: форма открывается заново с данными сервера
  const version = doc ? `${doc.version}|${doc.status}` : ''

  return (
    <CrmPage
      title={title}
      backHref={JOURNAL}
      subtitle={doc && (
        <span className="crm-actions">
          <StatusBadge status={doc.status} lang={lang} />
          {data?.mode === 'view' && doc.status === 'posted' && (
            doc.movementsHash !== null && doc.movementsHash === data.recomputedHash
              ? <Badge tone="ok">{t.view.hashOk}</Badge>
              : <Badge tone="bad">{t.view.hashBad}</Badge>
          )}
        </span>
      )}
    >
      {!access.readLedger && <NoRights lang={lang} />}
      {access.readLedger && state.status === 'loading' && <TableSkeleton />}
      {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
      {flash && state.status === 'ready' && !refreshing && (
        <Notice
          tone={flash.tone}
          actions={flash.reload && <QuietButton onClick={reload}>{t.doc.reload}</QuietButton>}
        >
          {flash.text}
        </Notice>
      )}
      {data?.mode === 'missing' && (
        <EmptyState
          title={t.doc.notFoundTitle}
          text={t.doc.notFoundText}
          actions={<Link href={JOURNAL} className="crm-btn">{t.doc.back}</Link>}
        />
      )}
      {data?.mode === 'unsupported' && (
        <EmptyState
          title={t.doc.unsupportedTitle}
          text={t.doc.unsupportedText}
          actions={<Link href={JOURNAL} className="crm-btn">{t.doc.back}</Link>}
        />
      )}
      {data?.mode === 'edit' && (
        <DocumentForm
          key={version}
          docType={data.docType}
          source={{ doc: data.doc, lines: data.lines }}
          refs={data.refs}
          onAction={clearFlash}
          onDone={done}
          onReload={reload}
        />
      )}
      {data?.mode === 'view' && (
        <DocumentView key={version} data={data} onAction={clearFlash} onDone={done} onReload={reload} />
      )}
    </CrmPage>
  )
}
