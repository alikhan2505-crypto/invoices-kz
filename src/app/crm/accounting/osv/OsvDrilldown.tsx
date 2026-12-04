'use client'
// Расшифровка оборота: каждая проводка счёта за месяц с документом, строкой и правилом, по
// которому она появилась. Внизу сверка: движения обязаны сложиться в обороты ведомости.

import Link from 'next/link'
import { useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import Skeleton from '@/components/Skeleton'
import { fetchAccountEntries, fetchNames } from '@/lib/crm/client/data'
import type { CrmGlEntryRow } from '@/lib/crm/client/types'
import { useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { cmp, formatMoney, formatQty, sumAmounts } from '@/lib/crm/money'
import type { OsvRow } from '@/lib/crm/osv'
import { formatDay, monthBounds } from '@/lib/crm/period'
import { describeRule } from '@/lib/crm/posting/templates'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { docTypeLabel } from '../../ledger/documents/DocumentsTable'
import { CheckMark, CrmDialog, GhostButton, Mono, RegistryTable, monthLabel } from '../../ui'

export type Side = 'all' | 'dr' | 'cr'

export default function OsvDrilldown({
  row,
  month,
  initialSide,
  onClose,
}: {
  row: OsvRow
  month: string
  initialSide: Side
  onClose: () => void
}) {
  const { lang } = useLanguage()
  const { org, accounts } = useCrm()
  const [side, setSide] = useState<Side>(initialSide)
  const { from, to } = monthBounds(month)
  const { state, retry } = useLoad(['entries', org.id, row.accountId, month].join('|'), async () => {
    const { entries, docs } = await fetchAccountEntries(org.id, row.accountId, from, to)
    const [counterparties, items, warehouses] = await Promise.all([
      fetchNames('crm_counterparties', org.id, entries.flatMap((e) => [e.drCounterpartyId, e.crCounterpartyId])),
      fetchNames('crm_items', org.id, entries.flatMap((e) => [e.drItemId, e.crItemId])),
      fetchNames('crm_warehouses', org.id, entries.flatMap((e) => [e.drWarehouseId, e.crWarehouseId])),
    ])
    return { entries, docs, names: new Map([...counterparties, ...items, ...warehouses]) }
  })
  const { drill: t, osv, panel, journal } = CRM_LEDGER_TEXT[lang]
  const codeById = new Map(accounts.map((a) => [a.id, a.code]))
  const money = (x: string) => formatMoney(x, lang, { currency: false })

  const onDr = (e: CrmGlEntryRow) => e.accountDrId === row.accountId
  const onCr = (e: CrmGlEntryRow) => e.accountCrId === row.accountId
  // Внутри фразы месяц пишется с маленькой буквы, по-английски с большой
  const monthText = lang === 'en' ? monthLabel(month, lang) : monthLabel(month, lang).toLowerCase()
  const title = fill(t.title, { code: row.code, month: monthText })

  return (
    <CrmDialog title={title} closeLabel={CRM_TEXT[lang].common.close} onClose={onClose} size="wide">
      {state.status === 'loading' && (
        <div className="crm-stack" aria-busy="true">
          {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-5" />)}
        </div>
      )}
      {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
      {state.status === 'ready' && (() => {
        const { entries, docs, names } = state.data
        const shown = entries.filter((e) => side === 'all' || (side === 'dr' ? onDr(e) : onCr(e)))
        const sumDr = sumAmounts(entries.filter(onDr).map((e) => e.amount))
        const sumCr = sumAmounts(entries.filter(onCr).map((e) => e.amount))
        const ok = cmp(sumDr, row.turnoverDr) === 0 && cmp(sumCr, row.turnoverCr) === 0
        return (
          <div className="crm-stack">
            <div className="crm-actions" role="group" aria-label={t.side}>
              {([['all', t.all], ['dr', t.onlyDr], ['cr', t.onlyCr]] as const).map(([value, label]) => (
                <GhostButton key={value} aria-pressed={side === value} onClick={() => setSide(value)}>{label}</GhostButton>
              ))}
            </div>

            {shown.length === 0 ? (
              <p className="crm-muted">{t.empty}</p>
            ) : (
              <RegistryTable
                caption={title}
                rows={shown}
                rowKey={(e) => e.id}
                columns={[
                  {
                    key: 'document',
                    label: t.colDocument,
                    primary: true,
                    render: (e) => {
                      const doc = docs.get(e.recorderId)
                      const anchor = e.sourceLineNo === null ? '' : `#line-${e.sourceLineNo}`
                      return (
                        <>
                          <Link href={`/crm/ledger/documents/${e.recorderId}${anchor}`} className="crm-link">
                            {doc ? docTypeLabel(doc.docType, lang) : panel.missingRef}{' '}
                            {doc && <Mono>{doc.number ?? journal.noNumber}</Mono>}
                          </Link>
                          {e.sourceLineNo !== null && (
                            <span className="crm-muted">, {fill(t.line, { n: e.sourceLineNo })}</span>
                          )}
                        </>
                      )
                    },
                  },
                  { key: 'date', label: t.colDate, render: (e) => formatDay(e.period) },
                  {
                    key: 'corr',
                    label: t.colCorr,
                    render: (e) => <Mono>{codeById.get(onDr(e) ? e.accountCrId : e.accountDrId) ?? ''}</Mono>,
                  },
                  { key: 'dr', label: osv.dr, num: true, render: (e) => (onDr(e) ? money(e.amount) : '') },
                  { key: 'cr', label: osv.cr, num: true, render: (e) => (onCr(e) ? money(e.amount) : '') },
                  {
                    key: 'qty',
                    label: t.colQty,
                    num: true,
                    render: (e) => (e.qty === null ? '' : formatQty(e.qty, lang)),
                  },
                  {
                    key: 'analytics',
                    label: t.colAnalytics,
                    wide: true,
                    render: (e) =>
                      [e.drCounterpartyId, e.crCounterpartyId, e.drItemId, e.crItemId, e.drWarehouseId, e.crWarehouseId]
                        .filter((id): id is string => id !== null)
                        .map((id) => names.get(id) ?? panel.missingRef)
                        .join(', '),
                  },
                  {
                    key: 'rule',
                    label: t.colRule,
                    wide: true,
                    render: (e) => (
                      <span>
                        {describeRule(e.ruleId, lang)}{' '}
                        <span className="crm-muted"><Mono>{e.ruleId}</Mono></span>
                      </span>
                    ),
                  },
                ]}
              />
            )}

            <div className="crm-panel">
              <div className="crm-totals" style={{ border: 0 }}>
                <div><span className="crm-muted">{t.sum}</span></div>
                <div><span className="crm-muted">{osv.dr}</span> <span className="crm-text crm-strong crm-num">{money(sumDr)}</span></div>
                <div><span className="crm-muted">{osv.cr}</span> <span className="crm-text crm-strong crm-num">{money(sumCr)}</span></div>
              </div>
            </div>
            <p className="crm-books-state" role="status">
              <CheckMark state={ok ? 'ok' : 'bad'} />
              <span className={`crm-text ${ok ? '' : 'crm-bad'}`}>{ok ? t.matches : t.differs}</span>
            </p>
          </div>
        )
      })()}
    </CrmDialog>
  )
}
