'use client'
// Рабочий стол по эскизу (04.12.2026): сводка, шесть плиток, «Требует внимания», выручка за полгода,
// кто кому должен, склад, документы месяца и сверка книг. Только настоящие данные книги: сигналы
// внимания считаются из черновиков, долгов, справочников и остатков, ничего не придумывается.

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import Skeleton from '@/components/Skeleton'
import { booksVerdict } from '@/lib/crm/booksCheck'
import {
  fetchBooks, fetchCounterpartyEntries, fetchNames, fetchOsvRaw, fetchStockNow, listCounterparties, listDocuments,
  listItems, listUnits,
} from '@/lib/crm/client/data'
import type { CrmAccount, CrmDocument, CrmUnit } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import {
  changePercent, chartUnit, counterpartyBalances, daysBetween, formatCompact, formatTenge, plural, totalOf,
  type ChartUnit, type CounterpartyBalance,
} from '@/lib/crm/desk'
import { D, formatMoney, formatQty, isZero, sumAmounts } from '@/lib/crm/money'
import { buildOsv, deskKpis, type DeskKpis } from '@/lib/crm/osv'
import { almatyDate, almatyMonth, formatDay, monthBounds, shiftMonth } from '@/lib/crm/period'
import type { Lang } from '@/lib/crm/types'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { CRM_SHELL_TEXT } from '@/lib/i18n/crmShell'
import { docTypeLabel } from '../ledger/documents/DocumentsTable'
import {
  Badge, CheckMark, CrmPage, EmptyState, NoRights, Panel, QuietButton, StatusBadge, TableSkeleton, monthLabel, type Tone,
} from '../ui'

const RECENT = 8
const TOP = 6
const MONTHS = 6
const AGED_DAYS = 30

interface StockRow { itemId: string; name: string; qty: string; unit: string; amount: string }

type Signal =
  | { kind: 'drafts'; n: number }
  | { kind: 'debt'; row: CounterpartyBalance }
  | { kind: 'noBin'; n: number }
  | { kind: 'kgdRisk'; n: number }
  | { kind: 'kgdUnchecked'; n: number }
  | { kind: 'stockOut'; names: string[] }

interface DeskData {
  kpis: DeskKpis
  asOf: string
  running: boolean
  revenue: { month: string; value: string }[]
  debtors: CounterpartyBalance[]
  creditors: CounterpartyBalance[]
  names: Map<string, string>
  stock: StockRow[]
  stockCount: number
  signals: Signal[]
  recent: CrmDocument[]
  documentCount: number
  isEmpty: boolean
}

function unitName(units: readonly CrmUnit[], id: string | null, lang: Lang): string {
  const u = units.find((x) => x.id === id)
  if (!u) return ''
  return lang === 'kk' ? u.nameKk : lang === 'en' ? u.nameEn : u.nameRu
}

