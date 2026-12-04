'use client'
// Список документов: журнал и «Документы месяца» на рабочем столе показывают одно и то же.

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { CrmDocument } from '@/lib/crm/client/types'
import { formatMoney, sumAmounts } from '@/lib/crm/money'
import { formatDateTime } from '@/lib/crm/period'
import { shortHash } from '@/lib/crm/posting/hash'
import type { CrmDocType, Lang } from '@/lib/crm/types'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { Mono, RegistryTable, StatusBadge } from '../../ui'

/** Виды, у которых ещё нет экрана, показываются своим кодом. */
export function docTypeLabel(docType: string, lang: Lang): string {
  const labels = CRM_LEDGER_TEXT[lang].docType
  return Object.hasOwn(labels, docType) ? labels[docType as CrmDocType] : docType
}

export default function DocumentsTable({
  documents,
  names,
  lang,
  caption,
}: {
  documents: readonly CrmDocument[]
  /** id контрагента → название */
  names: ReadonlyMap<string, string>
  lang: Lang
  caption: string
}) {
  const router = useRouter()
  const t = CRM_LEDGER_TEXT[lang].journal
  const href = (d: CrmDocument) => `/crm/ledger/documents/${d.id}`
  return (
    <RegistryTable
      caption={caption}
      rows={documents}
      rowKey={(d) => d.id}
      onOpen={(d) => router.push(href(d))}
      columns={[
        {
          key: 'type',
          label: t.colType,
          primary: true,
          render: (d) => <Link href={href(d)} className="crm-link">{docTypeLabel(d.docType, lang)}</Link>,
        },
        { key: 'number', label: t.colNumber, render: (d) => (d.number ? <Mono>{d.number}</Mono> : t.noNumber) },
        { key: 'date', label: t.colDate, render: (d) => formatDateTime(d.docDate) },
        {
          key: 'counterparty',
          label: t.colCounterparty,
          render: (d) => (d.counterpartyId ? names.get(d.counterpartyId) ?? '' : ''),
        },
        {
          key: 'amount',
          label: t.colAmount,
          num: true,
          // У ввода остатков сложены и дебет, и кредит: такая сумма ничего не значит.
          render: (d) =>
            d.docType === 'opening_balance' ? '' : formatMoney(sumAmounts([d.amount, d.vatAmount]), lang),
        },
        { key: 'status', label: t.colStatus, render: (d) => <StatusBadge status={d.status} lang={lang} /> },
        {
          key: 'hash',
          label: t.colHash,
          render: (d) => (d.movementsHash ? <Mono>{shortHash(d.movementsHash)}</Mono> : ''),
        },
      ]}
    />
  )
}
