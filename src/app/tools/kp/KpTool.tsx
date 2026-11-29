'use client'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import Link from 'next/link'
import BrandWordmark from '@/components/BrandWordmark'
import KkReviewNotice from '@/components/KkReviewNotice'
import { track } from '@vercel/analytics'
import { generateKP } from '@/lib/generateKP'
import { KK_DOC_UNDER_REVIEW, type KpLang } from '@/lib/kpI18n'
import { useLanguage } from '@/components/LanguageProvider'
import { formatTenge, isToolLocalized, toolGuidePath, toolLinkPath, toolsIndexPath, TOOL_CHROME, type ToolLang } from '@/lib/tools-i18n'
import ToolLangSwitch from '@/lib/tools-i18n/ToolLangSwitch'
import ToolCta from '@/lib/tools-i18n/ToolCta'
import ToolAfterDocCard from '@/lib/tools-i18n/ToolAfterDocCard'
import ToolNextDocCard from '@/lib/tools-i18n/ToolNextDocCard'
import { consumeHandoff, mergeHandoff } from '@/lib/tools-i18n/docHandoff'
import { useToolSession } from '@/lib/tools-i18n/useToolSession'
import { logToolEvent } from '@/lib/tools-i18n/toolEvents'
import { useToolLimitEvent, useToolView } from '@/lib/tools-i18n/useToolEvents'
import { anonymousDocsTrialHref, signedInToolHref, upgradeForDocsHref } from '@/lib/tools-i18n/signedInDestination'
import { markDocsTrialIntent } from '@/lib/plans/docsTrial'
import { PLAN_PRICES } from '@/lib/plans/pricing'
import BinNameField from '@/lib/tools-i18n/BinNameField'
import { MorePanel, MoreToggle, useMoreFields } from '@/lib/tools-i18n/ToolMoreFields'
import RequisitesNote from '@/lib/tools-i18n/RequisitesNote'
import { hasAnyValue, moreHint } from '@/lib/tools-i18n/moreFields'
import { applyRequisites, loadRequisites, pickRequisites, type RequisiteKey } from '@/lib/tools-i18n/requisites'
import { useRequisites } from '@/lib/tools-i18n/useRequisites'
import { kpDict } from './dict'
import { UNIT_LABELS, unitAria } from '@/lib/tools-i18n/units'
import { kpLines, kpRowProblem, kpTotal, kpVatIncluded, localIsoDate, ruDate, KP_UNITS, KP_DEFAULT_UNIT, type KpRow } from './calc'
import DecimalField from '@/components/DecimalField'
import { formatTengeExact, PRICE_DECIMALS, PRICE_MAX, QTY_DECIMALS, QTY_MAX, rowCell, rowNumber } from '@/lib/tools-i18n/rowNumbers'

// Бесплатный генератор коммерческого предложения — близнец /tools/avr:
// черновик в localStorage, рендер — продуктовым generateKP (окно с кнопкой
// «Скачать PDF»). Банк в КП намеренно не спрашиваем: предложение обычно уходит
// без платёжных реквизитов, а для оплаты есть генератор счёта.
//
// Лимит — 3 КП на IP в квартал, считает СЕРВЕР (/api/tools/kp/quota, решение
// основателя 14.10.2026; раньше было 3 в день в localStorage, который
// очищается одной кнопкой). Название своей компании и клиента по БИН/ИИН —
// по кнопке «Найти» (BinNameField → /api/tools/name-lookup): кэш реестров,
// затем живой реестр, 3 раза в квартал на каждое из двух полей.
//
// Один компонент на /tools/kp, /tools/kk/kp и /tools/en/kp: язык интерфейса
// приходит пропсом из page.tsx (из адреса). КП - единственный документ, у
// которого есть выбор языка бланка ru/kk/en (решение основателя 25.10.2026,
// словарь в src/lib/kpI18n.ts); по умолчанию - язык страницы. Счёт, АВР и
// накладная остаются русскими, см. docs/tools-i18n-pattern.md.
// Гайд «Счёт, АВР, накладная и КП»: ru и kk есть, английского нет (en → русский).
const GUIDE_SLUG = 'dokumenty-ip-kazakhstan'
const DEFAULT_LIMIT = 3
const DRAFT_KEY = 'tool-kp-draft'

