'use client'
// Журнал документов. Фильтры живут в адресе: ссылку на нужный срез можно отправить коллеге.

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { fetchNames, listDocuments } from '@/lib/crm/client/data'
import type { DocStatus } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { almatyMonth } from '@/lib/crm/period'
import type { CrmDocType } from '@/lib/crm/types'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { Badge, CrmPage, EmptyState, Field, MONTH_RE, MonthPicker, NoRights, QuietButton, TableSkeleton } from '../../ui'
import DocumentsTable from './DocumentsTable'

const TYPES: readonly CrmDocType[] = ['opening_balance', 'receipt', 'sale']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const STATUSES: readonly DocStatus[] = ['draft', 'posted', 'marked_deleted']

export default function DocumentsPage() {
  const { lang } = useLanguage()
  const { org, roles } = useCrm()
  const access = crmAccess(roles)
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [currentMonth] = useState(() => almatyMonth(new Date()))

  // Незнакомое значение в адресе = фильтр не задан, а не пустой журнал.
  const type = TYPES.find((v) => v === params.get('type'))
  const status = STATUSES.find((v) => v === params.get('status'))
  const monthParam = params.get('month') ?? ''
  const month = MONTH_RE.test(monthParam) ? monthParam : ''
  const cpParam = params.get('cp') ?? ''
  const counterpartyId = UUID_RE.test(cpParam) ? cpParam : ''
  const filtered = Boolean(type || status || month || counterpartyId)

  const setFilter = (name: string, value: string) => {
    const next = new URLSearchParams(params.toString())
    if (value) next.set(name, value)
    else next.delete(name)
    const query = next.toString()
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false })
  }

  const key = access.readLedger ? ['documents', org.id, type, status, month, counterpartyId].join('|') : null
  const { state, retry } = useLoad(key, async () => {
    const documents = await listDocuments(org.id, {
      type,
      status,
      month: month || undefined,
      counterpartyId: counterpartyId || undefined,
    })
    // Название выбранного контрагента нужно и тогда, когда документов у него нет
    const names = await fetchNames('crm_counterparties', org.id, [counterpartyId || null, ...documents.map((d) => d.counterpartyId)])
    return { documents, names }
  })

  const t = CRM_LEDGER_TEXT[lang]
  const common = CRM_TEXT[lang].common
  const create = access.writeLedger && TYPES.map((docType) => (
    <Link
      key={docType}
      href={`/crm/ledger/documents/new?type=${docType}`}
      className={`crm-btn ${docType === 'sale' ? 'crm-btn--primary' : ''}`}
    >
      {t.docTypeShort[docType]}
    </Link>
  ))

  return (
    <CrmPage title={t.journal.title} actions={create}>
      {!access.readLedger ? (
        <NoRights lang={lang} />
      ) : (
        <>
          <div className="crm-toolbar">
            <Field label={t.journal.filterType}>
              {(control) => (
                <select {...control} value={type ?? ''} onChange={(e) => setFilter('type', e.target.value)} className="crm-input">
                  <option value="">{t.journal.allTypes}</option>
                  {TYPES.map((v) => <option key={v} value={v}>{t.docType[v]}</option>)}
                </select>
              )}
            </Field>
            <Field label={t.journal.filterStatus}>
              {(control) => (
                <select {...control} value={status ?? ''} onChange={(e) => setFilter('status', e.target.value)} className="crm-input">
                  <option value="">{t.journal.allStatuses}</option>
                  {STATUSES.map((v) => <option key={v} value={v}>{t.status[v]}</option>)}
                </select>
              )}
            </Field>
            <MonthPicker value={month} current={currentMonth} lang={lang} onChange={(m) => setFilter('month', m)} allowAll />
            {state.status === 'ready' && (
              <span className="crm-muted" role="status">{fill(common.count, { n: state.data.documents.length })}</span>
            )}
          </div>
          {counterpartyId && state.status === 'ready' && (
            <div className="crm-actions">
              <Badge tone="accent">
                {fill(t.journal.counterpartyFilter, { name: state.data.names.get(counterpartyId) ?? '?' })}
              </Badge>
              <QuietButton onClick={() => setFilter('cp', '')}>{t.journal.clearCounterparty}</QuietButton>
            </div>
          )}

          {state.status === 'loading' && <TableSkeleton />}
          {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
          {state.status === 'ready' && state.data.documents.length > 0 && (
            <DocumentsTable
              documents={state.data.documents}
              names={state.data.names}
              lang={lang}
              caption={t.journal.title}
            />
          )}
          {state.status === 'ready' && state.data.documents.length === 0 && (
            filtered
              ? <p className="crm-muted">{common.nothingFound}</p>
              : <EmptyState title={t.journal.emptyTitle} text={t.journal.emptyText} />
          )}
        </>
      )}
    </CrmPage>
  )
}
