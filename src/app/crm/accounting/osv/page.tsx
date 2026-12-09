'use client'
// Оборотно-сальдовая ведомость за рабочий период. Щелчок по обороту объясняет цифру до строки
// документа. Справа (на широком экране) закрытие месяца и финансовый результат; выгрузка в Excel.

import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { booksVerdict } from '@/lib/crm/booksCheck'
import {
  CrmRpcError, fetchBooks, fetchOsvRaw, fetchPeriodLock, fetchPreviousLock, listDocuments, setPeriodLock, type PeriodLock,
} from '@/lib/crm/client/data'
import type { CrmAccount } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { formatMoney, isZero } from '@/lib/crm/money'
import { buildOsv, type Osv, type OsvRow } from '@/lib/crm/osv'
import { endOfPreviousMonth, financialResult, isMonthClosed, osvSheet } from '@/lib/crm/osvReport'
import { formatDay, monthBounds } from '@/lib/crm/period'
import type { Lang } from '@/lib/crm/types'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { accountName } from '../../names'
import {
  Badge, CheckMark, CrmDialog, CrmPage, EmptyState, Field, GhostButton, MONTH_RE, Mono, NoRights, Notice, Panel, PrimaryButton,
  TableSkeleton, monthLabel, type Tone,
} from '../../ui'
import OsvDrilldown, { type Side } from './OsvDrilldown'

interface OsvData {
  osv: Osv
  lock: PeriodLock | null
  drafts: number
}

/** Месяц в кнопке: «Закрыть ноябрь», в английском с заглавной. */
function monthWord(month: string, lang: Lang): string {
  const name = CRM_TEXT[lang].months[Number(month.slice(5)) - 1]
  return lang === 'en' ? name : name.toLocaleLowerCase(lang === 'kk' ? 'kk' : 'ru')
}