type Quota = { remaining: number; limit: number; resetsAt: string }

type Form = {
  companyName: string; binIin: string; address: string; director: string; phone: string; email: string
  clientName: string
  clientBin: string
  clientAddress: string; clientPhone: string; clientEmail: string
  number: string; date: string; validUntil: string; note: string
  vatType: 'no_vat' | 'vat_16' | 'vat_0'
  rows: KpRow[]
}

// Реквизиты поставщика, общие для четырёх инструментов (requisites.ts).
const REQ_KEYS: readonly RequisiteKey[] = ['binIin', 'companyName', 'address', 'director', 'phone', 'email']

// Дата пустая до монтирования: «сегодня» на сервере (UTC) и у посетителя
// (Алматы, UTC+5) до пяти утра — разные дни, и поле расходилось бы при
// гидрации. Ставим её в эффекте по часам посетителя.
const EMPTY: Form = {
  companyName: '', binIin: '', address: '', director: '', phone: '', email: '',
  clientName: '', clientBin: '', clientAddress: '', clientPhone: '', clientEmail: '',
  number: '1', date: '', validUntil: '', note: '',
  vatType: 'no_vat',
  rows: [{ name: '', qty: '1', unit: KP_DEFAULT_UNIT, price: '' }],
}

function parseQuota(data: unknown): Quota | null {
  const d = data as Partial<Quota> | null
  if (!d || typeof d.remaining !== 'number' || typeof d.resetsAt !== 'string') return null
  return { remaining: d.remaining, limit: typeof d.limit === 'number' ? d.limit : DEFAULT_LIMIT, resetsAt: d.resetsAt }
}

const digits = (s: string) => s.replace(/\D/g, '')

