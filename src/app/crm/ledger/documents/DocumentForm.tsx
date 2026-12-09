'use client'
// Форма черновика: шапка, табличные части и живая панель проводок. Панель и сервер собирают
// проводки одним движком, поэтому до проведения видно ровно то, что запишется в книгу.

import Link from 'next/link'
import { useEffect, useMemo, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import { fetchValuation, postDocument, saveDraft, setMarkedDeleted } from '@/lib/crm/client/data'
import {
  badLineNumber, buildDraftLines, openingTotals, rowTotals, rowsFromLines,
  type AccountRow, type FormHeader, type FormValues, type ItemRow, type RowProblem,
} from '@/lib/crm/client/draft'
import { clearStash, readStash, stashKey, writeStash } from '@/lib/crm/client/formStash'
import type { CrmAccount, CrmDocument, CrmDocumentLine, CrmItem } from '@/lib/crm/client/types'
import { accountInfoMap, useCrm } from '@/lib/crm/client/useCrm'
import { useLoad } from '@/lib/crm/client/useLoad'
import { documentTotals, formatMoney } from '@/lib/crm/money'
import { isoToLocalInput, localInputToIso } from '@/lib/crm/period'
import { buildPostings } from '@/lib/crm/posting/buildPostings'
import { movementsHash, shortHash } from '@/lib/crm/posting/hash'
import type { CrmDocType, Lang, Movement, PostingResult, StockValuation, VatMode, VatRateCode } from '@/lib/crm/types'
import { CRM_TEXT, fill } from '@/lib/i18n/crm'
import { CRM_LEDGER_TEXT } from '@/lib/i18n/crmLedger'
import {
  CrossIcon, Field, GhostButton, IconButton, Notice, Panel, PostButton, QuietButton,
} from '../../ui'
import { accountName, unitName } from '../../names'
import PostingsPanel, { usePanelOpen, type PanelContent } from './PostingsPanel'
import { errorFlash, exceptionFlash, type DocRefs, type Flash } from './shared'

const RATES: readonly VatRateCode[] = ['vat16', 'vat0', 'novat']
const NO_STOCK: StockValuation = {}

// Не счётчик: строки переживают перезагрузку страницы, и номера с нуля совпали бы с прежними.
const nextKey = () => crypto.randomUUID()
const blankItem = (): ItemRow => ({ key: nextKey(), itemId: '', qty: '', price: '', vatRateCode: 'novat' })
const blankAccount = (): AccountRow => ({ key: nextKey(), accountId: '', side: 'dr', counterpartyId: '', amount: '' })

export default function DocumentForm({
  docType,
  source,
  template = null,
  refs,
  onAction,
  onDone,
  onReload,
}: {
  docType: CrmDocType
  /** null = новый документ */
  source: { doc: CrmDocument; lines: CrmDocumentLine[] } | null
  /** Копия: новый документ с шапкой и строками этого, дата сегодняшняя. Только при source = null. */
  template?: { doc: CrmDocument; lines: CrmDocumentLine[] } | null
  refs: DocRefs
  /** Началось новое действие: прежнее сообщение («проведён», «записан») больше не про него. */
  onAction?: () => void
  /** Документ в базе изменился: открыть его заново и показать сообщение. */
  onDone: (docId: string, flash: Flash) => void
  onReload: () => void
}) {
  const { lang } = useLanguage()
  const { userId, org, accounts } = useCrm()
  const { doc: t } = CRM_LEDGER_TEXT[lang]
  const isOpening = docType === 'opening_balance'
  const version = source?.doc.version ?? null

  const maps = useMemo(
    () => ({
      items: new Map(refs.items.map((i) => [i.id, i])),
      accounts: new Map(accounts.map((a) => [a.id, a])),
      names: new Map([...refs.items, ...refs.counterparties, ...refs.warehouses].map((r) => [r.id, r.name])),
      info: accountInfoMap(accounts),
    }),
    [refs, accounts],
  )
  // Незаписанные изменения: сравниваем то, что ушло бы в базу, а не нажатия клавиш.
  const printOf = (v: FormValues) =>
    fingerprint(v.header, buildDraftLines(docType, v.header.vatMode, v.itemRows, v.accountRows, maps, lang).lines)

  // Исходные значения и, если человек уходил с формы, его незаписанные изменения.
  // У копии своё хранилище: незаписанный новый документ того же вида не должен подменить образец
  const key = stashKey(userId, org.id, source?.doc.id ?? (template ? `copy:${template.doc.id}` : null), docType)
  const [initial] = useState(() => initialState(source, docType, refs, org.vatPayer, lang, source ? null : template))
  const [savedPrint] = useState(() => printOf(initial))
  const [stashed] = useState(() => readStash(key))
  const [restored, setRestored] = useState<'restored' | 'outdated' | null>(() => {
    if (stashed === null) return null
    // Запись удалась, только ответ потерялся: в документе уже ровно эти правки, терять нечего.
    if (source && printOf(stashed) === savedPrint) return null
    return stashed.version === version ? 'restored' : 'outdated'
  })
  const start: FormValues = restored === 'restored' && stashed ? stashed : initial
  const [header, setHeader] = useState(start.header)
  const [itemRows, setItemRows] = useState(start.itemRows)
  const [accountRows, setAccountRows] = useState(start.accountRows)
  // id будущего документа. С ним повтор после потерянного ответа не создаёт второй документ.
  const [formId, setFormId] = useState(() =>
    restored === 'restored' && stashed ? stashed.formId : crypto.randomUUID(),
  )
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [badKey, setBadKey] = useState<string | null>(null)
  const [notice, setNotice] = useState<Flash | null>(null)
  const [busy, setBusy] = useState<'save' | 'post' | 'mark' | null>(null)
  const [panelOpen, togglePanel] = usePanelOpen()

  const draft = useMemo(
    () => buildDraftLines(docType, header.vatMode, itemRows, accountRows, maps, lang),
    [docType, header.vatMode, itemRows, accountRows, maps, lang],
  )
  const dateIso = docDateIso(header.docDate, initial.header.docDate, source)

  const dirty = draft.problems.size > 0 || fingerprint(header, draft.lines) !== savedPrint

  // Переход внутри кабинета размонтирует форму без вопросов: сохраняем набранное в этой вкладке.
  // Пока идёт запись, хранилище не трогаем: после успеха его очищает finish().
  useEffect(() => {
    if (busy) return
    if (dirty) writeStash(key, { formId, version, header, itemRows, accountRows })
    else clearStash(key)
  }, [busy, dirty, key, formId, version, header, itemRows, accountRows])

  useEffect(() => {
    if (!dirty || busy) return
    const warn = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty, busy])

  // Остатки нужны только реализации: по ним считается себестоимость.
  const stockIds = docType === 'sale'
    ? [...new Set(draft.posting.flatMap((l) => (l.itemId ? [l.itemId] : [])))].sort()
    : []
  const docId = source?.doc.id ?? null
  const stockKey = stockIds.length > 0 ? ['stock', org.id, docId, ...stockIds].join('|') : null
  const stock = useLoad(stockKey, () => fetchValuation(org.id, stockIds, docId))
  const valuation =
    stockKey === null ? NO_STOCK : stock.state.status === 'ready' && !stock.refreshing ? stock.state.data : null

  const result = useMemo<PostingResult | null>(() => {
    if (valuation === null || draft.problems.size > 0 || draft.lines.length === 0) return null
    return buildPostings(
      {
        id: docId ?? 'new',
        docType,
        counterpartyId: isOpening ? null : header.counterpartyId || null,
        warehouseId: header.warehouseId || null,
        vatMode: header.vatMode,
      },
      draft.posting,
      { accounts: maps.info, valuation, orgVatPayer: org.vatPayer },
    )
  }, [
    valuation, draft, docId, docType, isOpening, header.counterpartyId, header.warehouseId, header.vatMode, maps,
    org.vatPayer,
  ])
  const hash = useMovementsHash(result?.ok ? result.movements : null)

  const panel: PanelContent =
    draft.problems.size > 0 ? { kind: 'fixRows' }
    : draft.lines.length === 0 ? { kind: 'empty' }
    : valuation === null
      ? stock.state.status === 'error' ? { kind: 'stockFailed', retry: stock.retry } : { kind: 'loadingStock' }
    : result === null ? { kind: 'empty' }
    : result.ok ? { kind: 'live', movements: result.movements, hash }
    : { kind: 'issues', issues: result.issues }

  const issueLines = new Set(result && !result.ok ? result.issues.map((i) => i.lineNo) : [])

  /** Действие удалось: незаписанных изменений больше нет, документ открывается заново. */
  const finish = (id: string, flash: Flash) => {
    clearStash(key)
    onDone(id, flash)
  }

  const begin = (action: 'save' | 'post' | 'mark') => {
    setBusy(action)
    setNotice(null)
    onAction?.()
  }

  /**
   * Записывает черновик. null = не записан, причина уже показана; 'left' = открывается документ,
   * который записала прошлая попытка.
   */
  const save = async (): Promise<{ id: string; version: number } | 'left' | null> => {
    setBadKey(null)
    if (dateIso === null) {
      setNotice({ tone: 'bad', text: t.dateInvalid })
      return null
    }
    if (draft.problems.size > 0) {
      setNotice({ tone: 'bad', text: CRM_LEDGER_TEXT[lang].panel.fixRows })
      return null
    }
    const write = (id: string, expectedVersion: number | null) =>
      saveDraft(
        org.id,
        id,
        expectedVersion,
        {
          docType,
          docDate: dateIso,
          counterpartyId: isOpening ? null : header.counterpartyId || null,
          warehouseId: header.warehouseId || null,
          vatMode: header.vatMode,
          comment: header.comment.trim() || null,
        },
        draft.lines,
      )
    try {
      let saved = await write(docId ?? formId, version)
      // Прошлая попытка всё-таки записалась, только ответ не дошёл. Документ никто не трогал:
      // продолжаем с ним. Если его уже изменили, не затираем чужую правку, а показываем документ.
      if (saved.result === 'exists' && saved.pristine) saved = await write(saved.id, saved.version)
      if (saved.result === 'saved') return { id: saved.id, version: saved.version }
      if (saved.result === 'exists') {
        finish(saved.id, { tone: 'warn', text: t.alreadySaved })
        return 'left'
      }
      setNotice(errorFlash('stale', lang))
    } catch (e) {
      const badLine = e instanceof Error ? badLineNumber(e.message) : null
      setBadKey(badLine === null ? null : draft.rowByLine.get(badLine) ?? null)
      const flash = exceptionFlash(e, lang)
      // У нового документа обновлять нечего, а повторить можно спокойно
      setNotice(!source && flash.error === 'network' ? { tone: 'bad', text: t.networkNew } : flash)
    }
    return null
  }

  const onSave = async () => {
    begin('save')
    const saved = await save()
    if (saved === 'left') return
    // При успехе кнопки остаются заняты: документ откроется заново уже с новой версией.
    if (saved) finish(saved.id, { tone: 'ok', text: t.saved })
    else setBusy(null)
  }

  const onPost = async () => {
    if (!result?.ok) {
      onAction?.()
      const why = panel.kind === 'issues' || panel.kind === 'live'
        ? t.fixIssues
        : CRM_LEDGER_TEXT[lang].panel[panel.kind]
      setNotice({ tone: 'warn', text: why })
      return
    }
    begin('post')
    const movements: readonly Movement[] = result.movements
    const savedNow = !source || dirty
    const target = savedNow ? await save() : { id: source.doc.id, version: source.doc.version }
    if (target === 'left') return
    if (!target) {
      setBusy(null)
      return
    }
    let flash: Flash
    let posted = false
    try {
      const outcome = await postDocument(target.id, target.version, await movementsHash(movements))
      if (outcome.ok) {
        posted = true
        flash = postedFlash(outcome, lang)
      } else {
        flash = errorFlash(outcome.error, lang)
      }
    } catch (e) {
      flash = exceptionFlash(e, lang)
    }
    if (posted || savedNow) {
      // Версия в базе уже другая, даже если провести не удалось: форму нужно открыть заново.
      finish(target.id, flash)
      return
    }
    setNotice(flash)
    setBusy(null)
    if (stockKey) stock.retry()
  }

  const onMark = async () => {
    if (!source) return
    begin('mark')
    try {
      const outcome = await setMarkedDeleted(org.id, source.doc.id, source.doc.version, true)
      if (outcome === 'ok') {
        finish(source.doc.id, { tone: 'ok', text: t.marked })
        return
      }
      setNotice(errorFlash('stale', lang))
    } catch (e) {
      setNotice(exceptionFlash(e, lang))
    }
    setBusy(null)
  }

  /** Отказаться от восстановленного: исходный документ или чистая новая форма. */
  const discard = () => {
    clearStash(key)
    setRestored(null)
    setNotice(null)
    setBadKey(null)
    setHeader(initial.header)
    setItemRows(initial.itemRows)
    setAccountRows(initial.accountRows)
    // Прежний id мог уже стать записанным документом: у новой формы свой
    setFormId(crypto.randomUUID())
  }

  const patchHeader = (patch: Partial<FormHeader>) => setHeader((h) => ({ ...h, ...patch }))
  const showVat = !isOpening && header.vatMode === 'excl'
  // Неплательщик НДС не выделяет. Поле остаётся только у старого черновика, чтобы исправить его.
  const vatChoice = !isOpening && (org.vatPayer || header.vatMode === 'excl')
  const common = CRM_TEXT[lang].common

  return (
    <div className="crm-doc" data-panel={panelOpen ? 'open' : 'closed'}>
      <div className="crm-stack">
        <div className="crm-actions">
          <PostButton onClick={onPost} disabled={busy !== null}>{busy === 'post' ? t.posting : t.post}</PostButton>
          <GhostButton onClick={onSave} disabled={busy !== null}>{busy === 'save' ? t.saving : t.save}</GhostButton>
          {source && (
            <QuietButton onClick={onMark} disabled={busy !== null || dirty}>
              {busy === 'mark' ? t.working : t.mark}
            </QuietButton>
          )}
          {dirty && <span className="crm-muted" role="status">{t.unsaved}</span>}
        </div>

        {restored && (
          <Notice
            tone={restored === 'outdated' ? 'warn' : 'neutral'}
            actions={restored === 'restored' && (
              <QuietButton onClick={discard} disabled={busy !== null}>{source ? t.discardEdits : t.startOver}</QuietButton>
            )}
          >
            {restored === 'restored' ? t.restored : t.outdatedEdits}
          </Notice>
        )}

        {notice && (
          <Notice
            tone={notice.tone}
            actions={notice.reload && source && (
              <QuietButton
                onClick={() => {
                  // Человек сам просит последнюю версию: правки к прежней больше не нужны
                  if (notice.error === 'stale') clearStash(key)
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

        <fieldset disabled={busy !== null} className="crm-stack" style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
          <Panel>
            <div className="crm-panel-body crm-form-grid crm-form-grid--wide">
              <Field label={t.date} error={dateIso === null ? t.dateInvalid : null}>
                {(control) => (
                  <input
                    {...control}
                    type="datetime-local"
                    value={header.docDate}
                    onChange={(e) => patchHeader({ docDate: e.target.value })}
                    className="crm-input"
                  />
                )}
              </Field>
              {!isOpening && (
                <Field label={docType === 'sale' ? t.buyer : t.supplier}>
                  {(control) => (
                    <select
                      {...control}
                      value={header.counterpartyId}
                      onChange={(e) => patchHeader({ counterpartyId: e.target.value })}
                      className="crm-input"
                    >
                      <option value="">{common.choose}</option>
                      {refs.counterparties.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                </Field>
              )}
              <Field label={t.warehouse}>
                {(control) => (
                  <select
                    {...control}
                    value={header.warehouseId}
                    onChange={(e) => patchHeader({ warehouseId: e.target.value })}
                    className="crm-input"
                  >
                    <option value="">{common.choose}</option>
                    {refs.warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                )}
              </Field>
              {vatChoice && (
                <Field label={t.vatMode}>
                  {(control) => (
                    <select
                      {...control}
                      value={header.vatMode}
                      onChange={(e) => patchHeader({ vatMode: e.target.value as VatMode })}
                      className="crm-input"
                    >
                      {(['excl', 'none'] as const).map((m) => <option key={m} value={m}>{t.vatModes[m]}</option>)}
                    </select>
                  )}
                </Field>
              )}
              <Field label={t.comment} className="crm-full">
                {(control) => (
                  <input
                    {...control}
                    value={header.comment}
                    onChange={(e) => patchHeader({ comment: e.target.value })}
                    autoComplete="off"
                    className="crm-input"
                  />
                )}
              </Field>
            </div>
          </Panel>

          <ItemRows
            rows={itemRows}
            refs={refs}
            items={maps.items}
            draft={draft}
            issueLines={issueLines}
            badKey={badKey}
            focusKey={focusKey}
            showVat={showVat}
            lang={lang}
            onChange={setItemRows}
            onAdd={() => {
              const row = blankItem()
              setFocusKey(row.key)
              setItemRows((rows) => [...rows, row])
            }}
          >
            {!isOpening && <DocTotals lines={draft.lines} showVat={showVat} lang={lang} />}
          </ItemRows>

          {isOpening && (
            <AccountRows
              rows={accountRows}
              refs={refs}
              accounts={accounts}
              accountById={maps.accounts}
              draft={draft}
              issueLines={issueLines}
              badKey={badKey}
              focusKey={focusKey}
              lang={lang}
              onChange={setAccountRows}
              onAdd={() => {
                const row = blankAccount()
                setFocusKey(row.key)
                setAccountRows((rows) => [...rows, row])
              }}
            >
              <OpeningTotals lines={draft.lines} lang={lang} />
            </AccountRows>
          )}
        </fieldset>
      </div>

      <PostingsPanel
        content={panel}
        nameOf={(id) => maps.names.get(id)}
        open={panelOpen}
        onToggle={togglePanel}
        lang={lang}
      />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Состояние формы

function initialState(
  source: { doc: CrmDocument; lines: CrmDocumentLine[] } | null,
  docType: CrmDocType,
  refs: DocRefs,
  vatPayer: boolean,
  lang: Lang,
  template: { doc: CrmDocument; lines: CrmDocumentLine[] } | null = null,
): FormValues {
  const isOpening = docType === 'opening_balance'
  if (!source && template) {
    const copy = initialState(template, docType, refs, vatPayer, lang)
    return { ...copy, header: { ...copy.header, docDate: isoToLocalInput(new Date().toISOString()) } }
  }
  if (!source) {
    return {
      header: {
        docDate: isoToLocalInput(new Date().toISOString()),
        counterpartyId: '',
        warehouseId: refs.warehouses.find((w) => w.isDefault)?.id ?? refs.warehouses[0]?.id ?? '',
        vatMode: isOpening || !vatPayer ? 'none' : 'excl',
        comment: '',
      },
      itemRows: [blankItem()],
      accountRows: isOpening ? [blankAccount()] : [],
    }
  }
  const { doc, lines } = source
  const rows = rowsFromLines(lines, lang)
  return {
    header: {
      docDate: isoToLocalInput(doc.docDate),
      counterpartyId: doc.counterpartyId ?? '',
      warehouseId: doc.warehouseId ?? '',
      vatMode: isOpening ? 'none' : doc.vatMode,
      comment: doc.comment ?? '',
    },
    itemRows: rows.itemRows.length > 0 ? rows.itemRows : [blankItem()],
    accountRows: rows.accountRows.length > 0 || !isOpening ? rows.accountRows : [blankAccount()],
  }
}

/** null = дата не введена. Нетронутая дата уходит как была: в поле нет секунд. */
function docDateIso(
  value: string,
  initialValue: string,
  source: { doc: CrmDocument } | null,
): string | null {
  if (source && value === initialValue) return source.doc.docDate
  try {
    return localInputToIso(value)
  } catch {
    return null
  }
}

const fingerprint = (header: FormHeader, lines: readonly CrmDocumentLine[]) => JSON.stringify([header, lines])

function postedFlash(
  outcome: { result: 'posted' | 'unchanged'; movementsHash: string; matchesClient: boolean | null },
  lang: Lang,
): Flash {
  const t = CRM_LEDGER_TEXT[lang].doc
  const hash = shortHash(outcome.movementsHash)
  const head = outcome.result === 'posted' ? t.posted : t.unchanged
  return outcome.matchesClient === false
    ? { tone: 'warn', text: `${head} ${fill(t.hashDiffers, { hash })}` }
    : { tone: 'ok', text: `${head} ${fill(t.hashMatches, { hash })}` }
}

/** Хеш считается асинхронно; пока он не для этих движений, его нет. */
function useMovementsHash(movements: readonly Movement[] | null): string | null {
  const [computed, setComputed] = useState<{ movements: readonly Movement[]; hash: string } | null>(null)
  useEffect(() => {
    if (!movements) return
    let alive = true
    void movementsHash(movements).then((hash) => {
      if (alive) setComputed({ movements, hash })
    })
    return () => {
      alive = false
    }
  }, [movements])
  return movements !== null && computed?.movements === movements ? computed.hash : null
}

// ---------------------------------------------------------------------------
// Табличные части

type Draft = ReturnType<typeof buildDraftLines>

interface RowsProps<R> {
  rows: readonly R[]
  refs: DocRefs
  draft: Draft
  issueLines: ReadonlySet<number | null>
  /** строка, которую не приняла база */
  badKey: string | null
  /** новая строка: фокус сразу в первом поле */
  focusKey: string | null
  lang: Lang
  onChange: (update: (rows: R[]) => R[]) => void
  onAdd: () => void
  children?: React.ReactNode
}

function ItemRows({
  rows, refs, items, draft, issueLines, badKey, focusKey, showVat, lang, onChange, onAdd, children,
}: RowsProps<ItemRow> & { items: ReadonlyMap<string, CrmItem>; showVat: boolean }) {
  const { doc: t, panel } = CRM_LEDGER_TEXT[lang]
  const rates = CRM_TEXT[lang].items.rates
  const unitById = new Map(refs.units.map((u) => [u.id, u]))
  const stocked = refs.items.filter((i) => i.kind !== 'service')
  const patch = (key: string, change: Partial<ItemRow>) =>
    onChange((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)))

  return (
    <Panel title={t.goods} aside={<QuietButton onClick={onAdd}>{t.addRow}</QuietButton>}>
      {stocked.length === 0 && (
        <p className="crm-panel-body crm-muted">
          {t.noItems} <Link href="/crm/refs/items" className="crm-link">{t.noItemsLink}</Link>
        </p>
      )}
      <div className="crm-table-wrap">
        <table role="table" aria-label={t.goods} className="crm-table crm-table--stack crm-edit">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">{t.colNo}</th>
              <th role="columnheader" scope="col">{t.colItem}</th>
              <th role="columnheader" scope="col" className="crm-num">{t.colQty}</th>
              <th role="columnheader" scope="col">{t.colUnit}</th>
              <th role="columnheader" scope="col" className="crm-num">{t.colPrice}</th>
              {showVat && <th role="columnheader" scope="col">{t.colVatRate}</th>}
              <th role="columnheader" scope="col" className="crm-num">{t.colAmount}</th>
              <th role="columnheader" scope="col"><span className="sr-only">{t.colActions}</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((r, index) => {
              const problems = draft.problems.get(r.key) ?? []
              const lineNo = draft.lineByRow.get(r.key)
              const n = lineNo ?? index + 1
              const item = items.get(r.itemId)
              const unit = item?.unitId ? unitById.get(item.unitId) : undefined
              const totals = rowTotals({ ...r, vatRateCode: showVat ? r.vatRateCode : 'novat' }, lang)
              const name = (label: string) => `${label}, ${fill(panel.line, { n })}`
              return (
                <tr key={r.key} role="row" data-selected={badKey === r.key ? 'true' : undefined}>
                  <td role="cell" data-label={t.colNo} className="crm-readout">
                    <RowNumber n={n} bad={(lineNo !== undefined && issueLines.has(lineNo)) || badKey === r.key} />
                  </td>
                  <td role="cell" data-label={t.colItem} className="crm-w-item">
                    <select
                      aria-label={name(t.colItem)}
                      aria-invalid={problems.includes('item') || undefined}
                      autoFocus={focusKey === r.key}
                      value={r.itemId}
                      onChange={(e) => {
                        const next = items.get(e.target.value)
                        patch(r.key, { itemId: e.target.value, ...(next ? { vatRateCode: next.vatRateCode } : {}) })
                      }}
                      className="crm-input"
                    >
                      <option value="">{CRM_TEXT[lang].common.choose}</option>
                      {(item?.kind === 'service' ? [item, ...stocked] : stocked).map((i) => (
                        <option key={i.id} value={i.id}>{i.name}</option>
                      ))}
                    </select>
                    <Problem show={problems.includes('item')} kind="item" lang={lang} />
                  </td>
                  <td role="cell" data-label={t.colQty} className="crm-w-num">
                    <NumberInput
                      label={name(t.colQty)}
                      value={r.qty}
                      invalid={problems.includes('qty')}
                      onChange={(qty) => patch(r.key, { qty })}
                    />
                    <Problem show={problems.includes('qty')} kind="qty" lang={lang} />
                  </td>
                  <td role="cell" data-label={t.colUnit} className="crm-readout">{unit ? unitName(unit, lang) : ''}</td>
                  <td role="cell" data-label={t.colPrice} className="crm-w-num">
                    <NumberInput
                      label={name(t.colPrice)}
                      value={r.price}
                      invalid={problems.includes('price')}
                      onChange={(price) => patch(r.key, { price })}
                    />
                    <Problem show={problems.includes('price')} kind="price" lang={lang} />
                  </td>
                  {showVat && (
                    <td role="cell" data-label={t.colVatRate} className="crm-w-rate">
                      <select
                        aria-label={name(t.colVatRate)}
                        value={r.vatRateCode}
                        onChange={(e) => patch(r.key, { vatRateCode: e.target.value as VatRateCode })}
                        className="crm-input"
                      >
                        {RATES.map((code) => <option key={code} value={code}>{rates[code]}</option>)}
                      </select>
                    </td>
                  )}
                  <td
                    role="cell"
                    data-label={t.colAmount}
                    className={`crm-num crm-readout ${showVat ? 'crm-readout--two' : ''}`}
                  >
                    {totals && (
                      <div>
                        {formatMoney(totals.amount, lang, { currency: false })}
                        {showVat && (
                          <div className="crm-muted">
                            {fill(t.withVat, { sum: formatMoney(documentTotals([totals]).total, lang, { currency: false }) })}
                          </div>
                        )}
                      </div>
                    )}
                  </td>
                  <td role="cell" data-label="" className="crm-w-act">
                    <IconButton
                      label={fill(t.removeRow, { n })}
                      onClick={() => onChange((all) => all.filter((x) => x.key !== r.key))}
                    >
                      <CrossIcon />
                    </IconButton>
                  </td>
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

function AccountRows({
  rows, refs, accounts, accountById, draft, issueLines, badKey, focusKey, lang, onChange, onAdd, children,
}: RowsProps<AccountRow> & { accounts: readonly CrmAccount[]; accountById: ReadonlyMap<string, CrmAccount> }) {
  const { doc: t, panel } = CRM_LEDGER_TEXT[lang]
  const common = CRM_TEXT[lang].common
  // Запасы вводятся товарами, 0000 правило ставит само
  const selectable = accounts.filter((a) => !a.isQuantitative && !a.isTechnical)
  const patch = (key: string, change: Partial<AccountRow>) =>
    onChange((all) => all.map((r) => (r.key === key ? { ...r, ...change } : r)))

  return (
    <Panel title={t.accounts} aside={<QuietButton onClick={onAdd}>{t.addRow}</QuietButton>}>
      <p className="crm-panel-body crm-muted">{t.accountsHint}</p>
      <div className="crm-table-wrap">
        <table role="table" aria-label={t.accounts} className="crm-table crm-table--stack crm-edit">
          <thead role="rowgroup">
            <tr role="row">
              <th role="columnheader" scope="col">{t.colNo}</th>
              <th role="columnheader" scope="col">{t.colAccount}</th>
              <th role="columnheader" scope="col">{t.colSide}</th>
              <th role="columnheader" scope="col">{t.colCounterparty}</th>
              <th role="columnheader" scope="col" className="crm-num">{t.colAmount}</th>
              <th role="columnheader" scope="col"><span className="sr-only">{t.colActions}</span></th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((r, index) => {
              const problems = draft.problems.get(r.key) ?? []
              const lineNo = draft.lineByRow.get(r.key)
              const n = lineNo ?? index + 1
              const account = accountById.get(r.accountId)
              const needsCounterparty = account?.subconto.includes('counterparty') ?? false
              const name = (label: string) => `${label}, ${fill(panel.line, { n })}`
              return (
                <tr key={r.key} role="row" data-selected={badKey === r.key ? 'true' : undefined}>
                  <td role="cell" data-label={t.colNo} className="crm-readout">
                    <RowNumber n={n} bad={(lineNo !== undefined && issueLines.has(lineNo)) || badKey === r.key} />
                  </td>
                  <td role="cell" data-label={t.colAccount} className="crm-w-item">
                    <select
                      aria-label={name(t.colAccount)}
                      aria-invalid={problems.includes('account') || undefined}
                      autoFocus={focusKey === r.key}
                      value={r.accountId}
                      onChange={(e) => {
                        const next = accountById.get(e.target.value)
                        // Пассивный счёт обычно с кредитовым остатком, активный с дебетовым
                        patch(r.key, {
                          accountId: e.target.value,
                          ...(next && next.kind !== 'AP' ? { side: next.kind === 'P' ? 'cr' : 'dr' } : {}),
                        })
                      }}
                      className="crm-input"
                    >
                      <option value="">{common.choose}</option>
                      {selectable.map((a) => (
                        <option key={a.id} value={a.id}>{a.code} {accountName(a, lang)}</option>
                      ))}
                    </select>
                    <Problem show={problems.includes('account')} kind="account" lang={lang} />
                  </td>
                  <td role="cell" data-label={t.colSide} className="crm-w-side">
                    <select
                      aria-label={name(t.colSide)}
                      value={r.side}
                      onChange={(e) => patch(r.key, { side: e.target.value as 'dr' | 'cr' })}
                      className="crm-input"
                    >
                      <option value="dr">{t.sideDr}</option>
                      <option value="cr">{t.sideCr}</option>
                    </select>
                  </td>
                  <td role="cell" data-label={t.colCounterparty} className="crm-w-item">
                    {needsCounterparty && (
                      <select
                        aria-label={name(t.colCounterparty)}
                        value={r.counterpartyId}
                        onChange={(e) => patch(r.key, { counterpartyId: e.target.value })}
                        className="crm-input"
                      >
                        <option value="">{common.choose}</option>
                        {refs.counterparties.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                      </select>
                    )}
                  </td>
                  <td role="cell" data-label={t.colAmount} className="crm-w-num">
                    <NumberInput
                      label={name(t.colAmount)}
                      value={r.amount}
                      invalid={problems.includes('amount')}
                      onChange={(amount) => patch(r.key, { amount })}
                    />
                    <Problem show={problems.includes('amount')} kind="amount" lang={lang} />
                  </td>
                  <td role="cell" data-label="" className="crm-w-act">
                    <IconButton
                      label={fill(t.removeRow, { n })}
                      onClick={() => onChange((all) => all.filter((x) => x.key !== r.key))}
                    >
                      <CrossIcon />
                    </IconButton>
                  </td>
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

function RowNumber({ n, bad }: { n: number; bad: boolean }) {
  return <span className={`crm-mono ${bad ? 'crm-bad crm-strong' : 'crm-muted'}`}>{n}</span>
}

function NumberInput({
  label, value, invalid, onChange,
}: { label: string; value: string; invalid: boolean; onChange: (v: string) => void }) {
  return (
    <input
      aria-label={label}
      aria-invalid={invalid || undefined}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      inputMode="decimal"
      autoComplete="off"
      spellCheck={false}
      className="crm-input crm-num"
    />
  )
}

function Problem({ show, kind, lang }: { show: boolean; kind: RowProblem; lang: Lang }) {
  return show ? <span className="crm-error">{CRM_LEDGER_TEXT[lang].doc.problems[kind]}</span> : null
}

export function DocTotals({
  lines, showVat, lang,
}: { lines: readonly Pick<CrmDocumentLine, 'amount' | 'vatAmount'>[]; showVat: boolean; lang: Lang }) {
  const t = CRM_LEDGER_TEXT[lang].doc
  const totals = documentTotals(lines)
  return (
    <div className="crm-totals">
      {showVat && <div><span className="crm-muted">{t.net}</span> <span className="crm-text crm-num">{formatMoney(totals.amount, lang)}</span></div>}
      {showVat && <div><span className="crm-muted">{t.vat}</span> <span className="crm-text crm-num">{formatMoney(totals.vatAmount, lang)}</span></div>}
      <div><span className="crm-muted">{t.total}</span> <span className="crm-text crm-strong crm-num">{formatMoney(totals.total, lang)}</span></div>
    </div>
  )
}

export function OpeningTotals({
  lines, lang,
}: { lines: readonly Pick<CrmDocumentLine, 'itemId' | 'side' | 'amount'>[]; lang: Lang }) {
  const t = CRM_LEDGER_TEXT[lang].doc
  const totals = openingTotals(lines)
  return (
    <div className="crm-totals">
      <div><span className="crm-muted">{t.sumDr}</span> <span className="crm-text crm-strong crm-num">{formatMoney(totals.dr, lang)}</span></div>
      <div><span className="crm-muted">{t.sumCr}</span> <span className="crm-text crm-strong crm-num">{formatMoney(totals.cr, lang)}</span></div>
    </div>
  )
}
