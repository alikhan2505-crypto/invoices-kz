'use client'
// Просмотр документа текстом: проведённый, помеченный на удаление или без права правки.
// Проводки здесь не пересчитаны, а прочитаны из книги, и их хеш сверен с хешем документа.

import Link from 'next/link'
import { useEffect, useId, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import LoadErrorCard from '@/components/LoadErrorCard'
import { fetchStockBefore, setMarkedDeleted, unpostDocument } from '@/lib/crm/client/data'
import type { CrmDocument, CrmDocumentLine, CrmUnit } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { documentStock, type ItemEntry } from '@/lib/crm/docStock'
import { documentTotals, formatMoney, formatQty } from '@/lib/crm/money'
import { almatyDate, formatDateTime } from '@/lib/crm/period'
import type { Lang, Movement } from '@/lib/crm/types'
import { CRM_TEXT } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { GhostButton, Mono, Notice, Panel, QuietButton, TableSkeleton } from '../../ui'
import { accountName, unitName } from '../../names'
import { DocTotals, OpeningTotals } from './DocumentForm'
import PostingsPanel, { usePanelOpen, type NameOf } from './PostingsPanel'
import { errorFlash, exceptionFlash, type Flash } from './shared'

export interface DocumentViewData {
  doc: CrmDocument
  lines: CrmDocumentLine[]
  units: CrmUnit[]
  /** id контрагента, позиции или склада → название */
  names: Map<string, string>
  /** проведённый документ: записи книги и хеш, пересчитанный по ним */
  movements: Movement[]
  recomputedHash: string | null
  /** по эту дату период закрыт; null, если блокировки нет или её не видно */
  lockDate: string | null
}

const COPYABLE: ReadonlySet<string> = new Set(['opening_balance', 'receipt', 'sale'])
type Tab = 'goods' | 'accounts' | 'stock' | 'history'

export default function DocumentView({
  data,
  onAction,
  onDone,
  onReload,
}: {
  data: DocumentViewData
  /** Началось новое действие: прежнее сообщение больше не про него. */
  onAction: () => void
  onDone: (docId: string, flash: Flash) => void
  onReload: () => void
}) {
  const { lang } = useLanguage()
  const { org, roles } = useCrm()
  const access = crmAccess(roles)
  const { doc, lines } = data
  const t = CRM_LEDGER_TEXT[lang].doc
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Flash | null>(null)
  const [panelOpen, togglePanel] = usePanelOpen()
  const targetLine = useTargetLine()

  const run = async (action: () => Promise<{ ok: true } | { ok: false; error: string }>, done: string) => {
    setBusy(true)
    setNotice(null)
    onAction()
    try {
      const outcome = await action()
      if (outcome.ok) {
        // Кнопки остаются заняты: документ откроется заново уже с новой версией.
        onDone(doc.id, { tone: 'ok', text: done })
        return
      }
      setNotice(errorFlash(outcome.error, lang))
    } catch (e) {
      setNotice(exceptionFlash(e, lang))
    }
    setBusy(false)
  }

  const unmark = async () => {
    const outcome = await setMarkedDeleted(org.id, doc.id, doc.version, false)
    return outcome === 'ok' ? { ok: true as const } : { ok: false as const, error: 'stale' }
  }

  const nameOf: NameOf = (id) => data.names.get(id)
  const isOpening = doc.docType === 'opening_balance'
  const itemLines = lines.filter((l) => l.itemId !== null)
  const accountLines = lines.filter((l) => l.itemId === null)
  const showVat = !isOpening && doc.vatMode === 'excl'

  const v = CRM_LEDGER_TEXT[lang].view
  const closed = data.lockDate !== null && almatyDate(doc.docDate) <= data.lockDate
  const tabs: { id: Tab; label: string; count?: number }[] = [
    ...(itemLines.length > 0 || !isOpening ? [{ id: 'goods' as const, label: v.tabGoods, count: itemLines.length }] : []),
    ...(isOpening && accountLines.length > 0 ? [{ id: 'accounts' as const, label: v.tabAccounts, count: accountLines.length }] : []),
    { id: 'stock', label: v.tabStock },
    { id: 'history', label: v.tabHistory },
  ]

  return (
    <div className="crm-doc" data-panel={doc.status === 'posted' && panelOpen ? 'open' : 'closed'}>
      <div className="crm-stack">
        <div className="crm-docbar">
          {access.writeLedger && doc.status === 'posted' && (
            <GhostButton disabled={busy || closed} onClick={() => run(() => unpostDocument(doc.id, doc.version), t.unposted)}>
              {busy ? t.working : t.unpost}
            </GhostButton>
          )}
          {access.writeLedger && doc.status === 'marked_deleted' && (
            <GhostButton disabled={busy} onClick={() => run(unmark, t.unmarked)}>
              {busy ? t.working : t.unmark}
            </GhostButton>
          )}
          {access.writeLedger && COPYABLE.has(doc.docType) && (
            <Link href={`/crm/ledger/documents/new?type=${doc.docType}&copy=${doc.id}`} className="crm-btn">{v.copy}</Link>
          )}
          {doc.counterpartyId && (
            <Link href={`/crm/ledger/documents?cp=${doc.counterpartyId}`} className="crm-btn">{v.cpDocs}</Link>
          )}
          <Link href={`/crm/accounting/osv?month=${almatyDate(doc.docDate).slice(0, 7)}`} className="crm-btn">{v.openOsv}</Link>
        </div>
        {!access.writeLedger && <p className="crm-muted">{t.readOnly}</p>}
        {closed && <Notice tone="warn">{v.periodClosed}</Notice>}

        {notice && (
          <Notice
            tone={notice.tone}
            actions={notice.reload && (
              <QuietButton
                onClick={() => {
                  setNotice(null)
                  onReload()
                }}
              >
                {t.reload}
              </QuietButton>
            )}
          >
            {notice.text}
          </Notice>
        )}

        <Panel>
          <dl className="crm-panel-body crm-facts">
            <Fact label={t.date}>{formatDateTime(doc.docDate)}</Fact>
            {!isOpening && (
              <Fact label={doc.docType === 'sale' ? t.buyer : t.supplier}>
                {doc.counterpartyId ? nameOf(doc.counterpartyId) : ''}
              </Fact>
            )}
            <Fact label={t.warehouse}>{doc.warehouseId ? nameOf(doc.warehouseId) : ''}</Fact>
            {!isOpening && <Fact label={t.vatMode}>{t.vatModes[doc.vatMode]}</Fact>}
            {doc.comment && <Fact label={t.comment}>{doc.comment}</Fact>}
          </dl>
        </Panel>

        <DocTabs tabs={tabs} targetLine={targetLine} isOpening={isOpening} hasItems={itemLines.length > 0}>
          {(tab) => (
            <>
              {tab === 'goods' && (
                <ItemLines lines={itemLines} units={data.units} nameOf={nameOf} showVat={showVat} targetLine={targetLine} lang={lang}>
                  {!isOpening && <DocTotals lines={lines} showVat={showVat} lang={lang} />}
                </ItemLines>
              )}
              {tab === 'accounts' && (
                <AccountLines lines={accountLines} nameOf={nameOf} targetLine={targetLine} lang={lang}>
                  <OpeningTotals lines={lines} lang={lang} />
                </AccountLines>
              )}
              {tab === 'stock' && <StockMoves data={data} nameOf={nameOf} lang={lang} />}
              {tab === 'history' && <History doc={doc} lang={lang} />}
            </>
          )}
        </DocTabs>
      </div>

      {doc.status === 'posted' && (
        <PostingsPanel
          content={{
            kind: 'stored',
            movements: data.movements,
            hash: doc.movementsHash,
            matches: doc.movementsHash !== null && doc.movementsHash === data.recomputedHash,
          }}
          nameOf={nameOf}
          open={panelOpen}
          onToggle={togglePanel}
          lang={lang}
        />
      )}
    </div>
  )
}

/** Номер строки из адреса (#line-2): сюда ведёт расшифровка ОСВ. Строка появляется после загрузки, поэтому прокручиваем сами. */
function useTargetLine(): number | null {
  const [line] = useState(() => {
    const m = /^#line-(\d+)$/.exec(window.location.hash)
    return m ? Number(m[1]) : null
  })
  useEffect(() => {
    if (line !== null) document.getElementById(`line-${line}`)?.scrollIntoView({ block: 'center' })
  }, [line])
  return line
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  )
}