export default function OsvPage() {
  const { lang } = useLanguage()
  const { org, roles, accounts, period, setPeriod } = useCrm()
  const access = crmAccess(roles)
  const isOwner = roles.includes('owner')
  const router = useRouter()
  const pathname = usePathname()
  const params = useSearchParams()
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
  const [dialog, setDialog] = useState<'close' | 'reopen' | null>(null)
  const [flash, setFlash] = useState<{ tone: Tone; text: string } | null>(null)
  const [exporting, setExporting] = useState(false)

  const { state, retry } = useLoad(access.readLedger ? ['osv', org.id, month].join('|') : null, async (): Promise<OsvData> => {
    const { from, to } = monthBounds(month)
    const [raw, lock, drafts] = await Promise.all([
      fetchOsvRaw(org.id, from, to),
      fetchPeriodLock(org.id),
      listDocuments(org.id, { month, status: 'draft' }),
    ])
    return { osv: buildOsv(raw), lock, drafts: drafts.length }
  })
  const books = useLoad(access.readLedger ? `books|${org.id}` : null, () => fetchBooks(org.id, accounts))
  const t = CRM_LEDGER_TEXT[lang].osv
  const c = CRM_LEDGER_TEXT[lang].close
  const data = state.status === 'ready' ? state.data : null
  const lockDate = data?.lock?.lockDate ?? null
  const closed = isMonthClosed(lockDate, month)
  const monthEnd = monthBounds(month).to
  // Открыть можно только последний закрытый месяц: более поздние сначала открывают сами
  const canReopen = closed && lockDate === monthEnd

  const exportExcel = async () => {
    if (!data) return
    setExporting(true)
    setFlash(null)
    try {
      const XLSX = await import('xlsx')
      const byId = new Map(accounts.map((a) => [a.id, a]))
      const sheet = osvSheet(data.osv, (id) => {
        const a = byId.get(id)
        return a ? accountName(a, lang) : ''
      }, {
        title: fill(c.excelTitle, { month: monthLabel(month, lang), org: org.name }),
        account: t.colAccount, name: c.colName, opening: t.opening, turnover: t.turnover, closing: t.closing,
        dr: t.dr, cr: t.cr, total: t.total,
      })
      const ws = XLSX.utils.aoa_to_sheet(sheet)
      ws['!cols'] = [{ wch: 8 }, { wch: 52 }, ...Array.from({ length: 6 }, () => ({ wch: 16 }))]
      ws['!merges'] = [2, 4, 6].map((col) => ({ s: { r: 2, c: col }, e: { r: 2, c: col + 1 } }))
      for (let r = 4; r < sheet.length; r++) {
        for (let col = 2; col < 8; col++) {
          const cell = ws[XLSX.utils.encode_cell({ r, c: col })]
          if (cell && typeof cell.v === 'number') cell.z = '#,##0.00'
        }
      }
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, month)
      const safeOrg = org.name.replace(/[\\/:*?"<>|«»]/g, '').trim()
      XLSX.writeFile(wb, `${t.title} ${safeOrg} ${month}.xlsx`)
    } catch (e) {
      console.error('crm osv export:', e instanceof Error ? e.message : e)
      setFlash({ tone: 'bad', text: c.exportFailed })
    }
    setExporting(false)
  }

  const actions = access.readLedger && data && (
    <>
      <GhostButton onClick={exportExcel} disabled={exporting || data.osv.rows.length === 0}>
        {exporting ? c.exporting : c.exportExcel}
      </GhostButton>
      {isOwner && !closed && (
        <PrimaryButton onClick={() => setDialog('close')}>{fill(c.closeMonth, { month: monthWord(month, lang) })}</PrimaryButton>
      )}
      {isOwner && canReopen && (
        <GhostButton onClick={() => setDialog('reopen')}>{fill(c.reopenMonth, { month: monthWord(month, lang) })}</GhostButton>
      )}
    </>
  )

  return (
    <CrmPage title={t.title} subtitle={fill(c.subtitle, { month: monthLabel(month, lang) })} actions={actions}>
      {!access.readLedger ? (
        <NoRights lang={lang} />
      ) : (
        <>
          {data && (data.osv.rows.length > 0 || closed) && (
            <div className="crm-actions" role="status">
              {data.osv.rows.length > 0 && (
                <Badge tone={data.osv.balanced ? 'ok' : 'bad'}>{data.osv.balanced ? t.balanced : t.unbalanced}</Badge>
              )}
              {lockDate && <Badge tone={closed ? 'accent' : 'neutral'}>{fill(c.closedBadge, { date: formatDay(lockDate) })}</Badge>}
            </div>
          )}
          {flash && <Notice tone={flash.tone}>{flash.text}</Notice>}
          {state.status === 'loading' && <TableSkeleton rows={10} />}
          {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
          {data && (
            <div className="crm-osv-layout">
              <div className="crm-osv-main">
                {data.osv.rows.length === 0
                  ? <EmptyState title={t.emptyTitle} text={t.emptyText} />
                  : <OsvTable osv={data.osv} lang={lang} onOpen={(row, side) => setSelected({ row, side })} />}
              </div>
              <aside className="crm-osv-side">
                <CloseChecklist data={data} closed={closed} month={month} books={books.state.status === 'ready' && !books.refreshing ? books.state.data : books.state.status === 'error' ? 'error' : null} lang={lang} />
                <FinancialResult osv={data.osv} accounts={accounts} month={month} lang={lang} />
              </aside>
            </div>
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
          {dialog && (
            <LockDialog
              mode={dialog}
              month={month}
              lockDate={lockDate}
              orgId={org.id}
              lang={lang}
              onClose={() => setDialog(null)}
              onDone={(text) => {
                setDialog(null)
                setFlash({ tone: 'ok', text })
                retry()
              }}
            />
          )}
        </>
      )}
    </CrmPage>
  )
}

// ---------------------------------------------------------------------------
// Закрытие месяца

function CloseChecklist({
  data, closed, month, books, lang,
}: {
  data: OsvData
  closed: boolean
  month: string
  books: readonly { id: string; ok: boolean }[] | 'error' | null
  lang: Lang
}) {
  const c = CRM_LEDGER_TEXT[lang].close
  const t = CRM_LEDGER_TEXT[lang].osv
  const ready = Array.isArray(books) ? books : null
  const verdict = ready ? booksVerdict(ready as Parameters<typeof booksVerdict>[0]) : null
  const stockOk = ready ? ready.find((x) => x.id === 'no_negative_stock')?.ok ?? true : null
  const items: { state: 'ok' | 'bad' | 'wait'; label: string }[] = [
    { state: data.osv.balanced ? 'ok' : 'bad', label: data.osv.balanced ? c.chkBalanced : t.unbalanced },
    {
      state: verdict ? (verdict.ok ? 'ok' : 'bad') : books === 'error' ? 'bad' : 'wait',
      label: verdict ? (verdict.ok ? c.chkBooks : c.chkBooksBad) : c.chkBooksRunning,
    },
    { state: data.drafts === 0 ? 'ok' : 'bad', label: data.drafts === 0 ? c.chkDrafts : fill(c.chkDraftsBad, { n: data.drafts }) },
    { state: stockOk === null ? 'wait' : stockOk ? 'ok' : 'bad', label: stockOk === false ? c.chkStockBad : c.chkStock },
    { state: closed ? 'ok' : 'wait', label: closed ? c.chkClosed : c.chkOpen },
  ]
  const ok = items.filter((x) => x.state === 'ok').length
  return (
    <Panel
      caps
      title={fill(c.checklistTitle, { month: monthWord(month, lang) })}
      aside={<span className="crm-muted">{fill(c.checklistCount, { ok, total: items.length })}</span>}
    >
      <ul className="crm-checks">
        {items.map((x) => (
          <li key={x.label}>
            <CheckMark state={x.state} />
            <span className="crm-text">{x.label}</span>
          </li>
        ))}
      </ul>
    </Panel>
  )
}

function FinancialResult({ osv, accounts, month, lang }: { osv: Osv; accounts: readonly CrmAccount[]; month: string; lang: Lang }) {
  const c = CRM_LEDGER_TEXT[lang].close
  const r = financialResult(osv)
  const byId = new Map(accounts.map((a) => [a.id, a]))
  const loss = r.profit.startsWith('-')
  return (
    <Panel caps title={fill(c.resultTitle, { month: monthWord(month, lang) })}>
      {r.rows.length === 0 ? (
        <p className="crm-panel-body crm-muted">{c.resultEmpty}</p>
      ) : (
        <>
          <dl className="crm-result">
            {r.rows.map((x) => {
              const a = byId.get(x.accountId)
              return (
                <div key={x.accountId}>
                  <dt><Mono>{x.code}</Mono> {a ? accountName(a, lang) : ''}</dt>
                  <dd className="crm-num">{x.kind === 'expense' ? '-' : ''}{formatMoney(x.amount, lang)}</dd>
                </div>
              )
            })}
            <div className="crm-result-total">
              <dt>{loss ? c.resultLoss : c.resultProfit}</dt>
              <dd className={`crm-num ${loss ? 'crm-bad' : 'crm-ok'}`}>{formatMoney(r.profit, lang)}</dd>
            </div>
          </dl>
          <p className="crm-panel-foot crm-muted">{c.resultNote}</p>
        </>
      )}
    </Panel>
  )
}

function LockDialog({
  mode, month, lockDate, orgId, lang, onClose, onDone,
}: {
  mode: 'close' | 'reopen'
  month: string
  lockDate: string | null
  orgId: string
  lang: Lang
  onClose: () => void
  onDone: (text: string) => void
}) {
  const c = CRM_LEDGER_TEXT[lang].close
  const common = CRM_TEXT[lang].common
  const word = monthWord(month, lang)
  const monthEnd = monthBounds(month).to
  const [reason, setReason] = useState(() => fill(mode === 'close' ? c.closeReason : c.reopenReason, { month: monthLabel(month, lang) }))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // Открытие возвращает блокировку, которая была до закрытия этого месяца (по журналу блокировок)
  const prev = useLoad(mode === 'reopen' ? `lockprev|${orgId}|${lockDate}` : null, () => fetchPreviousLock(orgId))
  const target = mode === 'close'
    ? monthEnd
    : prev.state.status === 'ready'
      ? (prev.state.data && prev.state.data.current === lockDate ? prev.state.data.previous : endOfPreviousMonth(month))
      // Журнал не прочитался: оставляем закрытым всё до этого месяца, это безопасная сторона
      : prev.state.status === 'error' ? endOfPreviousMonth(month) : undefined

  const submit = async () => {
    if (target === undefined || reason.trim().length < 3) return
    setBusy(true)
    setError(null)
    try {
      await setPeriodLock(orgId, target, reason.trim())
      onDone(mode === 'close' ? fill(c.closedDone, { date: formatDay(monthEnd) }) : c.reopenedDone)
    } catch (e) {
      setError(e instanceof CrmRpcError && e.code === 'CRM_FORBIDDEN' ? c.forbidden : c.failed)
      setBusy(false)
    }
  }

  return (
    <CrmDialog title={fill(mode === 'close' ? c.closeTitle : c.reopenTitle, { month: word })} closeLabel={common.close} onClose={onClose}>
      <div className="crm-stack">
        <p className="crm-text">
          {mode === 'close'
            ? fill(c.closeText, { date: formatDay(monthEnd) })
            : target === undefined
              ? '…'
              : target === null
                ? c.reopenNone
                : fill(c.reopenText, { date: formatDay(target) })}
        </p>
        <Field label={c.reason} error={reason.trim().length < 3 ? common.required : null}>
          {(control) => (
            <input {...control} className="crm-input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
          )}
        </Field>
        {error && <Notice tone="bad">{error}</Notice>}
        <div className="crm-actions">
          <PrimaryButton onClick={submit} disabled={busy || target === undefined || reason.trim().length < 3}>
            {busy ? c.working : mode === 'close' ? c.confirmClose : c.confirmReopen}
          </PrimaryButton>
          <GhostButton onClick={onClose} disabled={busy}>{common.cancel}</GhostButton>
        </div>
      </div>
    </CrmDialog>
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