async function loadDesk(orgId: string, period: string, accounts: readonly CrmAccount[], lang: Lang): Promise<DeskData> {
  const today = almatyDate(new Date())
  const running = period === almatyMonth(new Date())
  const { to } = monthBounds(period)
  // Долги считаем на сегодня, если период текущий: конец месяца ещё не наступил
  const asOf = running ? today : to
  const accountId = (code: string) => accounts.find((a) => a.code === code)?.id ?? null
  const receivable = accountId('1210')
  const payable = accountId('3310')
  const months = Array.from({ length: MONTHS }, (_, i) => shiftMonth(period, i - (MONTHS - 1)))

  const [osvs, monthDocs, drafts, counterparties, items, units, recvEntries, payEntries] = await Promise.all([
    Promise.all(months.map((m) => {
      const b = monthBounds(m)
      return fetchOsvRaw(orgId, b.from, b.to)
    })),
    listDocuments(orgId, { month: period }),
    listDocuments(orgId, { status: 'draft' }),
    listCounterparties(orgId),
    listItems(orgId),
    listUnits(orgId),
    receivable ? fetchCounterpartyEntries(orgId, receivable, asOf) : Promise.resolve([]),
    payable ? fetchCounterpartyEntries(orgId, payable, asOf) : Promise.resolve([]),
  ])
  const stockable = items.filter((i) => i.kind !== 'service')
  const balances = stockable.length ? await fetchStockNow(orgId, stockable.map((i) => i.id)) : []

  const osv = buildOsv(osvs[MONTHS - 1])
  const revenue = months.map((month, i) => ({
    month,
    value: osvs[i].find((r) => r.code === '6010')?.turnoverCr ?? '0.00',
  }))
  const debtors = receivable ? counterpartyBalances(recvEntries, receivable, 'dr', asOf, AGED_DAYS) : []
  const creditors = payable ? counterpartyBalances(payEntries, payable, 'cr', asOf, AGED_DAYS) : []

  const names = new Map(counterparties.map((c) => [c.id, c.name]))
  const missing = [...debtors, ...creditors].map((r) => r.counterpartyId).filter((id) => !names.has(id))
  const recent = monthDocs.slice(0, RECENT)
  for (const [id, name] of await fetchNames('crm_counterparties', orgId, [...missing, ...recent.map((d) => d.counterpartyId).filter((id) => id && !names.has(id))])) {
    names.set(id, name)
  }

  // Остаток по позиции на всех складах
  const byItem = new Map<string, { qty: InstanceType<typeof D>; amount: InstanceType<typeof D> }>()
  for (const b of balances) {
    const v = byItem.get(b.itemId) ?? { qty: new D(0), amount: new D(0) }
    byItem.set(b.itemId, { qty: v.qty.plus(b.qty), amount: v.amount.plus(b.amount) })
  }
  const itemById = new Map(items.map((i) => [i.id, i]))
  const inStock: StockRow[] = []
  const soldOut: string[] = []
  for (const [itemId, v] of byItem) {
    const item = itemById.get(itemId)
    if (!item) continue
    if (v.qty.gt(0)) {
      inStock.push({ itemId, name: item.name, qty: v.qty.toFixed(3), unit: unitName(units, item.unitId, lang), amount: v.amount.toFixed(2) })
    } else if (v.qty.isZero()) {
      soldOut.push(item.name)
    }
  }
  inStock.sort((a, b) => new D(b.amount).cmp(a.amount))

  const signals: Signal[] = []
  if (drafts.length > 0) signals.push({ kind: 'drafts', n: drafts.length })
  for (const row of debtors.filter((r) => !isZero(r.aged)).slice(0, 3)) signals.push({ kind: 'debt', row })
  const risky = counterparties.filter((c) => c.kgdRisk && (c.kgdRisk.band === 'critical' || c.kgdRisk.band === 'warning')).length
  if (risky > 0) signals.push({ kind: 'kgdRisk', n: risky })
  if (soldOut.length > 0) signals.push({ kind: 'stockOut', names: soldOut.sort() })
  const unchecked = counterparties.filter((c) => c.binIin && !c.kgdCheckedAt).length
  if (unchecked > 0) signals.push({ kind: 'kgdUnchecked', n: unchecked })
  const noBin = counterparties.filter((c) => (c.kind === 'legal' || c.kind === 'ip') && c.country === 'KZ' && !c.binIin).length
  if (noBin > 0) signals.push({ kind: 'noBin', n: noBin })

  return {
    kpis: deskKpis(osv),
    asOf,
    running,
    revenue,
    debtors,
    creditors,
    names,
    stock: inStock,
    stockCount: inStock.length,
    signals,
    recent,
    documentCount: monthDocs.length,
    isEmpty: osv.rows.length === 0 && monthDocs.length === 0 && debtors.length === 0 && inStock.length === 0,
  }
}

