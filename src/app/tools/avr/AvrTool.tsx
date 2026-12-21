'use client'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import BrandWordmark from '@/components/BrandWordmark'
import KkReviewNotice from '@/components/KkReviewNotice'
import { track } from '@vercel/analytics'
import { generateAVR } from '@/lib/generateAVR'
import { useLanguage } from '@/components/LanguageProvider'
import { formatTenge, toolsIndexPath, TOOL_CHROME, type ToolLang } from '@/lib/tools-i18n'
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
import { claimDocSlot, DOC_QUOTA_DEFAULT_LIMIT, mergeQuota, quotaExhausted, toolAccessToken, useDocQuota } from '@/lib/tools-i18n/docQuota'
import { DocPackButton, packLeftText } from '@/lib/tools-i18n/DocPackOffer'
import { avrDict } from './dict'
import {
  digits, documentRows, documentTotal, localToday, ruDate, validateForm, vatIncluded, VAT_TYPES,
  type Form, type Row, type VatType,
} from './calc'
import { TOOL_UNITS, DEFAULT_UNIT, UNIT_LABELS, unitAria } from '@/lib/tools-i18n/units'
import DecimalField from '@/components/DecimalField'
import { formatTengeExact, PRICE_DECIMALS, PRICE_MAX, QTY_DECIMALS, QTY_MAX, rowCell, rowNumber } from '@/lib/tools-i18n/rowNumbers'

// Бесплатный генератор АВР — близнец /tools/schet: тот же лимит 3 на IP в
// квартал (считает сервер, /api/tools/doc-quota, у АВР свой счётчик — решение
// основателя 15.10.2026), тот же черновик в localStorage, рендер — продуктовым
// generateAVR (форма Р-1 с суммой прописью и кнопкой «Скачать PDF» в окне).
// Бледный знак INVOICES.KZ фоном (showWatermark, docWatermark.ts) — как на
// счёте бесплатного тарифа; у платящих в кабинете его нет. Крючки — лимит и CTA.
// Один и тот же инструмент для /tools/avr, /tools/kk/avr и /tools/en/avr:
// язык интерфейса приходит пропсом (из адреса), а сам бланк всегда русский —
// см. docs/tools-i18n-pattern.md.
const DRAFT_KEY = 'tool-avr-draft'
// Снятая галочка рассылки хранится отдельно от черновика: email из черновика
// возвращается после перезагрузки, и без этого ключа галочка вставала бы
// обратно — следующий документ отправил бы email вопреки отказу.
const CONSENT_KEY = 'tool-avr-consent'

// Гайд «документы ИП» есть на ru и kk; en ведёт на русский (помечено в подписи).
const GUIDE_SLUG = 'dokumenty-ip-kazakhstan'

// Реквизиты исполнителя, общие для четырёх инструментов (requisites.ts).
const REQ_KEYS: readonly RequisiteKey[] = ['binIin', 'companyName', 'address', 'director', 'phone', 'email']

// Дата заполняется на клиенте после монтирования: сервер и браузер живут в
// разных часовых поясах, а модуль на сервере может жить сутками.
const EMPTY: Form = {
  companyName: '', binIin: '', address: '', director: '', phone: '', email: '',
  clientName: '', clientBin: '', clientAddress: '',
  number: '1', date: '', contractNumber: '', contractDate: '',
  vatType: 'no_vat',
  rows: [{ name: '', qty: '1', unit: DEFAULT_UNIT, price: '' }],
}

