'use client'
// Реестр контрагентов: название, БИН, НДС и полоса КГД на дату проверки.

import { useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { listCounterparties } from '@/lib/crm/client/data'
import type { CrmCounterparty } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import {
  CrmPage, EmptyState, KgdBadge, Mono, Notice, PrimaryButton, RegistryTable, SearchInput, TableSkeleton,
} from '../ui'
import CounterpartyForm from './CounterpartyForm'

function matches(c: CrmCounterparty, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (q === '') return true
  const digits = q.replace(/\D/g, '')
  return (
    c.name.toLowerCase().includes(q) ||
    (digits !== '' && (c.binIin ?? '').includes(digits)) ||
    (c.foreignTaxId ?? '').toLowerCase().includes(q)
  )
}

export default function CounterpartiesPage() {
  const { lang } = useLanguage()
  const { org, roles } = useCrm()
  const access = crmAccess(roles)
  const { state, retry } = useLoad(`counterparties|${org.id}`, () => listCounterparties(org.id))
  // Поиск из адреса (?q=): так открывает строку быстрый переход Ctrl K, в том числе с этой же страницы
  const qParam = useSearchParams().get('q') ?? ''
  const [seenParam, setSeenParam] = useState(qParam)
  const [query, setQuery] = useState(qParam)
  if (qParam !== seenParam) {
    setSeenParam(qParam)
    setQuery(qParam)
  }
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState<string | null>(null)
  const t = CRM_TEXT[lang].cp
  const common = CRM_TEXT[lang].common

  const all = state.status === 'ready' ? state.data : []
  const shown = all.filter((c) => matches(c, query))
  const addButton = access.writeCounterparties && (
    <PrimaryButton onClick={() => setAdding(true)}>{t.add}</PrimaryButton>
  )

  return (
    <CrmPage title={t.title} actions={addButton}>
      {added && <Notice tone="ok">{fill(t.added, { name: added })}</Notice>}
      {state.status === 'loading' && <TableSkeleton />}
      {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
      {state.status === 'ready' && all.length === 0 && (
        <EmptyState title={t.emptyTitle} text={t.emptyText} actions={addButton} />
      )}
      {all.length > 0 && (
        <>
          <div className="crm-toolbar">
            <div className="crm-grow"><SearchInput value={query} onChange={setQuery} placeholder={t.searchPh} /></div>
            <span className="crm-muted" role="status">{fill(common.count, { n: shown.length })}</span>
          </div>
          {shown.length === 0 ? (
            <p className="crm-muted">{common.nothingFound}</p>
          ) : (
            <RegistryTable
              caption={t.title}
              rows={shown}
              rowKey={(c) => c.id}
              columns={[
                { key: 'name', label: t.colName, primary: true, render: (c) => c.name },
                {
                  key: 'bin',
                  label: t.colBin,
                  render: (c) => {
                    const id = c.binIin ?? c.foreignTaxId
                    return id ? <Mono>{id}</Mono> : ''
                  },
                },
                {
                  key: 'vat',
                  label: t.colVat,
                  render: (c) => (c.vatPayer === null ? t.vatUnknown : c.vatPayer ? t.vatYes : t.vatNo),
                },
                { key: 'kgd', label: t.colKgd, wide: true, render: (c) => <KgdBadge risk={c.kgdRisk} lang={lang} /> },
              ]}
            />
          )}
        </>
      )}
      {adding && (
        <CounterpartyForm
          onClose={() => setAdding(false)}
          onCreated={(c) => {
            setAdding(false)
            setAdded(c.name)
            setQuery('')
            retry()
          }}
          onShowExisting={(bin) => {
            setAdding(false)
            setAdded(null)
            setQuery(bin)
            retry()
          }}
        />
      )}
    </CrmPage>
  )
}
