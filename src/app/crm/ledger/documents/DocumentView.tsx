'use client'
// Просмотр документа текстом: проведённый, помеченный на удаление или без права правки.
// Проводки здесь не пересчитаны, а прочитаны из книги, и их хеш сверен с хешем документа.

import { useEffect, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import { setMarkedDeleted, unpostDocument } from '@/lib/crm/client/data'
import type { CrmDocument, CrmDocumentLine, CrmUnit } from '@/lib/crm/client/types'
import { crmAccess, useCrm } from '@/lib/crm/client/useCrm'
import { documentTotals, formatMoney, formatQty } from '@/lib/crm/money'
import { formatDateTime } from '@/lib/crm/period'
import type { Lang, Movement } from '@/lib/crm/types'
import { CRM_TEXT } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import { GhostButton, Mono, Notice, Panel, QuietButton } from '../../ui'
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
}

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

  return (
    <div className="crm-doc" data-panel={doc.status === 'posted' && panelOpen ? 'open' : 'closed'}>
      <div className="crm-stack">
        {access.writeLedger ? (
          <div className="crm-actions">
            {doc.status === 'posted' && (
              <GhostButton disabled={busy} onClick={() => run(() => unpostDocument(doc.id, doc.version), t.unposted)}>
                {busy ? t.working : t.unpost}
              </GhostButton>
            )}
            {doc.status === 'marked_deleted' && (
              <GhostButton disabled={busy} onClick={() => run(unmark, t.unmarked)}>
                {busy ? t.working : t.unmark}
              </GhostButton>
            )}
          </div>
        ) : (
          <p className="crm-muted">{t.readOnly}</p>
        )}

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

        {(itemLines.length > 0 || !isOpening) && (
          <ItemLines lines={itemLines} units={data.units} nameOf={nameOf} showVat={showVat} targetLine={targetLine} lang={lang}>
            {!isOpening && <DocTotals lines={lines} showVat={showVat} lang={lang} />}
          </ItemLines>
        )}
        {isOpening && (
          <AccountLines lines={accountLines} nameOf={nameOf} targetLine={targetLine} lang={lang}>
            <OpeningTotals lines={lines} lang={lang} />
          </AccountLines>
        )}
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
    <Panel title={t.goods}>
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
    </Panel>
  )
}

function AccountLines({ lines, nameOf, targetLine, lang, children }: LinesProps) {
  const { accounts } = useCrm()
  const { doc: t, panel } = CRM_LEDGER_TEXT[lang]
  const accountById = new Map(accounts.map((a) => [a.id, a]))
  return (
    <Panel title={t.accounts}>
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
    </Panel>
  )
}

/** Цена хранится с четырьмя знаками: показываем два, а третий и четвёртый только если они есть. */
function formatPrice(price: string, lang: Lang): string {
  const tail = /\.\d{2}(\d*?)0*$/.exec(price)?.[1] ?? ''
  return `${formatMoney(price.replace(/(\.\d{2})\d*$/, '$1'), lang, { currency: false })}${tail}`
}