// children — серверный блок «Образец» (KpSample): его рендерит page.tsx, а
// здесь он просто встаёт под формой, перед вопросами.
export default function KpTool({ lang, children }: { lang: ToolLang; children?: ReactNode }) {
  const t = kpDict[lang]
  const chrome = TOOL_CHROME[lang]
  // Вошедшему блок лимита ведёт в кабинет, а не на /login (15.10.2026).
  const { signedIn, docAccess } = useToolSession({ withDocAccess: true })
  // Вошедший без Про: в кабинете этого документа у него нет, поэтому в блоке лимита сразу оплата Про (29.11.2026).
  const limitUpgrade = signedIn && !docAccess
  const { setLang } = useLanguage()
  const [f, setF] = useState<Form>(EMPTY)
  const [ready, setReady] = useState(false)
  const { hasSaved, noteApplied, clear: clearSaved } = useRequisites({
    tool: 'kp', lang, ready, picked: pickRequisites(f, REQ_KEYS),
  })
  // null — квота ещё не пришла (или сервер не ответил): подсказку не рисуем,
  // а кнопка всё равно спросит сервер при нажатии.
  const [quota, setQuota] = useState<Quota | null>(null)
  const [generating, setGenerating] = useState(false)
  // Документ уже создан в этой вкладке: после него показываем приглашение в кабинет (ToolAfterDocCard).
  const [docMade, setDocMade] = useState(false)
  // Язык печатного документа: по умолчанию язык страницы, в черновик не пишем -
  // иначе русская страница наследовала бы выбор, сделанный на английской.
  const [docLang, setDocLang] = useState<KpLang>(lang)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetch('/api/tools/kp/quota', { cache: 'no-store' })
      .then(res => (res.ok ? res.json() : null))
      .then(data => { if (!cancelled) setQuota(parseQuota(data)) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    const today = localIsoDate()
    let next: Form = { ...EMPTY, date: today }
    try {
      const draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
      if (draft && typeof draft === 'object' && Array.isArray(draft.rows)) {
        next = { ...EMPTY, ...draft }
        // Реквизиты и позиции из черновика берём, а вчерашнюю дату — нет:
        // новое КП датируется сегодняшним днём, просроченный срок сбрасываем.
        if (!next.date || next.date < today) next.date = today
        if (next.validUntil && next.validUntil < next.date) next.validUntil = ''
      }
    } catch {}
    // Запомненные реквизиты ложатся только в ПУСТЫЕ поля (черновик главнее).
    const withSaved = applyRequisites(next, loadRequisites(), REQ_KEYS)
    // eslint-disable-next-line react-hooks/set-state-in-effect
    // Перенос из другого документа («Составить ...» после документа, docHandoff.ts) главнее черновика.
    setF(mergeHandoff(withSaved.form, consumeHandoff('kp')).form)
    noteApplied(withSaved.applied.length)
    setReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!ready) return
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(f)) } catch {}
  }, [f, ready])

  const set = (patch: Partial<Form>) => setF(prev => ({ ...prev, ...patch }))
  // Согласие на рассылку для email поставщика — галочка стоит по умолчанию
  // (решение основателя 14.10.2026); снять можно здесь и по ссылке
  // «Отписаться» в любом письме (политика конфиденциальности, раздел целей).
  const [marketingConsent, setMarketingConsent] = useState(true)

  const setRow = (i: number, patch: Partial<KpRow>) =>
    setF(prev => ({ ...prev, rows: prev.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))

  // Итог считается ровно по тем строкам, что попадут в документ (calc.ts).
  const total = useMemo(() => kpTotal(f.rows), [f.rows])

  // «Дополнительно» (только на телефоне): раскрыты сами, если там уже есть значение.
  const supplierMore = useMoreFields({ tool: 'kp', lang, forceOpen: hasAnyValue([f.phone, f.director, f.address, f.email]) })
  const clientMore = useMoreFields({ tool: 'kp', lang, forceOpen: hasAnyValue([f.clientAddress, f.clientPhone, f.clientEmail]) })
  const docMore = useMoreFields({
    tool: 'kp', lang,
    forceOpen: !['', '1'].includes(f.number.trim()) || hasAnyValue([f.validUntil, f.note]),
  })
  const resetSupplier = () => setF(prev => ({ ...prev, binIin: '', companyName: '', address: '', director: '', phone: '', email: '' }))

  const limitReached = quota !== null && quota.remaining <= 0
  useToolView('kp', lang)
  useToolLimitEvent('kp', lang, limitReached)

  const validate = (): string => {
    if (!f.companyName.trim()) return t.errCompany
    if (digits(f.binIin).length !== 12) return t.errBin
    if (f.clientBin && digits(f.clientBin).length !== 12) return t.errClientBin
    if (!f.clientName.trim()) return t.errClient
    const rowProblem = kpRowProblem(f.rows)
    if (rowProblem?.kind === 'noRows') return t.errNoRows
    if (rowProblem?.kind === 'rowName') return t.errRowName(rowProblem.n)
    if (rowProblem?.kind === 'rowQty') return t.errRowQty(rowProblem.n)
    if (total <= 0) return t.errTotal
    return ''
  }

  const generate = async () => {
    if (limitReached || generating) return
    const problem = validate()
    setError(problem)
    if (problem) return
    // Окно — синхронно в клике, иначе его съест блокировщик всплывающих окон.
    const win = window.open('', '_blank')
    if (!win) {
      // Окно не открылось — КП никто не увидит, попытку не списываем (как в
      // /tools/nakladnaya). Без этой проверки generateKP пробовал открыть окно
      // ещё раз уже вне клика, его тоже блокировали, а счётчик рос.
      setError(t.errPopup)
      track('tool_kp_popup_blocked', { lang })
      return
    }
    setGenerating(true)
    // Заглушку закрываем (document.close): иначе поток документа остаётся
    // открытым, и generateKP дописал бы КП ПОСЛЕ «…» — заглушка попала бы
    // в начало КП и в PDF. После close следующий write начинает документ заново.
    try {
      win.document.write('<!doctype html><meta charset="utf-8"><p style="font:14px system-ui,sans-serif;padding:24px;color:#555">…</p>')
      win.document.close()
    } catch {}
    // Списываем КП на сервере ДО генерации: лимит 3 в квартал на IP держит
    // только сервер. Отказ — закрываем пустое окно и показываем карточку лимита.
    let claimed: Quota | null = null
    let status = 0
    try {
      const res = await fetch('/api/tools/kp/quota', { method: 'POST', cache: 'no-store' })
      status = res.status
      const data = await res.json().catch(() => null)
      if (res.ok) claimed = parseQuota(data)
      else if (res.status === 429) setQuota(parseQuota(data) ?? { remaining: 0, limit: DEFAULT_LIMIT, resetsAt: quota?.resetsAt ?? '' })
    } catch {}
    if (!claimed) {
      try { win.close() } catch {}
      setGenerating(false)
      if (status === 429) {
        track('tool_kp_limit', { lang })
      } else {
        setError(t.errUnavailable)
      }
      return
    }
    setQuota(claimed)
    track('tool_kp_generate', { lang, vat: f.vatType, doc: docLang })
    try {
      await generateKP({
        lang: docLang,
        showWatermark: true,
        number: f.number.trim() || '1',
        date: ruDate(f.date || localIsoDate()),
        validUntil: f.validUntil ? ruDate(f.validUntil) : undefined,
        clientName: f.clientName.trim(),
        clientBin: digits(f.clientBin) || undefined,
      clientAddress: f.clientAddress.trim() || undefined,
      clientPhone: f.clientPhone.trim() || undefined,
      clientEmail: f.clientEmail.trim() || undefined,
        note: f.note.trim() || undefined,
        services: kpLines(f.rows),
        total,
        vatType: f.vatType,
        profile: {
          company_name: f.companyName.trim(),
          bin_iin: digits(f.binIin),
          address: f.address.trim(),
          phone: f.phone.trim() || undefined,
          email: f.email.trim() || undefined,
          director_name: f.director.trim() || undefined,
        },
      }, win)
      logToolEvent('doc', 'kp', { lang })
      setDocMade(true)
      // Email поставщика — в базу контактов только с согласием. Email
      // покупателя не сохраняется никогда. Ошибка записи КП не ломает.
      const email = f.email.trim()
      if (marketingConsent && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        fetch('/api/tools/lead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: 'kp', contact: email }),
        }).then(r => { if (r.ok) logToolEvent('lead', 'kp', { lang }) }).catch(() => {})
      }
    } finally {
      setGenerating(false)
    }
    if (claimed.remaining <= 0) track('tool_kp_limit', { lang })
  }

  const input = 'w-full min-w-0 rounded-xl px-3 py-2.5 text-sm outline-none'
  // WebkitTextFillColor обязателен: глобальное `input, select { -webkit-text-fill-color: #111827 }`
  // (globals.css) перебивает `color` в Chrome/Safari, и в тёмной теме ОС
  // набранный текст рисовался почти чёрным по тёмному фону — как у /tools/nalogi.
  const inputStyle = { background: 'var(--nav-surface-glass)', border: '1px solid var(--nav-border)', color: 'var(--nav-text-primary)', WebkitTextFillColor: 'var(--nav-text-primary)' } as const
  const label = 'text-[11px] font-semibold uppercase tracking-wide block mb-1 sm:mb-1.5'
  const labelStyle = { color: 'var(--nav-text-muted)' } as const
  const hintStyle = { color: 'var(--nav-text-muted)' } as const
  // Ссылка «Выставить счёт»: toolLinkPath ведёт на языковую версию schet
  // (переведён 14.10.2026); непереведённый инструмент открылся бы по-русски.
  const schetLang: ToolLang = isToolLocalized('schet') ? lang : 'ru'

  return (
    <div className="min-h-screen" style={{ background: 'var(--nav-bg)' }}>
      <div className="max-w-3xl mx-auto p-4 lg:p-6">
        <div className="flex items-center justify-between gap-3 mb-3 sm:mb-6">
          <BrandWordmark height={15} />
          <ToolLangSwitch slug="kp" lang={lang} />
        </div>

        {/* Плашка «текст проверяется» (реестр: src/lib/kkReview.ts): под шапкой, над заголовком; для ru/en и вне реестра её нет. */}
        {lang === 'kk' && <KkReviewNotice className="mb-4 sm:mb-5" />}

        <h1 className="text-xl sm:text-2xl lg:text-3xl leading-tight sm:leading-snug font-bold mb-2" style={{ color: 'var(--nav-text-primary)' }}>
          {t.h1}
        </h1>
        <p className="text-[13px] leading-snug sm:text-sm sm:leading-5 mb-3 sm:mb-6" style={{ color: 'var(--nav-text-secondary)' }}>
          {t.intro}
        </p>

        <div className="nav-glass rounded-2xl p-3.5 sm:p-5 mb-2.5 sm:mb-4">
          <h2 className="text-sm font-bold mb-2 sm:mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.fromTitle}</h2>
          <div className="grid sm:grid-cols-2 gap-2.5 sm:gap-3">
            {/* Сначала БИН/ИИН: название подставится само на 12-й цифре (кнопка «Найти» - запасной вариант). */}
            <BinNameField id="kp-bin" tool="kp" role="seller" lang={lang}
              className="sm:col-span-2 sm:max-w-[calc(50%-0.375rem)]"
              label={t.binLabel} placeholder={t.binPlaceholder}
              value={f.binIin} onChange={bin => set({ binIin: bin })} name={f.companyName} onName={name => set({ companyName: name })}
              inputClass={input} inputStyle={inputStyle} labelClass={label} labelStyle={labelStyle} />
            <div className="sm:col-span-2">
              <label htmlFor="kp-company" className={label} style={labelStyle}>{t.companyLabel}</label>
              <input id="kp-company" className={input} style={inputStyle} autoComplete="organization" placeholder={t.companyPlaceholder} value={f.companyName} onChange={e => set({ companyName: e.target.value })} />
            </div>
            <MoreToggle m={supplierMore} lang={lang} className="sm:col-span-2"
              hint={moreHint([t.phoneLabel, t.directorLabel, t.addressLabel, t.emailLabel])} />
            <MorePanel m={supplierMore}>
              <div>
                <label htmlFor="kp-phone" className={label} style={labelStyle}>{t.phoneLabel}</label>
                <input id="kp-phone" type="tel" inputMode="tel" className={input} style={inputStyle} autoComplete="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} />
              </div>
              <div>
                <label htmlFor="kp-director" className={label} style={labelStyle}>{t.directorLabel}</label>
                <input id="kp-director" className={input} style={inputStyle} autoComplete="name" placeholder={t.directorPlaceholder} value={f.director} onChange={e => set({ director: e.target.value })} />
              </div>
              <div>
                <label htmlFor="kp-address" className={label} style={labelStyle}>{t.addressLabel}</label>
                <input id="kp-address" className={input} style={inputStyle} autoComplete="street-address" value={f.address} onChange={e => set({ address: e.target.value })} />
              </div>
              <div>
                <label htmlFor="kp-email" className={label} style={labelStyle}>{t.emailLabel}</label>
                <input id="kp-email" type="email" className={input} style={inputStyle} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={f.email} onChange={e => set({ email: e.target.value })} />
                <label className="flex items-start gap-2 mt-1.5 text-[11px] cursor-pointer" style={{ color: 'var(--nav-text-muted)' }}>
                  <input type="checkbox" className="mt-0.5 w-3.5 h-3.5 accent-[#5B4CE0] flex-shrink-0" checked={marketingConsent} onChange={e => setMarketingConsent(e.target.checked)} />
                  <span>{t.marketingConsent}{' '}<a href="https://invoices.kz/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--nav-accent)' }}>{t.privacyLink}</a></span>
                </label>
              </div>
            </MorePanel>
            <RequisitesNote lang={lang} visible={hasSaved} onClear={() => clearSaved(resetSupplier)} />
          </div>
        </div>

        <div className="nav-glass rounded-2xl p-3.5 sm:p-5 mb-2.5 sm:mb-4">
          <h2 className="text-sm font-bold mb-2 sm:mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.offerTitle}</h2>
          <div className="grid gap-2.5 sm:gap-3 mb-3">
            <BinNameField id="kp-client-bin" tool="kp" role="client" lang={lang}
              className="sm:max-w-[calc(50%-0.375rem)]"
              label={t.clientBinLabel} placeholder={t.binPlaceholder}
              value={f.clientBin} onChange={bin => set({ clientBin: bin })} name={f.clientName} onName={name => set({ clientName: name })}
              inputClass={input} inputStyle={inputStyle} labelClass={label} labelStyle={labelStyle} />
            <div>
              <label htmlFor="kp-client" className={label} style={labelStyle}>{t.clientLabel}</label>
              <input id="kp-client" className={input} style={inputStyle} autoComplete="off" placeholder={t.clientPlaceholder} value={f.clientName} onChange={e => set({ clientName: e.target.value })} />
            </div>
            <MoreToggle m={clientMore} lang={lang} hint={moreHint([t.clientAddressLabel, t.clientPhoneLabel, t.clientEmailLabel])} />
          </div>
          {/* Адрес, телефон и email покупателя — как у поставщика (правка основателя 14.10). */}
          <MorePanel m={clientMore} className="grid sm:grid-cols-3 gap-2.5 sm:gap-3 mb-3">
            <div>
              <label htmlFor="kp-client-address" className={label} style={labelStyle}>{t.clientAddressLabel}</label>
              <input id="kp-client-address" className={input} style={inputStyle} autoComplete="off" value={f.clientAddress} onChange={e => set({ clientAddress: e.target.value })} />
            </div>
            <div>
              <label htmlFor="kp-client-phone" className={label} style={labelStyle}>{t.clientPhoneLabel}</label>
              <input id="kp-client-phone" type="tel" inputMode="tel" className={input} style={inputStyle} autoComplete="off" value={f.clientPhone} onChange={e => set({ clientPhone: e.target.value })} />
            </div>
            <div>
              <label htmlFor="kp-client-email" className={label} style={labelStyle}>{t.clientEmailLabel}</label>
              <input id="kp-client-email" type="email" className={input} style={inputStyle} autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={f.clientEmail} onChange={e => set({ clientEmail: e.target.value })} />
            </div>
          </MorePanel>
          {/* На телефоне номер, дата, срок и примечание свёрнуты в «Дополнительно» (по умолчанию №1 и сегодня). */}
          <MoreToggle m={docMore} lang={lang} className="mb-3 sm:mb-0"
            hint={moreHint([t.validLabel, t.noteLabel], ready ? `№ ${f.number.trim() || '1'}, ${ruDate(f.date || localIsoDate())}` : undefined)} maskHint />
          <MorePanel m={docMore} className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 sm:gap-3 mb-3 sm:mb-4">
            <div>
              <label htmlFor="kp-number" className={label} style={labelStyle}>{t.numberLabel}</label>
              <input id="kp-number" className={input} style={inputStyle} autoComplete="off" value={f.number} onChange={e => set({ number: e.target.value })} />
            </div>
            <div>
              <label htmlFor="kp-date" className={label} style={labelStyle}>{t.dateLabel}</label>
              <input id="kp-date" type="date" className={input} style={inputStyle} value={f.date} onChange={e => set({ date: e.target.value })} />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="kp-valid" className={label} style={labelStyle}>{t.validLabel}</label>
              <input id="kp-valid" type="date" className={input} style={inputStyle} min={f.date || undefined} aria-describedby="kp-valid-hint" value={f.validUntil} onChange={e => set({ validUntil: e.target.value })} />
              <div id="kp-valid-hint" className="text-[11px] mt-1" style={hintStyle}>{t.validHint}</div>
            </div>
            <div className="col-span-2 sm:col-span-3">
              <label htmlFor="kp-note" className={label} style={labelStyle}>{t.noteLabel}</label>
              <input id="kp-note" className={input} style={inputStyle} value={f.note} onChange={e => set({ note: e.target.value })} />
            </div>
          </MorePanel>
          <div className="mb-3 sm:mb-4 grid grid-cols-2 gap-3 items-start">
            <div>
              <label htmlFor="kp-vat" className={label} style={labelStyle}>{t.vatLabel}</label>
              <select id="kp-vat" className={`${input} sm:max-w-[240px]`} style={inputStyle} value={f.vatType} onChange={e => set({ vatType: e.target.value as Form['vatType'] })}>
                <option value="no_vat">{t.vatNo}</option>
                <option value="vat_16">{t.vat16}</option>
                <option value="vat_0">{t.vat0}</option>
              </select>
              {f.vatType === 'vat_16' && (
                <div className="text-[11px] mt-1.5" style={hintStyle}>{t.vat16Hint}</div>
              )}
            </div>
            {/* Язык печатного документа: по умолчанию - язык страницы, можно выбрать любой из трёх
                (docs/tools-i18n-pattern.md: язык документа - отдельная настройка документа). */}
            <div>
              <label htmlFor="kp-doc-lang" className={label} style={labelStyle}>{t.docLangLabel}</label>
              <select id="kp-doc-lang" className={`${input} sm:max-w-[240px]`} style={inputStyle} value={docLang} onChange={e => setDocLang(e.target.value as KpLang)}>
                <option value="ru">Русский</option>
                <option value="kk">{KK_DOC_UNDER_REVIEW ? `Қазақша ${t.docLangReview}` : 'Қазақша'}</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>

          {f.rows.map((r, i) => (
            // На телефоне название — на всю ширину, под ним «кол-во / ед. / цена / ×»;
            // с sm — всё в одну строку.
            <div key={i} className="grid grid-cols-[64px_92px_1fr_28px] sm:grid-cols-[1fr_72px_100px_110px_32px] gap-2 mb-3 sm:mb-2 items-center">
              <input className={`${input} col-span-4 sm:col-span-1`} style={inputStyle} aria-label={t.rowPlaceholder(i + 1)} placeholder={t.rowPlaceholder(i + 1)} value={r.name} onChange={e => setRow(i, { name: e.target.value })} />
              <DecimalField className={input} style={inputStyle} ariaLabel={`${t.qtyPlaceholder} — ${i + 1}`} placeholder={t.qtyPlaceholder} value={rowNumber(r.qty)} onValue={n => { const v = rowCell(n, QTY_MAX, QTY_DECIMALS); if (v !== null) setRow(i, { qty: v }) }} />
              <select className={`${input} px-2`} style={inputStyle} aria-label={unitAria(lang, i + 1)} value={r.unit || KP_DEFAULT_UNIT} onChange={e => setRow(i, { unit: e.target.value })}>
                {KP_UNITS.map(u => <option key={u} value={u}>{UNIT_LABELS[lang][u]}</option>)}
              </select>
              <DecimalField className={input} style={inputStyle} ariaLabel={`${t.pricePlaceholder} — ${i + 1}`} placeholder={t.pricePlaceholder} value={rowNumber(r.price)} onValue={n => { const v = rowCell(n, PRICE_MAX, PRICE_DECIMALS); if (v !== null) setRow(i, { price: v }) }} />
              <button
                type="button"
                onClick={() => setF(prev => ({ ...prev, rows: prev.rows.length > 1 ? prev.rows.filter((_, j) => j !== i) : prev.rows }))}
                className="text-lg leading-none h-full" style={{ color: 'var(--nav-text-muted)' }} aria-label={t.removeRow(i + 1)}>×</button>
            </div>
          ))}
          <div className="flex items-start justify-between flex-wrap gap-2 mt-3">
            <button type="button" onClick={() => setF(prev => ({ ...prev, rows: [...prev.rows, { name: '', qty: '1', unit: KP_DEFAULT_UNIT, price: '' }] }))}
              className="text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>{t.addRow}</button>
            <div className="text-right ph-mask">
              <div className="text-sm font-bold" style={{ color: 'var(--nav-text-primary)' }}>
                {t.totalLabel}: {formatTengeExact(total)}
              </div>
              {(f.vatType === 'vat_16' || f.vatType === 'vat_0') && total > 0 && (
                <div className="text-[11px] mt-0.5" style={hintStyle}>{t.vatIncluded(formatTenge(f.vatType === 'vat_16' ? kpVatIncluded(total) : 0), f.vatType === 'vat_16' ? 16 : 0)}</div>
              )}
            </div>
          </div>
        </div>

        <div aria-live="polite">
          {error && <div role="alert" className="nav-glass rounded-xl p-3.5 mb-4 text-sm" style={{ color: 'var(--nav-critical)' }}>{error}</div>}
        </div>

        {limitReached ? (
          <div className="nav-glass nav-card-accent rounded-2xl p-6 mb-4">
            <div className="text-base font-bold mb-1.5" style={{ color: 'var(--nav-text-primary)' }}>
              {t.limitTitle(quota?.limit ?? DEFAULT_LIMIT)}
            </div>
            <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>
              {quota?.resetsAt ? `${t.limitReset(quota.resetsAt)} ` : ''}{limitUpgrade ? t.limitBodyUpgrade : signedIn ? t.limitBodySignedIn : t.limitBody}
            </p>
            <a href={limitUpgrade ? upgradeForDocsHref('kp') : signedIn ? signedInToolHref('kp', 'limit') : anonymousDocsTrialHref('kp')}
              onClick={limitUpgrade ? () => { setLang(lang); logToolEvent('cta', 'kp', { lang, medium: 'upgrade' }) } : () => { if (!signedIn) markDocsTrialIntent(); setLang(lang); track('tool_kp_signup_click', { lang, signedIn }); logToolEvent('cta', 'kp', { lang, medium: 'limit' }) }}
              className="inline-block rounded-xl px-5 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5"
              style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}>
              {limitUpgrade ? chrome.limitUpgradeButton(PLAN_PRICES.pro.monthly.toLocaleString('ru-KZ')) : signedIn ? chrome.ctaSignedInButton : t.limitButton}
            </a>
          </div>
        ) : (
          <div className="mb-4">
            <button type="button" onClick={generate} disabled={generating} aria-busy={generating}
              className="w-full sm:w-auto rounded-xl px-8 py-3.5 text-sm font-semibold transition-transform hover:-translate-y-0.5 disabled:opacity-60 disabled:hover:translate-y-0"
              style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}>
              {t.generate}
            </button>
            {quota && (
              <div className="text-[11px] mt-2" style={hintStyle}>
                {t.remaining(quota.remaining, quota.limit)}
              </div>
            )}
          </div>
        )}

        <ToolAfterDocCard source="kp" lang={lang} show={docMade && !signedIn && !limitReached} />
        <ToolNextDocCard source="kp" lang={lang} show={docMade} getForm={() => f} />

        {children}

        <section className="nav-glass rounded-2xl p-5 mt-6">
          <h2 className="text-sm font-bold mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.faqTitle}</h2>
          <div className="space-y-3">
            {t.faq.map(item => (
              <div key={item.q}>
                <h3 className="text-[13px] font-semibold mb-0.5" style={{ color: 'var(--nav-text-primary)' }}>{item.q}</h3>
                <p className="text-[13px]" style={{ color: 'var(--nav-text-secondary)' }}>{item.a}</p>
              </div>
            ))}
          </div>
        </section>

        <ToolCta source="kp" lang={lang} />

        <div className="mt-6 flex gap-4 flex-wrap">
          <Link href={toolsIndexPath(lang)} className="text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>{chrome.allTools}</Link>
          <Link href={toolLinkPath('schet', lang)} hrefLang={schetLang} className="text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>
            {t.nextStep}
          </Link>
          <Link href={toolGuidePath(GUIDE_SLUG, lang)} hrefLang={lang === 'en' ? 'ru' : lang} className="text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>
            {t.guideLink}
          </Link>
        </div>
      </div>
    </div>
  )
}