export default function DeskPage() {
  const { lang } = useLanguage()
  const { org, roles, accounts, period } = useCrm()
  const access = crmAccess(roles)
  const { state, retry } = useLoad(access.readLedger ? `desk|${org.id}|${period}|${lang}` : null, () =>
    loadDesk(org.id, period, accounts, lang),
  )
  const t = CRM_TEXT[lang].desk
  const ready = state.status === 'ready' ? state.data : null

  return (
    <CrmPage
      title={t.title}
      subtitle={ready ? <Summary data={ready} lang={lang} /> : monthLabel(period, lang)}
      actions={access.writeLedger && <CreateMenu lang={lang} />}
    >
      {!access.readLedger && <NoRights lang={lang} />}
      {access.readLedger && state.status === 'loading' && (
        <>
          <div className="crm-panel crm-panel-body" aria-busy="true"><Skeleton className="h-20" /></div>
          <div className="crm-grid-2"><TableSkeleton rows={5} /><TableSkeleton rows={5} /></div>
        </>
      )}
      {state.status === 'error' && <LoadErrorCard onRetry={retry} />}
      {ready && (
        ready.isEmpty ? (
          <>
            <EmptyState
              title={t.emptyTitle}
              text={t.emptyText}
              actions={access.writeLedger && (
                <Link href="/crm/ledger/documents/new?type=opening_balance" className="crm-btn crm-btn--primary">
                  {t.emptyAction}
                </Link>
              )}
            />
            <Books lang={lang} />
          </>
        ) : (
          <>
            <Kpis data={ready} lang={lang} />
            <div className="crm-grid-2">
              <Attention signals={ready.signals} names={ready.names} asOf={ready.asOf} lang={lang} />
              <RevenueChart data={ready} period={period} lang={lang} />
            </div>
            <div className="crm-grid-2">
              <DebtPanel title={t.debtorsTitle} rows={ready.debtors} names={ready.names} asOf={ready.asOf} kind="debtors" lang={lang} />
              <DebtPanel title={t.creditorsTitle} rows={ready.creditors} names={ready.names} asOf={ready.asOf} kind="creditors" lang={lang} />
            </div>
            <div className="crm-grid-2">
              <StockPanel rows={ready.stock} count={ready.stockCount} lang={lang} />
              <RecentDocuments data={ready} period={period} lang={lang} />
            </div>
            <Books lang={lang} />
          </>
        )
      )}
    </CrmPage>
  )
}

// ---------------------------------------------------------------------------
// Сводка и кнопка

