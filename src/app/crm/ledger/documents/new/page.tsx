'use client'
// Новый документ: вид берётся из адреса (?type=sale). После записи открывается по своему адресу.

import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { getDocument } from '@/lib/crm/client/data'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import type { CrmDocType } from '@/lib/crm/types'
import { fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { CrmPage, EmptyState, NoRights, Notice, TableSkeleton } from '../../../ui'
import DocumentForm from '../DocumentForm'
import { loadDocRefs, setPendingFlash } from '../shared'

const TYPES: readonly CrmDocType[] = ['opening_balance', 'receipt', 'sale']
const JOURNAL = '/crm/ledger/documents'

export default function NewDocumentPage() {
  const { lang } = useLanguage()
  const { org, roles } = useCrm()
  const access = crmAccess(roles)
  const router = useRouter()
  const params = useSearchParams()
  const docType = TYPES.find((v) => v === params.get('type'))
  const allowed = access.writeLedger && docType !== undefined
  // Копия (?copy=id из просмотра документа): образец того же вида из этой же организации
  const copyId = params.get('copy')
  const { state, retry } = useLoad(allowed ? `refs|${org.id}|${copyId ?? ''}` : null, async () => {
    const [refs, found] = await Promise.all([loadDocRefs(org.id), copyId ? getDocument(org.id, copyId) : null])
    const template = found && found.doc.docType === docType ? found : null
    return { refs, template, copyMissing: Boolean(copyId) && template === null }
  })
  const t = CRM_LEDGER_TEXT[lang]

  if (!docType) {
    return (
      <CrmPage title={t.journal.title} backHref={JOURNAL}>
        <EmptyState
          title={t.doc.unsupportedTitle}
          text={t.doc.unsupportedText}
          actions={<Link href={JOURNAL} className="crm-btn">{t.doc.back}</Link>}
        />
      </CrmPage>
    )
  }

  return (
    <CrmPage title={fill(t.doc.newTitle, { type: t.docType[docType] })} backHref={JOURNAL}>
      {!access.writeLedger && (access.readLedger ? <p className="crm-muted">{t.doc.readOnly}</p> : <NoRights lang={lang} />)}
      {allowed && state.status === 'loading' && <TableSkeleton />}
      {allowed && state.status === 'error' && <LoadErrorCard onRetry={retry} />}
      {allowed && state.status === 'ready' && state.data.template && (
        <Notice tone="neutral">
          {fill(t.view.copyNotice, { number: state.data.template.doc.number ?? t.journal.noNumber })}
        </Notice>
      )}
      {allowed && state.status === 'ready' && state.data.copyMissing && <Notice tone="warn">{t.view.copyMissing}</Notice>}
      {allowed && state.status === 'ready' && (
        <DocumentForm
          // key: другой вид документа или другой образец это другая форма, а не та же с чужими строками
          key={`${docType}|${copyId ?? ''}`}
          docType={docType}
          source={null}
          template={state.data.template}
          refs={state.data.refs}
          onDone={(id, flash) => {
            setPendingFlash(id, flash)
            router.replace(`${JOURNAL}/${id}`)
          }}
          onReload={retry}
        />
      )}
    </CrmPage>
  )
}