// children — серверный блок «Образец» (AvrSample): его рендерит page.tsx, а
// здесь он просто встаёт под формой, перед вопросами.
export default function AvrTool({ lang, children }: { lang: ToolLang; children?: ReactNode }) {
  const t = avrDict[lang]
  const chrome = TOOL_CHROME[lang]
  // Вошедшему блок лимита ведёт в кабинет, а не на /login (15.10.2026).
  const { signedIn, docAccess } = useToolSession({ withDocAccess: true })
  // Вошедший без Про: в кабинете этого документа у него нет, поэтому в блоке лимита сразу оплата Про (29.11.2026).
  const limitUpgrade = signedIn && !docAccess
  const { setLang } = useLanguage()
  const [f, setF] = useState<Form>(EMPTY)
  // Остаток на квартал — с сервера (/api/tools/doc-quota); null — ещё не пришёл.
  const [quota, setQuota, reloadQuota] = useDocQuota('avr')
  const [error, setError] = useState('')
  // Черновик пишем только после того, как прочитали сохранённый, — иначе
  // первый же эффект сохранения затёр бы его пустой формой (в dev React
  // запускает эффекты дважды, и черновик терялся бы).
  const [ready, setReady] = useState(false)
  const { hasSaved, noteApplied, clear: clearSaved } = useRequisites({
    tool: 'avr', lang, ready, picked: pickRequisites(f, REQ_KEYS),
  })

  // Согласие на рассылку для email продавца — галочка стоит по умолчанию
  // (решение основателя 14.10.2026, как в /tools/kp); снять можно здесь и по
  // ссылке «Отписаться» в любом письме (политика конфиденциальности).
  const [marketingConsent, setMarketingConsent] = useState(true)

  useEffect(() => {
    // Чтение localStorage возможно только после монтирования (SSR/гидратация), поэтому setState в эффекте.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    try { if (localStorage.getItem(CONSENT_KEY) === '0') setMarketingConsent(false) } catch {}
    let draft: Partial<Form> | null = null
    try {
      const raw = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null')
      if (raw && typeof raw === 'object' && Array.isArray(raw.rows)) draft = raw
    } catch {}
    const next: Form = { ...EMPTY, ...(draft || {}) }
    // Реквизиты и работы из черновика берём, а вчерашнюю дату акта — нет:
    // иначе акт, сделанный на следующий день, молча печатался бы прошлым
    // числом (то же правило, что в /tools/nakladnaya и /tools/kp). Дату
    // договора не трогаем — она и должна быть в прошлом.
    const today = localToday()
    if (!next.date || next.date < today) next.date = today
    if (!VAT_TYPES.includes(next.vatType)) next.vatType = 'no_vat'
    if (next.rows.length === 0) next.rows = EMPTY.rows
    // Запомненные реквизиты ложатся только в ПУСТЫЕ поля (черновик главнее).
    const withSaved = applyRequisites(next, loadRequisites(), REQ_KEYS)
    // Перенос из другого документа («Составить ...» после документа, docHandoff.ts) главнее черновика.
    setF(mergeHandoff(withSaved.form, consumeHandoff('avr')).form)
    noteApplied(withSaved.applied.length)
    setReady(true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  useEffect(() => {
    if (!ready) return
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify(f)) } catch {}
  }, [f, ready])

  const set = (patch: Partial<Form>) => setF(prev => ({ ...prev, ...patch }))
  const changeConsent = (on: boolean) => {
    setMarketingConsent(on)
    try { localStorage.setItem(CONSENT_KEY, on ? '1' : '0') } catch {}
  }
  // Пока документ собирается (generate асинхронный), второй клик игнорируем:
  // иначе двойной клик открыл бы два окна, списал две попытки и дважды
  // записал email. Ref — чтобы защита не зависела от перерисовки.
  const [generating, setGenerating] = useState(false)
  // Документ уже создан в этой вкладке: после него показываем приглашение в кабинет (ToolAfterDocCard).
  const [docMade, setDocMade] = useState(false)
  const busy = useRef(false)
  const setRow = (i: number, patch: Partial<Row>) =>
    setF(prev => ({ ...prev, rows: prev.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) }))

  // Итог — по тем же строкам и той же формуле, что попадут в документ.
  const total = useMemo(() => documentTotal(f.rows), [f.rows])
  const vat = vatIncluded(total, f.vatType)

  // «Дополнительно» (только на телефоне): раскрыты сами, если там уже есть значение.
  const supplierMore = useMoreFields({ tool: 'avr', lang, forceOpen: hasAnyValue([f.director, f.address, f.phone, f.email]) })
  const clientMore = useMoreFields({ tool: 'avr', lang, forceOpen: hasAnyValue([f.clientAddress]) })
  const docMore = useMoreFields({
    tool: 'avr', lang,
    forceOpen: !['', '1'].includes(f.number.trim()) || hasAnyValue([f.contractNumber, f.contractDate]),
  })
  const resetSupplier = () => setF(prev => ({ ...prev, binIin: '', companyName: '', address: '', director: '', phone: '', email: '' }))

  const limitReached = quotaExhausted(quota)
  useToolView('avr', lang)
  useToolLimitEvent('avr', lang, limitReached)

  const generate = async () => {
    if (limitReached || busy.current) return
    const problem = validateForm(f, t.errors)
    setError(problem)
    if (problem) return
    // Окно — синхронно в клике, иначе его съест блокировщик всплывающих окон.
    const win = window.open('', '_blank')
    if (!win) {
      // Окно не открылось — акт никто не увидит, попытку не списываем.
      setError(t.errors.popup)
      track('tool_avr_popup_blocked', { lang })
      return
    }
    busy.current = true
    setGenerating(true)
    // Заглушку закрываем (document.close), как в /tools/kp: следующий write
    // начнёт документ заново, а не допишет его после «…».
    try {
      win.document.write('<!doctype html><meta charset="utf-8"><p style="font:14px system-ui,sans-serif;padding:24px;color:#555">…</p>')
      win.document.close()
    } catch {}
    // Занимаем документ на сервере ДО генерации: лимит 3 в квартал на IP
    // держит только сервер. Квартал исчерпан — закрываем пустое окно и
    // показываем карточку лимита; сервер/сеть недоступны — документ не делаем.
    const claim = await claimDocSlot('avr')
    if (claim.kind !== 'ok') {
      try { win.close() } catch {}
      busy.current = false
      setGenerating(false)
      if (claim.kind === 'limit') {
        setQuota(claim.quota ?? { remaining: 0, limit: quota?.limit ?? DOC_QUOTA_DEFAULT_LIMIT, resetsAt: quota?.resetsAt ?? '' })
        track('tool_avr_limit', { lang })
      } else {
        setError(t.errors.unavailable)
      }
      return
    }
    setQuota(prev => mergeQuota(prev, claim.quota))
    track('tool_avr_generate', { lang })
    try {
      await generateAVR({
        showWatermark: true,
        number: f.number.trim() || '1',
        date: ruDate(f.date || localToday()),
        contractNumber: f.contractNumber.trim() || undefined,
        contractDate: f.contractDate ? ruDate(f.contractDate) : undefined,
        clientName: f.clientName.trim(),
        clientBin: digits(f.clientBin) || undefined,
        clientAddress: f.clientAddress.trim() || undefined,
        services: documentRows(f.rows),
        total,
        vatType: f.vatType,
        profile: {
          company_name: f.companyName.trim(),
          bin_iin: digits(f.binIin),
          address: f.address.trim(),
          phone: f.phone.trim() || undefined,
          director_name: f.director.trim() || undefined,
        },
      }, win)
      // С токеном вошедшего (21.12.2026): user_id в событии нужен подсказке «Акт к счёту»
      // в кабинете и замеру «сделал акт за 7 дней». У анонима токена нет, событие то же.
      void toolAccessToken().then(accessToken => logToolEvent('doc', 'avr', { lang, accessToken }))
      setDocMade(true)
      // Email продавца — в базу контактов только с согласием и только после того,
      // как документ открылся. Данные покупателя не отправляются никогда. Ошибка
      // записи документу не мешает. Сам email в бланк не печатается.
      const email = f.email.trim()
      if (marketingConsent && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        fetch('/api/tools/lead', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool: 'avr', contact: email }),
        }).then(r => { if (r.ok) logToolEvent('lead', 'avr', { lang }) }).catch(() => {})
      }
      if (claim.quota.remaining <= 0) track('tool_avr_limit', { lang })
    } catch {
      // Сборка документа упала уже после того, как слот занят: закрываем
      // окно с «…» и говорим об ошибке, а не оставляем человека с пустой
      // вкладкой. Слот не возвращаем — генерация идёт в браузере, и «вернуть»
      // по запросу клиента значило бы обнулять лимит одним вызовом.
      try { win.close() } catch {}
      setError(t.errors.failed)
    } finally {
      busy.current = false
      setGenerating(false)
    }
  }

  // Клик в регистрацию запоминает язык страницы — /login откроется на нём же.
  const signupClick = () => { setLang(lang); track('tool_avr_signup_click', { lang, signedIn }); logToolEvent('cta', 'avr', { lang, medium: 'limit' }) }

  const guidePath = lang === 'kk' ? `/guides/kk/${GUIDE_SLUG}` : `/guides/${GUIDE_SLUG}`

  const input = 'w-full min-w-0 rounded-xl px-3 py-2.5 text-sm outline-none'
  // WebkitTextFillColor обязателен: глобальное `input { -webkit-text-fill-color:
  // #111827 }` в globals.css в Chrome/Safari перебивает `color`, и при тёмной
  // теме ОС (без data-theme="dark") введённый текст был почти чёрным на тёмном.
  const inputStyle = {
    background: 'var(--nav-surface-glass)', border: '1px solid var(--nav-border)',
    color: 'var(--nav-text-primary)', WebkitTextFillColor: 'var(--nav-text-primary)',
  } as const
  const label = 'text-[11px] font-semibold uppercase tracking-wide block mb-1 sm:mb-1.5'
  const labelStyle = { color: 'var(--nav-text-muted)' } as const
  const accentLink = { color: 'var(--nav-accent)' } as const

  return (
    <div className="min-h-screen" style={{ background: 'var(--nav-bg)' }}>
      <div className="max-w-3xl mx-auto p-4 lg:p-6">
        <div className="flex items-center justify-between gap-3 mb-3 sm:mb-6">
          <BrandWordmark height={15} />
          <ToolLangSwitch slug="avr" lang={lang} />
        </div>

        {/* Плашка «текст проверяется» (реестр: src/lib/kkReview.ts): под шапкой, над заголовком; для ru/en и вне реестра её нет. */}
        {lang === 'kk' && <KkReviewNotice className="mb-4 sm:mb-5" />}

        <h1 className="text-xl sm:text-2xl lg:text-3xl leading-tight sm:leading-snug font-bold mb-2" style={{ color: 'var(--nav-text-primary)' }}>
          {t.h1}
        </h1>
        <div className="mb-3 sm:mb-6">
          <p className="text-[13px] leading-snug sm:text-sm sm:leading-5" style={{ color: 'var(--nav-text-secondary)' }}>
            {t.intro(DOC_QUOTA_DEFAULT_LIMIT)}
          </p>
          {t.docLangNote && (
            <p className="text-[12px] mt-2" style={{ color: 'var(--nav-text-muted)' }}>
              {t.docLangNote}
            </p>
          )}
        </div>

        <div className="nav-glass rounded-2xl p-3.5 sm:p-5 mb-2.5 sm:mb-4">
          <div className="text-sm font-bold mb-2 sm:mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.executorTitle}</div>
          <div className="grid sm:grid-cols-2 gap-2.5 sm:gap-3">
            {/* Сначала БИН/ИИН: название подставится само на 12-й цифре (кнопка «Найти» - запасной вариант). */}
            <BinNameField id="avr-bin" tool="avr" role="seller" lang={lang}
              className="sm:col-span-2 sm:max-w-[calc(50%-0.375rem)]"
              label={t.binLabel} placeholder={t.binPlaceholder}
              value={f.binIin} onChange={bin => set({ binIin: bin })} name={f.companyName} onName={name => set({ companyName: name })}
              inputClass={input} inputStyle={inputStyle} labelClass={label} labelStyle={labelStyle} />
            <div className="sm:col-span-2">
              <label htmlFor="avr-company" className={label} style={labelStyle}>{t.companyLabel}</label>
              <input id="avr-company" className={input} style={inputStyle} placeholder={t.companyPlaceholder} autoComplete="organization" value={f.companyName} onChange={e => set({ companyName: e.target.value })} />
            </div>
            <MoreToggle m={supplierMore} lang={lang} className="sm:col-span-2"
              hint={moreHint([t.directorLabel, t.addressLabel, t.phoneLabel, t.emailLabel])} />
            <MorePanel m={supplierMore}>
              <div>
                <label htmlFor="avr-director" className={label} style={labelStyle}>{t.directorLabel}</label>
                <input id="avr-director" className={input} style={inputStyle} placeholder={t.directorPlaceholder} autoComplete="name" value={f.director} onChange={e => set({ director: e.target.value })} />
              </div>
              <div>
                <label htmlFor="avr-address" className={label} style={labelStyle}>{t.addressLabel}</label>
                <input id="avr-address" className={input} style={inputStyle} autoComplete="street-address" value={f.address} onChange={e => set({ address: e.target.value })} />
              </div>
              <div>
                <label htmlFor="avr-phone" className={label} style={labelStyle}>{t.phoneLabel}</label>
                <input id="avr-phone" type="tel" inputMode="tel" className={input} style={inputStyle} autoComplete="tel" value={f.phone} onChange={e => set({ phone: e.target.value })} />
              </div>
              <div>
                <label htmlFor="avr-email" className={label} style={labelStyle}>{t.emailLabel}</label>
                <input id="avr-email" type="email" className={input} style={inputStyle} autoComplete="email" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={f.email} onChange={e => set({ email: e.target.value })} />
                <label className="flex items-start gap-2 mt-1.5 text-[11px] cursor-pointer" style={{ color: 'var(--nav-text-muted)' }}>
                  <input type="checkbox" className="mt-0.5 w-3.5 h-3.5 accent-[#5B4CE0] flex-shrink-0" checked={marketingConsent} onChange={e => changeConsent(e.target.checked)} />
                  <span>{t.marketingConsent}{' '}<a href="https://invoices.kz/privacy" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--nav-accent)' }}>{t.privacyLink}</a></span>
                </label>
              </div>
            </MorePanel>
            <RequisitesNote lang={lang} visible={hasSaved} onClear={() => clearSaved(resetSupplier)} />
          </div>
        </div>

        <div className="nav-glass rounded-2xl p-3.5 sm:p-5 mb-2.5 sm:mb-4">
          <div className="text-sm font-bold mb-2 sm:mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.customerTitle}</div>
          <div className="grid sm:grid-cols-2 gap-2.5 sm:gap-3">
            <BinNameField id="avr-client-bin" tool="avr" role="client" lang={lang}
              className="sm:col-span-2 sm:max-w-[calc(50%-0.375rem)]"
              label={t.clientBinLabel} placeholder={t.binPlaceholder}
              value={f.clientBin} onChange={bin => set({ clientBin: bin })} name={f.clientName} onName={name => set({ clientName: name })}
              inputClass={input} inputStyle={inputStyle} labelClass={label} labelStyle={labelStyle} />
            <div className="sm:col-span-2">
              <label htmlFor="avr-client" className={label} style={labelStyle}>{t.clientNameLabel}</label>
              <input id="avr-client" className={input} style={inputStyle} autoComplete="off" value={f.clientName} onChange={e => set({ clientName: e.target.value })} />
            </div>
            <MoreToggle m={clientMore} lang={lang} className="sm:col-span-2" hint={moreHint([t.clientAddressLabel])} />
            <MorePanel m={clientMore}>
              <div className="sm:col-span-2">
                <label htmlFor="avr-client-address" className={label} style={labelStyle}>{t.clientAddressLabel}</label>
                <input id="avr-client-address" className={input} style={inputStyle} autoComplete="off" value={f.clientAddress} onChange={e => set({ clientAddress: e.target.value })} />
              </div>
            </MorePanel>
          </div>
        </div>

        <div className="nav-glass rounded-2xl p-3.5 sm:p-5 mb-2.5 sm:mb-4">
          <div className="text-sm font-bold mb-2 sm:mb-3 max-sm:hidden" style={{ color: 'var(--nav-text-primary)' }}>{t.docTitle}</div>
          {/* На телефоне номер, дата и договор свёрнуты в «Дополнительно» (по умолчанию №1 и сегодня); НДС всегда на виду. */}
          <MoreToggle m={docMore} lang={lang} className="mb-3 sm:mb-0"
            hint={moreHint([t.contractNumberLabel, t.contractDateLabel], ready ? `№ ${f.number.trim() || '1'}, ${ruDate(f.date || localToday())}` : undefined)} maskHint />
          <MorePanel m={docMore} className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 sm:gap-3 mb-3 sm:mb-4">
            <div>
              <label htmlFor="avr-number" className={label} style={labelStyle}>{t.numberLabel}</label>
              <input id="avr-number" className={input} style={inputStyle} autoComplete="off" value={f.number} onChange={e => set({ number: e.target.value })} />
            </div>
            <div>
              <label htmlFor="avr-date" className={label} style={labelStyle}>{t.dateLabel}</label>
              <input id="avr-date" type="date" lang={lang} className={input} style={inputStyle} value={f.date} onChange={e => set({ date: e.target.value })} />
            </div>
            <div>
              <label htmlFor="avr-contract" className={label} style={labelStyle}>{t.contractNumberLabel}</label>
              <input id="avr-contract" className={input} style={inputStyle} autoComplete="off" value={f.contractNumber} onChange={e => set({ contractNumber: e.target.value })} />
            </div>
            <div>
              <label htmlFor="avr-contract-date" className={label} style={labelStyle}>{t.contractDateLabel}</label>
              <input id="avr-contract-date" type="date" lang={lang} className={input} style={inputStyle} value={f.contractDate} onChange={e => set({ contractDate: e.target.value })} />
            </div>
          </MorePanel>
          <div className="mb-3 sm:mb-4 sm:max-w-[220px]">
            <label htmlFor="avr-vat" className={label} style={labelStyle}>{t.vatLabel}</label>
            <select id="avr-vat" className={input} style={inputStyle} value={f.vatType} onChange={e => set({ vatType: e.target.value as VatType })}>
              {VAT_TYPES.map(v => <option key={v} value={v}>{t.vatOptions[v]}</option>)}
            </select>
          </div>

          {f.rows.map((r, i) => (
            <div key={i} className="grid grid-cols-[64px_92px_1fr_28px] sm:grid-cols-[minmax(0,1fr)_72px_100px_110px_32px] gap-2 mb-3 sm:mb-2 items-center">
              <input className={`${input} col-span-4 sm:col-span-1`} style={inputStyle} aria-label={t.itemAria(i + 1)} placeholder={t.itemPlaceholder(i + 1)} value={r.name} onChange={e => setRow(i, { name: e.target.value })} />
              <DecimalField className={input} style={inputStyle} ariaLabel={t.qtyAria(i + 1)} placeholder={t.qtyPlaceholder} value={rowNumber(r.qty)} onValue={n => { const v = rowCell(n, QTY_MAX, QTY_DECIMALS); if (v !== null) setRow(i, { qty: v }) }} />
              <select className={`${input} px-2`} style={inputStyle} aria-label={unitAria(lang, i + 1)} value={r.unit || DEFAULT_UNIT} onChange={e => setRow(i, { unit: e.target.value })}>
                {TOOL_UNITS.map(u => <option key={u} value={u}>{UNIT_LABELS[lang][u]}</option>)}
              </select>
              <DecimalField className={input} style={inputStyle} ariaLabel={t.priceAria(i + 1)} placeholder={t.pricePlaceholder} value={rowNumber(r.price)} onValue={n => { const v = rowCell(n, PRICE_MAX, PRICE_DECIMALS); if (v !== null) setRow(i, { price: v }) }} />
              <button
                type="button"
                onClick={() => setF(prev => ({ ...prev, rows: prev.rows.length > 1 ? prev.rows.filter((_, j) => j !== i) : prev.rows }))}
                disabled={f.rows.length <= 1}
                className="text-lg leading-none disabled:opacity-30" style={{ color: 'var(--nav-text-muted)' }} aria-label={t.removeRow(i + 1)}>×</button>
            </div>
          ))}
          <div className="flex items-start justify-between flex-wrap gap-2 mt-3">
            <button type="button" onClick={() => setF(prev => ({ ...prev, rows: [...prev.rows, { name: '', qty: '1', unit: DEFAULT_UNIT, price: '' }] }))}
              className="text-sm font-semibold" style={accentLink}>{t.addRow}</button>
            <div className="text-right ph-mask" aria-live="polite">
              <div className="text-sm font-bold" style={{ color: 'var(--nav-text-primary)' }}>
                {t.total(formatTengeExact(total))}
              </div>
              {(f.vatType === 'vat_16' || f.vatType === 'vat_0') && total > 0 && (
                <div className="text-[11px]" style={{ color: 'var(--nav-text-muted)' }}>
                  {t.vatIncluded(formatTenge(vat), f.vatType === 'vat_16' ? 16 : 0)}
                </div>
              )}
            </div>
          </div>
        </div>

        <div aria-live="polite">
          {error && <div className="nav-glass rounded-xl p-3.5 mb-4 text-sm" style={{ color: 'var(--nav-critical)' }}>{error}</div>}
        </div>

        {limitReached ? (
          <div className="nav-glass nav-card-accent rounded-2xl p-6 mb-4">
            <div className="text-base font-bold mb-1.5" style={{ color: 'var(--nav-text-primary)' }}>
              {t.limitTitle(quota?.limit ?? DOC_QUOTA_DEFAULT_LIMIT)}
            </div>
            <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>
              {quota?.resetsAt ? `${t.limitReset(quota.resetsAt)} ` : ''}{limitUpgrade ? t.limitBodyUpgrade : signedIn ? t.limitBodySignedIn : t.limitBody}
            </p>
            {limitUpgrade && <DocPackButton tool="avr" lang={lang} onPaid={reloadQuota} />}
            <a href={limitUpgrade ? upgradeForDocsHref('avr') : signedIn ? signedInToolHref('avr', 'limit') : anonymousDocsTrialHref('avr')}
              onClick={limitUpgrade ? () => { setLang(lang); logToolEvent('cta', 'avr', { lang, medium: 'upgrade' }) } : () => { if (!signedIn) markDocsTrialIntent(); signupClick() }}
              className="inline-block rounded-xl px-5 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5"
              style={limitUpgrade ? { border: '1.5px solid var(--nav-accent)', color: 'var(--nav-accent)' } : { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}>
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
              <div className="text-[11px] mt-2" style={{ color: 'var(--nav-text-muted)' }}>
                {packLeftText(lang, quota) ?? t.remaining(quota.remaining, quota.limit)}
              </div>
            )}
          </div>
        )}

        <ToolAfterDocCard source="avr" lang={lang} show={docMade && !signedIn && !limitReached} />
        <ToolNextDocCard source="avr" lang={lang} show={docMade} getForm={() => f} />

        {children}

        <section className="nav-glass rounded-2xl p-5 mt-6" aria-labelledby="avr-faq">
          <h2 id="avr-faq" className="text-sm font-bold mb-2" style={{ color: 'var(--nav-text-primary)' }}>{t.faqTitle}</h2>
          {t.faq.map(item => (
            <details key={item.q} className="py-2 border-t first:border-t-0" style={{ borderColor: 'var(--nav-border)' }}>
              <summary className="text-sm font-semibold cursor-pointer" style={{ color: 'var(--nav-text-primary)' }}>{item.q}</summary>
              <p className="text-[13px] mt-1.5" style={{ color: 'var(--nav-text-secondary)' }}>{item.a}</p>
            </details>
          ))}
        </section>

        <ToolCta source="avr" lang={lang} />

        <div className="mt-6 flex gap-4 flex-wrap">
          <Link href={toolsIndexPath(lang)} className="text-sm font-semibold" style={accentLink}>{chrome.allTools}</Link>
          <Link href={guidePath} hrefLang={lang === 'en' ? 'ru' : lang} className="text-sm font-semibold" style={accentLink}>
            {t.guideLink}
          </Link>
        </div>
      </div>
    </div>
  )
}