function Summary({ data, lang }: { data: DeskData; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const n = data.signals.length
  const questions = n > 0 ? fill(plural(n, lang, t.summaryQuestions), { n }) : t.summaryNone
  const tail = data.running ? t.summaryTailNow : fill(t.summaryTailAt, { date: formatDay(data.asOf) })
  return <>{fill(t.summaryToday, { date: formatDay(almatyDate(new Date())) })} {questions}, {tail}</>
}

/** Меню «Создать документ»: три вида документа этапа 1а. Закрывается щелчком мимо и Esc. */
function CreateMenu({ lang }: { lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const s = CRM_SHELL_TEXT[lang].actions
  const ref = useRef<HTMLDetailsElement>(null)
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) {
        if (ref.current) ref.current.open = false
      }
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  return (
    <details ref={ref} className="crm-menu" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="crm-btn crm-btn--primary" aria-haspopup="menu">
        {t.create}
        <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m4 6 4 4 4-4" />
        </svg>
      </summary>
      <ul className="crm-menu-list">
        <li><Link href="/crm/ledger/documents/new?type=sale">{s.sale}</Link></li>
        <li><Link href="/crm/ledger/documents/new?type=receipt">{s.receipt}</Link></li>
        <li><Link href="/crm/ledger/documents/new?type=opening_balance">{s.opening}</Link></li>
      </ul>
    </details>
  )
}

// ---------------------------------------------------------------------------
// Плитки

function Kpis({ data, lang }: { data: DeskData; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const k = data.kpis
  const aged = totalOf(data.debtors, 'aged')
  const agedRows = data.debtors.filter((r) => !isZero(r.aged))
  const oldest = agedRows.reduce<string | null>((m, r) => (m === null || r.oldestOpen < m ? r.oldestOpen : m), null)
  const profitTone: Tone | undefined = isZero(k.grossProfit) ? undefined : k.grossProfit.startsWith('-') ? 'bad' : 'ok'
  const cells: { label: string; value: string; sub: string; tone?: Tone }[] = [
    { label: t.kCash, value: k.cash, sub: t.kCashSub },
    { label: t.kReceivables, value: k.receivables, sub: fill(plural(data.debtors.length, lang, t.kBuyers), { n: data.debtors.length }) },
    {
      label: t.kAged,
      value: aged,
      sub: oldest ? fill(t.kAgedSub, { d: daysBetween(oldest, data.asOf) }) : t.kAgedNone,
      tone: isZero(aged) ? undefined : 'bad',
    },
    { label: t.kPayables, value: k.payables, sub: fill(plural(data.creditors.length, lang, t.kSuppliers), { n: data.creditors.length }) },
    { label: t.kStock, value: k.inventory, sub: t.kStockSub },
    { label: t.kProfit, value: k.grossProfit, sub: fill(t.kProfitSub, { sum: formatTenge(k.revenue, lang) }), tone: profitTone },
  ]
  return (
    <div className="crm-kpis crm-kpis--six">
      {cells.map((c) => (
        <div key={c.label} className="crm-kpi">
          <div className="crm-kpi-label">{c.label}</div>
          <div className="crm-kpi-value" data-tone={c.tone}>{formatTenge(c.value, lang)}</div>
          <div className="crm-kpi-sub">{c.sub}</div>
        </div>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Требует внимания

function Attention({ signals, names, asOf, lang }: { signals: Signal[]; names: Map<string, string>; asOf: string; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const row = (key: string, tag: string, tone: Tone, title: string, text: string, href: string, action: string) => (
    <li key={key}>
      <Badge tone={tone}>{tag}</Badge>
      <div>
        <div className="crm-attn-title">{title}</div>
        <div className="crm-attn-text">{text}</div>
      </div>
      <Link href={href} className="crm-btn">{action}</Link>
    </li>
  )
  return (
    <Panel caps title={t.attnTitle} aside={signals.length > 0 && <span className="crm-muted">{signals.length}</span>}>
      {signals.length === 0 ? (
        <p className="crm-muted crm-attn-empty">{t.attnNone}</p>
      ) : (
        <ul className="crm-attn">
          {signals.map((s) => {
            switch (s.kind) {
              case 'drafts':
                return row('drafts', t.tagDraft, 'warn', fill(plural(s.n, lang, t.draftsTitle), { n: s.n }), t.draftsText,
                  '/crm/ledger/documents?status=draft', t.draftsAction)
              case 'debt':
                return row(`debt-${s.row.counterpartyId}`, t.tagDebt, 'bad',
                  fill(t.debtTitle, { name: names.get(s.row.counterpartyId) ?? '?', sum: formatTenge(s.row.balance, lang) }),
                  fill(t.debtText, { date: formatDay(s.row.oldestOpen), d: daysBetween(s.row.oldestOpen, asOf) }),
                  `/crm/ledger/documents?cp=${s.row.counterpartyId}`, t.docsAction)
              case 'kgdRisk':
                return row('kgdRisk', t.tagKgd, 'bad', fill(plural(s.n, lang, t.kgdRiskTitle), { n: s.n }), t.kgdRiskText,
                  '/crm/counterparties', t.cpAction)
              case 'stockOut':
                return row('stockOut', t.tagStock, 'warn', fill(plural(s.names.length, lang, t.stockOutTitle), { n: s.names.length }),
                  s.names.slice(0, 4).join(', ') + (s.names.length > 4 ? `, ${fill(t.andMore, { n: s.names.length - 4 })}` : ''),
                  '/crm/refs/items', t.itemsAction)
              case 'kgdUnchecked':
                return row('kgdUnchecked', t.tagKgd, 'neutral', fill(plural(s.n, lang, t.kgdUncheckedTitle), { n: s.n }),
                  t.kgdUncheckedText, '/crm/counterparties', t.cpAction)
              case 'noBin':
                return row('noBin', t.tagRefs, 'neutral', fill(plural(s.n, lang, t.noBinTitle), { n: s.n }), t.noBinText,
                  '/crm/counterparties', t.cpAction)
            }
          })}
        </ul>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Выручка за полгода

function RevenueChart({ data, period, lang }: { data: DeskData; period: string; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const values = data.revenue.map((r) => r.value)
  const unit: ChartUnit = chartUnit(values)
  const max = values.reduce((m, v) => (new D(v).gt(m) ? new D(v) : m), new D(0))
  const short = (m: string) => t.monthsShort[Number(m.slice(5)) - 1]
  const title = fill(t.chartTitle, { unit: unit === 'mln' ? t.unitMln : t.unitThousand })

  // Неполный текущий месяц с прошлым не сравниваем: только сколько уже набралось
  const last = data.revenue[MONTHS - 1]
  const prev = data.revenue[MONTHS - 2]
  const prev2 = data.revenue[MONTHS - 3]
  // Неразрывные пробелы: «32,5 млн ₸» не должно разрываться переносом
  const sum = (v: string) => `${formatCompact(v, unit, lang)} ${unit === 'mln' ? t.unitMln : t.unitThousand}`.replace(/ /g, ' ')
  const note = (month: string, value: string, base: string) => {
    const pct = changePercent(base, value)
    return pct === null ? null : fill(t.chartNote, { month: monthLabel(month, lang), sum: sum(value), pct: `${pct > 0 ? '+' : ''}${pct}%` })
  }
  const notes = data.running
    ? [note(prev.month, prev.value, prev2.value), fill(t.chartNoteRunning, { month: CRM_TEXT[lang].months[Number(period.slice(5)) - 1], sum: sum(last.value) })]
    : [note(last.month, last.value, prev.value)]

  return (
    <Panel caps className="crm-panel--chart" title={title} aside={<span className="crm-muted">{t.chartSix}</span>}>
      {max.isZero() ? (
        <p className="crm-muted crm-attn-empty">{t.chartEmpty}</p>
      ) : (
        <>
          <div className="crm-chart" aria-hidden="true">
            {data.revenue.map((r, i) => {
              const pct = max.isZero() ? 0 : new D(r.value).div(max).times(100).toNumber()
              return (
                <div
                  key={r.month}
                  className="crm-bar-col"
                  data-current={r.month === period ? 'true' : undefined}
                  data-edge={i === 0 ? 'start' : i === MONTHS - 1 ? 'end' : undefined}
                >
                  <span className="crm-bar-tip">{monthLabel(r.month, lang)}: {formatMoney(r.value, lang)}</span>
                  <div className="crm-bar-track">
                    <span className="crm-bar-value">{isZero(r.value) ? '' : formatCompact(r.value, unit, lang)}</span>
                    <span className="crm-bar" style={{ height: `${Math.max(pct, isZero(r.value) ? 0 : 1.5)}%` }} />
                  </div>
                  <span className="crm-bar-month">{short(r.month)}</span>
                </div>
              )
            })}
          </div>
          <table className="crm-sr-only">
            <caption>{title}</caption>
            <tbody>
              {data.revenue.map((r) => (
                <tr key={r.month}><th scope="row">{monthLabel(r.month, lang)}</th><td>{formatMoney(r.value, lang)}</td></tr>
              ))}
            </tbody>
          </table>
          <p className="crm-chart-note">{notes.filter(Boolean).join(' ')}</p>
        </>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Кто кому должен

function DebtPanel({
  title, rows, names, asOf, kind, lang,
}: { title: string; rows: CounterpartyBalance[]; names: Map<string, string>; asOf: string; kind: 'debtors' | 'creditors'; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const ago = (d: string) => {
    const n = daysBetween(d, asOf)
    return n <= 0 ? t.todayWord : fill(t.daysAgo, { d: n })
  }
  const shown = rows.slice(0, TOP)
  return (
    <Panel
      caps
      title={title}
      aside={rows.length > 0 && <span className="crm-text crm-strong crm-num">{formatTenge(totalOf(rows, 'balance'), lang)}</span>}
    >
      {rows.length === 0 ? (
        <p className="crm-muted crm-attn-empty">{kind === 'debtors' ? t.debtorsEmpty : t.creditorsEmpty}</p>
      ) : (
        <>
          <div className="crm-table-wrap">
            <table className="crm-table crm-table--stack" aria-label={title}>
              <thead>
                <tr>
                  <th scope="col">{t.colCounterparty}</th>
                  <th scope="col" className="crm-num">{t.colDebt}</th>
                  <th scope="col" className="crm-num">{kind === 'debtors' ? t.colOldest : t.colLastReceipt}</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => {
                  const old = kind === 'debtors' && daysBetween(r.oldestOpen, asOf) > AGED_DAYS
                  return (
                    <tr key={r.counterpartyId}>
                      <td data-primary="true">
                        <Link href={`/crm/ledger/documents?cp=${r.counterpartyId}`} className="crm-link">
                          {names.get(r.counterpartyId) ?? '?'}
                        </Link>
                      </td>
                      <td className="crm-num" data-label={t.colDebt}>{formatMoney(r.balance, lang)}</td>
                      <td className={`crm-num ${old ? 'crm-bad' : ''}`} data-label={kind === 'debtors' ? t.colOldest : t.colLastReceipt}>
                        {ago(kind === 'debtors' ? r.oldestOpen : r.lastDate)}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          {(rows.length > TOP || kind === 'debtors') && (
            <p className="crm-panel-foot crm-muted">
              {rows.length > TOP && `${fill(t.andMore, { n: rows.length - TOP })}. `}
              {kind === 'debtors' && t.debtNote}
            </p>
          )}
        </>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Склад

function StockPanel({ rows, count, lang }: { rows: StockRow[]; count: number; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  return (
    <Panel caps title={t.stockTitle} aside={<Link href="/crm/refs/items" className="crm-link crm-text">{t.itemsAction}</Link>}>
      {rows.length === 0 ? (
        <p className="crm-muted crm-attn-empty">{t.stockEmpty}</p>
      ) : (
        <>
          <div className="crm-table-wrap">
            <table className="crm-table crm-table--stack" aria-label={t.stockTitle}>
              <thead>
                <tr>
                  <th scope="col">{t.colItem}</th>
                  <th scope="col" className="crm-num">{t.colQty}</th>
                  <th scope="col" className="crm-num">{t.colValue}</th>
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, TOP).map((r) => (
                  <tr key={r.itemId}>
                    <td data-primary="true">{r.name}</td>
                    <td className="crm-num" data-label={t.colQty}>{formatQty(r.qty, lang)} {r.unit}</td>
                    <td className="crm-num" data-label={t.colValue}>{formatMoney(r.amount, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="crm-panel-foot crm-muted">{fill(t.stockFoot, { n: count })}</p>
        </>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Документы месяца: короткий список, полный журнал по ссылке

function RecentDocuments({ data, period, lang }: { data: DeskData; period: string; lang: Lang }) {
  const t = CRM_TEXT[lang].desk
  const j = CRM_LEDGER_TEXT[lang].journal
  const j2 = CRM_LEDGER_TEXT[lang].docTypeShort
  return (
    <Panel
      caps
      title={<>{t.documents} <span className="crm-muted">{data.documentCount}</span></>}
      aside={<Link href={`/crm/ledger/documents?month=${period}`} className="crm-link crm-text">{t.allDocuments}</Link>}
    >
      {data.recent.length === 0 ? (
        <p className="crm-muted crm-attn-empty">{t.noDocuments}</p>
      ) : (
        <div className="crm-table-wrap">
          <table className="crm-table crm-table--stack" aria-label={t.documents}>
            <thead>
              <tr>
                <th scope="col">{j.colType}</th>
                <th scope="col">{j.colCounterparty}</th>
                <th scope="col" className="crm-num">{j.colAmount}</th>
                <th scope="col">{j.colStatus}</th>
              </tr>
            </thead>
            <tbody>
              {data.recent.slice(0, TOP).map((d) => (
                <tr key={d.id}>
                  <td data-primary="true">
                    <Link href={`/crm/ledger/documents/${d.id}`} className="crm-link">
                      {Object.hasOwn(j2, d.docType) ? j2[d.docType as keyof typeof j2] : docTypeLabel(d.docType, lang)}
                    </Link>{' '}
                    {d.number && <span className="crm-muted crm-mono">{d.number}</span>}
                  </td>
                  <td data-label={j.colCounterparty}>{d.counterpartyId ? data.names.get(d.counterpartyId) ?? '' : ''}</td>
                  <td className="crm-num" data-label={j.colAmount}>
                    {d.docType === 'opening_balance' ? '' : formatMoney(sumAmounts([d.amount, d.vatAmount]), lang)}
                  </td>
                  <td data-label={j.colStatus}><StatusBadge status={d.status} lang={lang} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  )
}

// ---------------------------------------------------------------------------
// Сверка книг

function Books({ lang }: { lang: Lang }) {
  const { org, accounts } = useCrm()
  const { state, refreshing, retry } = useLoad(`books|${org.id}`, () => fetchBooks(org.id, accounts))
  const [open, setOpen] = useState(false)
  const t = CRM_TEXT[lang].desk
  const checks = CRM_LEDGER_TEXT[lang].check

  // Во время повторной сверки прежний вывод не показываем: он может быть уже неверным
  if (state.status !== 'ready' || refreshing) {
    const failed = state.status === 'error'
    return (
      <Panel
        title={
          <span className="crm-books-state">
            <CheckMark state={failed ? 'bad' : 'wait'} />
            <span role="status">{failed ? t.booksFailed : t.booksRunning}</span>
          </span>
        }
        aside={failed && <QuietButton onClick={retry}>{t.booksRetry}</QuietButton>}
      >
        {null}
      </Panel>
    )
  }

  const verdict = booksVerdict(state.data)
  // Непройденные проверки видны сразу, не дожидаясь щелчка
  const shown = open ? state.data : state.data.filter((c) => !c.ok)
  return (
    <Panel
      title={
        <span className="crm-books-state">
          <CheckMark state={verdict.ok ? 'ok' : 'bad'} />
          <span role="status">
            <span className={verdict.ok ? 'crm-ok' : 'crm-bad'}>{verdict.ok ? t.booksOk : t.booksBad}</span>{' '}
            <span className="crm-muted">
              {fill(t.booksPassed, { ok: state.data.length - verdict.failed.length, total: state.data.length })}
            </span>
          </span>
        </span>
      }
      aside={
        <span className="crm-actions">
          <QuietButton onClick={retry}>{t.booksRetry}</QuietButton>
          <QuietButton onClick={() => setOpen((v) => !v)} aria-expanded={open}>
            {open ? t.booksHide : t.booksShow}
          </QuietButton>
        </span>
      }
    >
      {shown.length > 0 && (
        <ul className="crm-checks">
          {shown.map((c) => (
            <li key={c.id}>
              <CheckMark state={c.ok ? 'ok' : 'bad'} />
              <span className="crm-text">{checks[c.id]}</span>
              {!c.ok && c.problemCount > 0 && (
                <span className="crm-muted">{fill(t.problems, { n: c.problemCount })}</span>
              )}
              {!c.ok && DOCUMENT_CHECKS.has(c.id) && c.sample.map((id, i) => (
                <Link key={id} href={`/crm/ledger/documents/${id}`} className="crm-link crm-text">
                  {t.openDocument} {i + 1}
                </Link>
              ))}
            </li>
          ))}
        </ul>
      )}
      {open && <p className="crm-panel-foot crm-muted">{t.booksNote}</p>}
    </Panel>
  )
}

/** Проверки, у которых sample состоит из id документов, а не проводок или счетов. */
const DOCUMENT_CHECKS: ReadonlySet<string> = new Set(['posted_have_entries', 'posted_have_hash', 'hash_matches'])
