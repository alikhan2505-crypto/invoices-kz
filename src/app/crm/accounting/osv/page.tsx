'use client'
// Оборотно-сальдовая ведомость за месяц. Щелчок по обороту объясняет цифру до строки документа.

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { fetchOsvRaw } from '@/lib/crm/client/data'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { formatMoney, isZero } from '@/lib/crm/money'
import { buildOsv, type Osv, type OsvRow } from '@/lib/crm/osv'
import { almatyMonth, monthBounds } from '@/lib/crm/period'
import type { Lang } from '@/lib/crm/types'
import { fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { accountName } from '../../names'
import {
  Badge, CrmPage, EmptyState, MONTH_RE, Mono, MonthPicker, NoRights, TableSkeleton, monthLabel,
} from '../../ui'
import OsvDrilldown, { type Side } from './OsvDrilldown'

export default function OsvPage() {
  const { lang } = useLanguage()
  const { org, roles, period, setPeriod } = useCrm()
  const access = crmAccess(roles)
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
  const [currentMonth] = useState(() => almatyMonth(new Date()))
  const monthParam = params.get('month') ?? ''
  // Месяц ведомости = рабочий период из верхней строки. Ссылка с ?month= выставляет его и больше не
  // нужна в адресе, иначе адрес и верхняя строка показывали бы разное
  useEffect(() => {
    if (!MONTH_RE.test(monthParam)) return
    setPeriod(monthParam)
    router.replace(pathname, { scroll: false })
  }, [monthParam, setPeriod, router, pathname])
  const month = MONTH_RE.test(monthParam) ? monthParam : period
  const [selected, setSelected] = useState<{ row: OsvRow; side: Side } | null>(null)

  const { state, retry } = useLoad(access.readLedger ? ['osv', org.id, month].join('|') : null, async () => {
    const { from, to } = monthBounds(month)
    return buildOsv(await fetchOsvRaw(org.id, from, to))
  })
  const t = CRM_LEDGER_TEXT[lang].osv

  return (
    <CrmPage title={t.title} subtitle={monthLabel(month, lang)}>
      {!access.readLedger ? (
        <NoRights lang={lang} />
      ) : (
        <>
          <div className="crm-toolbar">
            <MonthPicker
              value={month}
              current={currentMonth}
              lang={lang}
              onChange={setPeriod}
            />
            {state.status === 'ready' && state.data.rows.length > 0 && (
              <span role="status">
                <Badge tone={state.data.balanced ? 'ok' : 'bad'}>
                  {state.data.balanced ? t.balanced : t.unbalanced}
                </Badge>
              </span>
            )}
          </div>
          {state.status === 'loading' && <TableSkeleton rows={10} />}
          {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
          {state.status === 'ready' && (
            state.data.rows.length === 0
              ? <EmptyState title={t.emptyTitle} text={t.emptyText} />
              : <OsvTable osv={state.data} lang={lang} onOpen={(row, side) => setSelected({ row, side })} />
          )}
          {selected && (
            <OsvDrilldown
              key={`${selected.row.accountId}|${selected.side}`}
              row={selected.row}
              month={month}
              initialSide={selected.side}
              onClose={() => setSelected(null)}
            />
          )}
        </>
      )}
    </CrmPage>
  )
}

function OsvTable({ osv, lang, onOpen }: { osv: Osv; lang: Lang; onOpen: (row: OsvRow, side: Side) => void }) {
  const { accounts } = useCrm()
  const t = CRM_LEDGER_TEXT[lang].osv
  const byId = new Map(accounts.map((a) => [a.id, a]))
  // Нули не печатаем: так в ведомости сразу видно, где есть движение
  const money = (x: string) => (isZero(x) ? '' : formatMoney(x, lang, { currency: false }))
  const turnover = (row: OsvRow, side: 'dr' | 'cr') => {
    const value = side === 'dr' ? row.turnoverDr : row.turnoverCr
    if (isZero(value)) return ''
    return (
      <button
        type="button"
        className="crm-cell-button"
        aria-label={`${formatMoney(value, lang)}. ${fill(t.openEntries, { code: row.code, side: t[side] })}`}
        onClick={() => onOpen(row, side)}
      >
        {money(value)}
      </button>
    )
  }
  const groups = [t.opening, t.turnover, t.closing]

  return (
    <div className="crm-panel">
      {/* tabIndex: область с горизонтальной прокруткой должна прокручиваться и с клавиатуры */}
      <div className="crm-table-wrap" tabIndex={0} role="region" aria-label={t.title}>
        <table className="crm-table crm-osv">
          <thead>
            <tr>
              <th scope="col" rowSpan={2} className="crm-sticky">{t.colAccount}</th>
              {groups.map((g) => <th key={g} scope="colgroup" colSpan={2} className="crm-center">{g}</th>)}
            </tr>
            <tr>
              {groups.flatMap((g) => [
                <th key={`${g}-dr`} scope="col" className="crm-num crm-cell-group">{t.dr}</th>,
                <th key={`${g}-cr`} scope="col" className="crm-num">{t.cr}</th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {osv.rows.map((r) => {
              const account = byId.get(r.accountId)
              return (
                <tr key={r.accountId}>
                  <td className="crm-sticky crm-osv-account">
                    <Mono>{r.code}</Mono>{' '}
                    {account && <span className="crm-osv-name">{accountName(account, lang)}</span>}
                  </td>
                  <td className="crm-num crm-cell-group">{money(r.openingDr)}</td>
                  <td className="crm-num">{money(r.openingCr)}</td>
                  <td className="crm-num crm-cell-group">{turnover(r, 'dr')}</td>
                  <td className="crm-num">{turnover(r, 'cr')}</td>
                  <td className="crm-num crm-cell-group">{money(r.closingDr)}</td>
                  <td className="crm-num">{money(r.closingCr)}</td>
                </tr>
              )
            })}
          </tbody>
          <tfoot>
            <tr>
              <td className="crm-sticky">{t.total}</td>
              <td className="crm-num crm-cell-group">{money(osv.totals.openingDr)}</td>
              <td className="crm-num">{money(osv.totals.openingCr)}</td>
              <td className="crm-num crm-cell-group">{money(osv.totals.turnoverDr)}</td>
              <td className="crm-num">{money(osv.totals.turnoverCr)}</td>
              <td className="crm-num crm-cell-group">{money(osv.totals.closingDr)}</td>
              <td className="crm-num">{money(osv.totals.closingCr)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  )
}
