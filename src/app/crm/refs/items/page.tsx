'use client'
// Номенклатура: товары, материалы, продукция и услуги.

import { useSearchParams } from 'next/navigation'
import { useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { listItems, listUnits } from '@/lib/crm/client/data'
import type { CrmItem } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import {
  CrmPage, EmptyState, Mono, Notice, PrimaryButton, RegistryTable, SearchInput, TableSkeleton,
} from '../../ui'
import { unitName } from '../../names'
import ItemForm from './ItemForm'

function matches(item: CrmItem, query: string): boolean {
  const q = query.trim().toLowerCase()
  return q === '' || item.name.toLowerCase().includes(q) || (item.sku ?? '').toLowerCase().includes(q)
}

export default function ItemsPage() {
  const { lang } = useLanguage()
  const { org, roles } = useCrm()
  const access = crmAccess(roles)
  const { state, retry } = useLoad(`items|${org.id}`, async () => {
    const [items, units] = await Promise.all([listItems(org.id), listUnits(org.id)])
    return { items, units }
  })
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
  const t = CRM_TEXT[lang].items
  const common = CRM_TEXT[lang].common

  const all = state.status === 'ready' ? state.data.items : []
  const units = state.status === 'ready' ? state.data.units : []
  const unitById = new Map(units.map((u) => [u.id, u]))
  const shown = all.filter((i) => matches(i, query))
  // Форме нужны единицы измерения, поэтому до загрузки кнопка не нажимается.
  const addButton = access.writeRefs && (
    <PrimaryButton onClick={() => setAdding(true)} disabled={state.status !== 'ready'}>{t.add}</PrimaryButton>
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
              rowKey={(i) => i.id}
              columns={[
                { key: 'name', label: t.colName, primary: true, render: (i) => i.name },
                { key: 'sku', label: t.colSku, render: (i) => (i.sku ? <Mono>{i.sku}</Mono> : '') },
                { key: 'kind', label: t.colKind, render: (i) => t.kinds[i.kind] },
                {
                  key: 'unit',
                  label: t.colUnit,
                  render: (i) => {
                    const unit = i.unitId ? unitById.get(i.unitId) : undefined
                    return unit ? unitName(unit, lang) : ''
                  },
                },
                {
                  key: 'account',
                  label: t.colAccount,
                  render: (i) => (i.kind === 'service' ? '' : <Mono>{i.stockAccountCode}</Mono>),
                },
                { key: 'vat', label: t.colVat, render: (i) => t.rates[i.vatRateCode] },
              ]}
            />
          )}
        </>
      )}
      {adding && state.status === 'ready' && (
        <ItemForm
          units={units}
          onClose={() => setAdding(false)}
          onCreated={(item) => {
            setAdding(false)
            setAdded(item.name)
            setQuery('')
            retry()
          }}
        />
      )}
    </CrmPage>
  )
}