interface LinesProps {
  lines: readonly CrmDocumentLine[]
  nameOf: NameOf
  targetLine: number | null
  lang: Lang
  children?: React.ReactNode
}

function ItemLines({
  lines, units, nameOf, showVat, targetLine, lang, children,
}: LinesProps & { units: readonly CrmUnit[]; showVat: boolean }) {
  const { doc: t, panel } = CRM_LEDGER_TEXT[lang]
  const rates = CRM_TEXT[lang].items.rates
  const unitById = new Map(units.map((u) => [u.id, u]))
  const money = (x: string) => formatMoney(x, lang, { currency: false })
  return (
    <>
      <div className="crm-table-wrap">
        <table role="table" aria-label={t.goods} className="crm-table crm-table--stack">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">{t.colNo}</th>
              <th role="columnheader" scope="col">{t.colItem}</th>
              <th role="columnheader" scope="col" className="crm-num">{t.colQty}</th>
              <th role="columnheader" scope="col">{t.colUnit}</th>
              <th role="columnheader" scope="col" className="crm-num">{t.colPrice}</th>
              <th role="columnheader" scope="col" className="crm-num">{t.colAmount}</th>
              {showVat && <th role="columnheader" scope="col" className="crm-num">{t.colVat}</th>}
              {showVat && <th role="columnheader" scope="col" className="crm-num">{t.colTotal}</th>}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {lines.map((l) => {
              const unit = l.unitId ? unitById.get(l.unitId) : undefined
              return (
                <tr key={l.lineNo} id={`line-${l.lineNo}`} role="row" data-selected={l.lineNo === targetLine ? 'true' : undefined}>
                  <td role="cell" data-label={t.colNo}><Mono>{l.lineNo}</Mono></td>
                  <td role="cell" data-label={t.colItem}>{(l.itemId && nameOf(l.itemId)) ?? panel.missingRef}</td>
                  <td role="cell" data-label={t.colQty} className="crm-num">{l.qty === null ? '' : formatQty(l.qty, lang)}</td>
                  <td role="cell" data-label={t.colUnit}>{unit ? unitName(unit, lang) : ''}</td>
                  <td role="cell" data-label={t.colPrice} className="crm-num">{l.price === null ? '' : formatPrice(l.price, lang)}</td>
                  <td role="cell" data-label={t.colAmount} className="crm-num">{money(l.amount)}</td>
                  {showVat && (
                    <td role="cell" data-label={t.colVat} className="crm-num">
                      <div>
                        {money(l.vatAmount)}
                        <div className="crm-muted">{rates[l.vatRateCode]}</div>
                      </div>
                    </td>
                  )}
                  {showVat && <td role="cell" data-label={t.colTotal} className="crm-num">{money(documentTotals([l]).total)}</td>}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {children}
    </>
  )
}

function AccountLines({ lines, nameOf, targetLine, lang, children }: LinesProps) {
  const { accounts } = useCrm()
  const { doc: t, panel } = CRM_LEDGER_TEXT[lang]
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  return (
    <>
      <div className="crm-table-wrap">
        <table role="table" aria-label={t.accounts} className="crm-table crm-table--stack">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">{t.colNo}</th>
              <th role="columnheader" scope="col">{t.colAccount}</th>
              <th role="columnheader" scope="col">{t.colSide}</th>
              <th role="columnheader" scope="col">{t.colCounterparty}</th>
              <th role="columnheader" scope="col" className="crm-num">{t.colAmount}</th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {lines.map((l) => {
              const account = l.accountId ? accountById.get(l.accountId) : undefined
              return (
                <tr key={l.lineNo} id={`line-${l.lineNo}`} role="row" data-selected={l.lineNo === targetLine ? 'true' : undefined}>
                  <td role="cell" data-label={t.colNo}><Mono>{l.lineNo}</Mono></td>
                  <td role="cell" data-label={t.colAccount}>
                    <span>{account ? <><Mono>{account.code}</Mono> {accountName(account, lang)}</> : panel.missingRef}</span>
                  </td>
                  <td role="cell" data-label={t.colSide}>{l.side === 'cr' ? t.sideCr : t.sideDr}</td>
                  <td role="cell" data-label={t.colCounterparty}>
                    {l.counterpartyId ? nameOf(l.counterpartyId) ?? panel.missingRef : ''}
                  </td>
                  <td role="cell" data-label={t.colAmount} className="crm-num">{formatMoney(l.amount, lang, { currency: false })}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {children}
    </>
  )
}

/**
 * Вкладки документа. Ссылка из расшифровки ОСВ (#line-N) открывает строки документа: товары, а у ввода
 * остатков без товаров счета.
 */
function DocTabs({
  tabs, targetLine, isOpening, hasItems, children,
}: {
  tabs: { id: Tab; label: string; count?: number }[]
  targetLine: number | null
  isOpening: boolean
  hasItems: boolean
  children: (tab: Tab) => React.ReactNode
}) {
  const baseId = useId()
  const first: Tab = isOpening && !hasItems ? 'accounts' : tabs[0].id
  const [tab, setTab] = useState<Tab>(targetLine !== null ? first : tabs[0].id)
  const index = tabs.findIndex((x) => x.id === tab)
  const move = (delta: number) => {
    const next = tabs[(index + delta + tabs.length) % tabs.length]
    setTab(next.id)
    document.getElementById(`${baseId}-tab-${next.id}`)?.focus()
  }
  return (
    <section className="crm-panel">
      <div role="tablist" aria-orientation="horizontal" className="crm-tabs">
        {tabs.map((x) => (
          <button
            key={x.id}
            id={`${baseId}-tab-${x.id}`}
            type="button"
            role="tab"
            aria-selected={x.id === tab}
            aria-controls={`${baseId}-panel`}
            tabIndex={x.id === tab ? 0 : -1}
            className="crm-tab"
            onClick={() => setTab(x.id)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowRight') { e.preventDefault(); move(1) }
              if (e.key === 'ArrowLeft') { e.preventDefault(); move(-1) }
            }}
          >
            {x.label}
            {x.count !== undefined && <span className="crm-tab-count">{x.count}</span>}
          </button>
        ))}
      </div>
      <div id={`${baseId}-panel`} role="tabpanel" aria-labelledby={`${baseId}-tab-${tab}`}>
        {children(tab)}
      </div>
    </section>
  )
}

/** Проводка книги по позиции → запись для расчёта остатков. */
function itemEntry(docId: string, m: Movement): ItemEntry {
  return {
    recorderId: docId,
    qty: m.qty,
    amount: m.amount,
    drItemId: m.drItemId,
    drWarehouseId: m.drWarehouseId,
    crItemId: m.crItemId,
    crWarehouseId: m.crWarehouseId,
  }
}

/** «Было → движение → стало» по каждой позиции документа на момент его проведения. */
function StockMoves({ data, nameOf, lang }: { data: DocumentViewData; nameOf: NameOf; lang: Lang }) {
  const { org } = useCrm()
  const { doc } = data
  const v = CRM_LEDGER_TEXT[lang].view
  const { panel } = CRM_LEDGER_TEXT[lang]
  const moves = data.movements.filter((m) => m.drItemId !== null || m.crItemId !== null)
  const itemIds = [...new Set(moves.flatMap((m) => [m.drItemId, m.crItemId]).filter((x): x is string => x !== null))]
  const ready = doc.status === 'posted' && doc.postedAt !== null && moves.length > 0
  const { state, retry } = useLoad(ready ? ['docstock', org.id, doc.id, doc.version].join('|') : null, () =>
    fetchStockBefore(org.id, itemIds, doc.id, doc.postedAt as string),
  )
  if (doc.status !== 'posted') return <p className="crm-panel-body crm-muted">{v.stockNotPosted}</p>
  if (moves.length === 0) return <p className="crm-panel-body crm-muted">{v.stockNone}</p>
  if (state.status === 'loading') return <div className="crm-panel-body"><TableSkeleton rows={3} /></div>
  if (state.status === 'error') return <div className="crm-panel-body"><LoadErrorCard onRetry={retry} /></div>

  const rows = documentStock(state.data, moves.map((m) => itemEntry(doc.id, m)))
  const unitOf = new Map<string, string>()
  for (const l of data.lines) {
    const u = data.units.find((x) => x.id === l.unitId)
    if (l.itemId && u) unitOf.set(l.itemId, unitName(u, lang))
  }
  const manyWarehouses = new Set(rows.map((r) => r.warehouseId)).size > 1
  const qty = (q: string, itemId: string) => `${formatQty(q, lang)} ${unitOf.get(itemId) ?? ''}`.trim()
  const signed = (q: string) => (q.startsWith('-') ? q : `+${q}`)
  return (
    <>
      <div className="crm-table-wrap">
        <table className="crm-table crm-table--stack" aria-label={v.tabStock}>
          <thead>
            <tr>
              <th scope="col">{CRM_LEDGER_TEXT[lang].doc.colItem}</th>
              {manyWarehouses && <th scope="col">{CRM_LEDGER_TEXT[lang].doc.warehouse}</th>}
              <th scope="col" className="crm-num">{v.colWas}</th>
              <th scope="col" className="crm-num">{v.colMove}</th>
              <th scope="col" className="crm-num">{v.colNow}</th>
              <th scope="col" className="crm-num">{v.colUnitCost}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={`${r.itemId}|${r.warehouseId}`}>
                <td data-primary="true">{nameOf(r.itemId) ?? panel.missingRef}</td>
                {manyWarehouses && <td data-label={CRM_LEDGER_TEXT[lang].doc.warehouse}>{nameOf(r.warehouseId) ?? ''}</td>}
                <td className="crm-num" data-label={v.colWas}>
                  <div>{qty(r.beforeQty, r.itemId)}<div className="crm-muted">{formatMoney(r.beforeAmount, lang)}</div></div>
                </td>
                <td className={`crm-num ${r.moveQty.startsWith('-') ? 'crm-bad' : 'crm-ok'}`} data-label={v.colMove}>
                  <div>{signed(formatQty(r.moveQty, lang))}<div className="crm-muted">{formatMoney(r.moveAmount, lang)}</div></div>
                </td>
                <td className="crm-num" data-label={v.colNow}>
                  <div>{qty(r.afterQty, r.itemId)}<div className="crm-muted">{formatMoney(r.afterAmount, lang)}</div></div>
                </td>
                <td className="crm-num" data-label={v.colUnitCost}>{r.unitCost === null ? '' : formatMoney(r.unitCost, lang)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="crm-panel-foot crm-muted">{v.stockNote}</p>
    </>
  )
}

/** Кто и когда создал и провёл документ. Имена других участников закрыты правами: пишем «другой участник». */
function History({ doc, lang }: { doc: CrmDocument; lang: Lang }) {
  const { userId } = useCrm()
  const v = CRM_LEDGER_TEXT[lang].view
  const who = (id: string | null | undefined) => (id ? (id === userId ? v.byYou : v.byOther) : '')
  return (
    <dl className="crm-panel-body crm-facts">
      {doc.createdAt && (
        <Fact label={v.created}>{formatDateTime(doc.createdAt)}{doc.createdBy ? `, ${who(doc.createdBy)}` : ''}</Fact>
      )}
      {doc.postedAt && (
        <Fact label={v.posted}>{formatDateTime(doc.postedAt)}{doc.postedBy ? `, ${who(doc.postedBy)}` : ''}</Fact>
      )}
      <Fact label={v.version}><Mono>{doc.version}</Mono></Fact>
      {doc.movementsHash && <Fact label={v.movementsHash}><span className="crm-hash-full"><Mono>{doc.movementsHash}</Mono></span></Fact>}
    </dl>
  )
}

/** Цена хранится с четырьмя знаками: показываем два, а третий и четвёртый только если они есть. */
function formatPrice(price: string, lang: Lang): string {
  const tail = /\.\d{2}(\d*?)0*$/.exec(price)?.[1] ?? ''
  return `${formatMoney(price.replace(/(\.\d{2})\d*$/, '$1'), lang, { currency: false })}${tail}`
}
