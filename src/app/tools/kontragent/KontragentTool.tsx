'use client'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import Link from 'next/link'
import BrandWordmark from '@/components/BrandWordmark'
import KkReviewNotice from '@/components/KkReviewNotice'
import { motion } from 'framer-motion'
import { track } from '@vercel/analytics'
import { isValidBin, normalizeBin } from '@/lib/binLookup'
import type { TaxRegime, UnreliableCategory } from '@/lib/kgdTaxpayer'
import type { RehabilitationResult } from '@/lib/kgdRehabilitation'
import { AISOIP_DATASET_URL, AISOIP_MANUAL_URL, isIndividualId, type EnforcementResult } from '@/lib/aisoip'
import { rnuSourceUrl } from '@/lib/goszakupRnu'
import { elicenseSearchUrl, taxRegimesText, unreliableCategoriesText } from '@/lib/binRiskText'
import { useLanguage } from '@/components/LanguageProvider'
import { formatIsoDate, formatTenge, toolGuidePath, toolsIndexPath, TOOL_CHROME, type ToolLang } from '@/lib/tools-i18n'
import ToolLangSwitch from '@/lib/tools-i18n/ToolLangSwitch'
import ToolCta from '@/lib/tools-i18n/ToolCta'
import { useToolSession } from '@/lib/tools-i18n/useToolSession'
import { logToolEvent } from '@/lib/tools-i18n/toolEvents'
import { useToolLimitEvent, useToolView } from '@/lib/tools-i18n/useToolEvents'
import type { ToolEventMedium } from '@/lib/toolEvents/schema'
import { anonymousToolHref, signedInToolHref } from '@/lib/tools-i18n/signedInDestination'
import BinWatchButton from '@/components/BinWatchButton'
import { binWatchDict } from '@/lib/i18n/binWatch'
import TelegramBotCta from '@/components/TelegramBotCta'
import PersonCheckPanel from '@/components/PersonCheckPanel'
import { usePersonCheckAccess } from '@/components/usePersonCheckAccess'
import { kontragentDict } from './dict'

// Один и тот же инструмент для /tools/kontragent, /tools/kk/kontragent и
// /tools/en/kontragent: язык приходит пропсом из page.tsx (то есть из адреса),
// а не из куки посетителя — см. docs/tools-i18n-pattern.md.

const EASE = [0.16, 1, 0.3, 1] as const

// Гайд «Как проверить контрагента по БИН»: ru и kk есть, английского нет (en → русский).
const GUIDE_SLUG = 'proverka-kontragenta'
// Гайд «Что можно узнать о компании по БИН» (ru и kk): что инструмент не проверяет и где смотреть остальное.
const NOT_CHECKED_GUIDE_SLUG = 'proverka-kompanii-po-bin-chto-mozhno-uznat'

// Публичный срез ответа /api/tools/kontragent — без адреса, руководителя и
// ОКЭД: они остаются за регистрацией, роут отдаёт только hasFullCard.
interface PublicCompany {
  bin: string
  name: string
  status: string | null
  registeredAt: string | null
  source: 'egov' | 'kgd'
  isVatPayer: boolean | null
  vatRegisteredAt: string | null
  isUnreliable: boolean | null
  isLiquidating: boolean | null
  totalArrear: number | null
  taxArrear: number | null
  /** Новые проверки (25.10.2026). Нет поля или null = не проверяли. */
  unreliableCategories?: UnreliableCategory[] | null
  taxRegimes?: TaxRegime[] | null
  enforcement?: EnforcementResult | null
  /** Нет поля = проверка не включена (строку не рисуем). null = не удалось проверить. */
  rehabilitation?: RehabilitationResult | null
  /** РНУ госзакупок (30.10.2026). Нет поля = не запрашивалась (строку не рисуем). null = не удалось проверить. */
  rnu?: { found: boolean; count: number } | null
  hasFullCard: boolean
}

type Outcome =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string }
  | { kind: 'limit' }
  | { kind: 'busy' }
  | { kind: 'unavailable'; remaining: number | null }
  | { kind: 'notFound'; remaining: number | null }
  | { kind: 'found'; company: PublicCompany; remaining: number | null }

// Тройственность каждого вердикта (чисто / проблема / не удалось проверить)
// сохраняется до экрана: молчание из-за упавшего запроса никогда не должно
// читаться как «контрагент в порядке» — то же правило, что во внутренней
// проверке на /create.
function Verdict({ ok, tone, label, okText, badText, unknownText, children }: {
  ok: boolean | null
  /** 'info': проверка ответила, но «хорошо» или «плохо» тут не бывает (налоговый режим). */
  tone?: 'info'
  label: string
  okText: string
  badText: string
  unknownText: string
  children?: ReactNode
}) {
  const info = tone === 'info' && ok !== null
  const color = ok === null ? 'var(--nav-text-muted)' : info ? 'var(--nav-accent)' : ok ? 'var(--nav-success)' : 'var(--nav-critical)'
  const icon = ok === null ? '?' : info ? 'i' : ok ? '✓' : '!'
  return (
    <div className="flex items-start gap-2.5 py-2">
      <span
        className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 mt-0.5"
        style={{ background: color, color: info ? 'var(--nav-accent-ink)' : '#fff' }}
        aria-hidden="true"
      >
        {icon}
      </span>
      <div>
        <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--nav-text-muted)' }}>{label}</div>
        <div className="text-sm font-medium" style={{ color: 'var(--nav-text-primary)' }}>
          {ok === null ? unknownText : ok ? okText : badText}
        </div>
        {children}
      </div>
    </div>
  )
}

/** Мелкая строка под вердиктом: причины, источник, ссылка на ручную проверку. */
function Detail({ children }: { children: ReactNode }) {
  return <div className="text-[12px] mt-0.5" style={{ color: 'var(--nav-text-secondary)' }}>{children}</div>
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold underline-offset-2 hover:underline" style={{ color: 'var(--nav-accent)' }}>
      {children}
    </a>
  )
}

export default function KontragentTool({ lang }: { lang: ToolLang }) {
  const t = kontragentDict[lang]
  const chrome = TOOL_CHROME[lang]
  // Вошедшему блок лимита и «полная карточка» ведут в кабинет (проверка по
  // БИН — поле клиента в /create), а не на /login (15.10.2026).
  const { signedIn } = useToolSession()
  const { setLang } = useLanguage()
  const [bin, setBin] = useState('')
  const [outcome, setOutcome] = useState<Outcome>({ kind: 'idle' })
  // Вкладка «Физлицо · СБ»: только админу и только на русском, пока включён гейт
  // (src/lib/personCheck/config.ts). Всем остальным страница выглядит как раньше.
  const personAllowed = usePersonCheckAccess() && lang === 'ru'
  const [tab, setTab] = useState<'company' | 'person'>('company')
  const showPerson = personAllowed && tab === 'person'
  const valid = isValidBin(bin)
  useToolView('kontragent', lang)
  useToolLimitEvent('kontragent', lang, outcome.kind === 'limit')

  const check = async () => {
    if (!valid || outcome.kind === 'loading') return
    setOutcome({ kind: 'loading' })
    track('tool_kontragent_check', { lang })
    try {
      // Вошедший передаёт токен кабинета: сервер тогда не тратит квартальный лимит по IP
      // (15.12.2026). Без сессии, с ошибкой чтения или невалидным токеном запрос анонимный.
      const headers: Record<string, string> = { 'Content-Type': 'application/json' }
      if (signedIn) {
        try {
          const { supabase } = await import('@/lib/supabase')
          const { data: { session } } = await supabase.auth.getSession()
          if (session?.access_token) headers.Authorization = `Bearer ${session.access_token}`
        } catch { /* анонимный запрос */ }
      }
      const res = await fetch('/api/tools/kontragent', {
        method: 'POST',
        headers,
        body: JSON.stringify({ bin: normalizeBin(bin) }),
      })
      const data = await res.json().catch(() => ({}))
      if (res.status === 429) {
        // rate_limited: часовой/суточный потолок аккаунта у вошедшего, это не «лимит гостя».
        if (data?.error === 'busy' || data?.error === 'rate_limited') { setOutcome({ kind: 'busy' }); return }
        track('tool_kontragent_limit', { lang })
        setOutcome({ kind: 'limit' })
        return
      }
      if (res.status === 503 && data?.unavailable === true) {
        // Реестры не ответили: не «не найдено», и попытка не списана.
        setOutcome({ kind: 'unavailable', remaining: typeof data?.remaining === 'number' ? data.remaining : null })
        return
      }
      if (!res.ok) {
        // Роут отвечает текстом ошибки по-русски; на ru показываем его как
        // есть (как раньше), на kk/en — свой перевод по коду ответа.
        const serverText = typeof data?.error === 'string' && data.error !== 'limit' ? data.error : null
        const message = lang === 'ru' && serverText
          ? serverText
          : res.status === 400 ? t.errInvalidBin
          : res.status === 503 ? t.errUnavailable
          : t.errGeneric
        setOutcome({ kind: 'error', message })
        return
      }
      const remaining = typeof data?.remaining === 'number' ? data.remaining : null
      // Проверка прошла и результат показан (найдена или «не найдена») — это и есть «документ» инструмента.
      logToolEvent('doc', 'kontragent', { lang })
      if (!data?.found) { setOutcome({ kind: 'notFound', remaining }); return }
      setOutcome({ kind: 'found', company: data.company as PublicCompany, remaining })
    } catch {
      setOutcome({ kind: 'error', message: t.errNetwork })
    }
  }

  // QR «Проверить продавца по БИН» на документе ведёт сюда со ссылкой ?bin=<БИН юрлица> (src/lib/docQr.ts):
  // подставляем БИН, а проверку запускает человек кнопкой. Автозапуск на загрузке тратил бы его бесплатную
  // проверку (3 в квартал на IP, общий для офиса за одним адресом) на каждом обновлении страницы и на каждом
  // заходе робота, который открывает ссылку из PDF (ревью 06.11.2026). Некорректный БИН игнорируем.
  const qrPrefilled = useRef(false)
  useEffect(() => {
    if (qrPrefilled.current) return
    qrPrefilled.current = true
    const fromQr = new URLSearchParams(window.location.search).get('bin')
    if (fromQr && isValidBin(fromQr)) setBin(normalizeBin(fromQr))
  }, [])

  const remaining =
    outcome.kind === 'found' || outcome.kind === 'notFound' || outcome.kind === 'unavailable' ? outcome.remaining : null

  // Клик в регистрацию запоминает язык страницы — /login откроется на нём же.
  const signupClick = (event: string, medium: ToolEventMedium) => () => {
    setLang(lang); track(event, { lang, signedIn })
    logToolEvent('cta', 'kontragent', { lang, medium })
  }

  return (
    <div className="min-h-screen" style={{ background: 'var(--nav-bg)' }}>
      <div className="max-w-3xl mx-auto p-4 lg:p-6">
        <div className="flex items-center justify-between gap-3 mb-6">
          <BrandWordmark height={15} />
          <ToolLangSwitch slug="kontragent" lang={lang} />
        </div>

        {/* Плашка «текст проверяется» (реестр: src/lib/kkReview.ts): под шапкой, над заголовком; для ru/en и вне реестра её нет. */}
        {lang === 'kk' && <KkReviewNotice className="mb-4 sm:mb-5" />}

        <h1 className="text-2xl lg:text-3xl font-bold mb-2" style={{ color: 'var(--nav-text-primary)' }}>
          {t.h1}
        </h1>
        <p className="text-sm mb-6" style={{ color: 'var(--nav-text-secondary)' }}>
          {t.intro}
        </p>

        {personAllowed && (
          <div className="flex gap-1 p-1 rounded-2xl mb-4" role="group" aria-label="Кого проверяем" style={{ background: 'var(--nav-surface-glass)' }}>
            {([['company', 'Компания или ИП', 'по БИН'], ['person', 'Физическое лицо · СБ', 'по ИИН']] as const).map(([id, title, sub]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                aria-pressed={tab === id}
                className="flex-1 rounded-xl px-3 py-2.5 min-h-11 text-sm font-semibold transition-colors"
                style={tab === id
                  ? { background: 'var(--nav-surface-chrome)', color: 'var(--nav-text-primary)', boxShadow: '0 1px 2px var(--nav-border)' }
                  : { background: 'transparent', color: 'var(--nav-text-secondary)' }}
              >
                {title}
                <span className="block text-[11px] font-medium" style={{ color: 'var(--nav-text-muted)' }}>{sub}</span>
              </button>
            ))}
          </div>
        )}

        {/* Не размонтируем при смене вкладки: введённый ИИН и результат остаются, повторный запрос к реестрам не нужен. */}
        {/* ph-no-capture: запись сессий PostHog показывает вместо блока заглушку (данные физлиц). */}
        {personAllowed && <div hidden={!showPerson} className="ph-no-capture"><PersonCheckPanel /></div>}

        {!showPerson && (<>
        <div className="nav-glass rounded-2xl p-5 mb-4">
          <label htmlFor="bin" className="text-[11px] font-semibold uppercase tracking-wide block mb-2" style={{ color: 'var(--nav-text-muted)' }}>
            {t.binLabel}
          </label>
          <div className="flex gap-2 flex-wrap">
            <input
              id="bin"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder={t.binPlaceholder}
              value={bin}
              onChange={e => setBin(normalizeBin(e.target.value).slice(0, 12))}
              onKeyDown={e => { if (e.key === 'Enter') check() }}
              className="flex-1 min-w-[200px] rounded-xl px-4 py-3 text-base font-mono tracking-wider outline-none"
              style={{ background: 'var(--nav-surface-glass)', border: '1px solid var(--nav-border)', color: 'var(--nav-text-primary)' }}
            />
            <button
              onClick={check}
              disabled={!valid || outcome.kind === 'loading'}
              className="rounded-xl px-6 py-3 text-sm font-semibold disabled:opacity-50 transition-transform hover:-translate-y-0.5"
              style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}
            >
              {outcome.kind === 'loading' ? t.checking : t.check}
            </button>
          </div>
          {remaining !== null && (
            <div className="text-[11px] mt-2" style={{ color: 'var(--nav-text-muted)' }}>
              {t.remaining(remaining)}
            </div>
          )}
          <TelegramBotCta lang={lang} source="site_kontragent" className="mt-3 pt-3" />
        </div>

        <div aria-live="polite">
          {outcome.kind === 'error' && (
            <div className="nav-glass rounded-2xl p-4 mb-4 text-sm" style={{ color: 'var(--nav-critical)' }}>{outcome.message}</div>
          )}

          {outcome.kind === 'busy' && (
            <div className="nav-glass rounded-2xl p-4 mb-4 text-sm" style={{ color: 'var(--nav-text-secondary)' }}>
              {t.busy}
            </div>
          )}

          {outcome.kind === 'unavailable' && (
            <div className="nav-glass rounded-2xl p-5 mb-4">
              <div className="text-sm font-semibold mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.unavailableTitle}</div>
              <p className="text-[13px]" style={{ color: 'var(--nav-text-secondary)' }}>
                {t.unavailableBody}
              </p>
            </div>
          )}

          {outcome.kind === 'notFound' && (
            <div className="nav-glass rounded-2xl p-5 mb-4">
              <div className="text-sm font-semibold mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.notFoundTitle}</div>
              <p className="text-[13px]" style={{ color: 'var(--nav-text-secondary)' }}>
                {t.notFoundBody}
              </p>
            </div>
          )}

          {outcome.kind === 'limit' && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }}
              className="nav-glass nav-card-accent rounded-2xl p-6 mb-4">
              <div className="text-base font-bold mb-1.5" style={{ color: 'var(--nav-text-primary)' }}>
                {t.limitTitle}
              </div>
              <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>
                {signedIn ? t.limitBodySignedIn : t.limitBody}
              </p>
              <a
                href={signedIn ? signedInToolHref('kontragent', 'limit') : anonymousToolHref('kontragent', 'limit')}
                onClick={signupClick('tool_kontragent_signup_click', 'limit')}
                className="inline-block rounded-xl px-5 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5"
                style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}
              >
                {signedIn ? chrome.ctaSignedInButton : t.limitButton}
              </a>
            </motion.div>
          )}

          {outcome.kind === 'found' && (() => {
            const c = outcome.company
            const registeredAt = formatIsoDate(c.registeredAt)
            const vatSince = formatIsoDate(c.vatRegisteredAt)
            const hasDebt = c.totalArrear !== null && c.totalArrear > 0
            const taxPart = hasDebt && c.taxArrear !== null && c.taxArrear !== c.totalArrear ? formatTenge(c.taxArrear) : null
            // Причины попадания в список и банкротство. unreliableCategories
            // null/нет = не знаем причину; пустой список при «в списке» =
            // причина не распознана, и про банкротство честно сказать нельзя.
            const cats = c.unreliableCategories ?? null
            const reasonText = c.isUnreliable === true && cats ? unreliableCategoriesText(cats, lang) : ''
            const bankruptOk: boolean | null =
              c.isUnreliable === null || cats === null ? null
              : cats.includes('bankrupt') ? false
              : c.isUnreliable === true && cats.length === 0 ? null
              : true
            const regimes = c.taxRegimes ?? null
            const regimeText = regimes
              ? taxRegimesText(regimes, lang, formatIsoDate, { since: t.regime.since, until: t.regime.until })
              : ''
            const enf = c.enforcement ?? null
            const rehab = c.rehabilitation ?? null
            const enfAmount = enf && enf.totalAmount > 0 ? formatTenge(enf.totalAmount) : null
            return (
              <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE }}
                // ph-no-capture стоит только на названии, БИН и списке проверок: кнопка «Следить за БИН» и «Полная карточка» остаются видны в записи сессии (там конверсия).
                className="nav-glass rounded-2xl p-5 mb-4">
                <div className="mb-3">
                  <div className="text-base font-bold ph-no-capture" style={{ color: 'var(--nav-text-primary)' }}>{c.name}</div>
                  <div className="text-[13px] mt-0.5 ph-no-capture" style={{ color: 'var(--nav-text-secondary)' }}>
                    {t.binPrefix} {c.bin}
                    {c.status ? ` · ${t.status(c.status)}` : ''}
                    {registeredAt ? ` · ${c.status && /^зарегистрирован/i.test(c.status) ? t.registeredSince(registeredAt) : t.registered(registeredAt)}` : ''}
                  </div>
                  {c.source === 'kgd' && (
                    <div className="text-[11px] mt-1" style={{ color: 'var(--nav-text-muted)' }}>
                      {t.kgdNote}
                    </div>
                  )}
                  {/* Блок «Следить за этим БИН» стоит в самом низу длинного результата (на телефоне около
                      половины страницы), его почти никто не доскролливал: 0 нажатий за 10 дней при 19 проверивших.
                      Ссылка сверху показывает обещание сразу и прокручивает к блоку. */}
                  <button
                    type="button"
                    onClick={() => {
                      const block = document.querySelector<HTMLElement>('[data-bin-watch]')
                      if (!block) return
                      const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                      block.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' })
                      block.querySelector<HTMLElement>('input')?.focus({ preventScroll: true })
                    }}
                    className="text-[13px] font-semibold text-left mt-2 min-h-11 pr-2"
                    style={{ color: 'var(--nav-accent)', touchAction: 'manipulation' }}
                  >
                    {binWatchDict[lang].cardTitle} ↓
                  </button>
                </div>

                <div className="divide-y ph-no-capture" style={{ borderColor: 'var(--nav-border)' }}>
                  <Verdict
                    ok={c.isUnreliable === null ? null : !c.isUnreliable}
                    label={t.unreliable.label}
                    okText={t.unreliable.ok}
                    badText={t.unreliable.bad}
                    unknownText={t.unknown}
                  >
                    {reasonText && <Detail>{t.unreliable.reasons(reasonText)}</Detail>}
                  </Verdict>
                  <Verdict
                    ok={bankruptOk}
                    label={t.bankruptcy.label}
                    okText={t.bankruptcy.ok}
                    badText={t.bankruptcy.bad}
                    unknownText={t.bankruptcy.unknown}
                  />
                  <Verdict
                    ok={c.isLiquidating === null ? null : !c.isLiquidating}
                    label={t.liquidation.label}
                    okText={t.liquidation.ok}
                    badText={t.liquidation.bad}
                    unknownText={t.unknown}
                  />
                  <Verdict
                    ok={c.totalArrear === null ? null : c.totalArrear <= 0}
                    label={t.arrear.label}
                    okText={t.arrear.ok}
                    badText={hasDebt ? t.arrear.bad(formatTenge(c.totalArrear as number), taxPart) : t.arrear.badGeneric}
                    unknownText={t.arrear.unknown}
                  />
                  <Verdict
                    ok={c.isVatPayer === null ? null : true}
                    label={t.vat.label}
                    okText={c.isVatPayer ? t.vat.payer(vatSince) : t.vat.notPayer}
                    badText=""
                    unknownText={t.vat.unknown}
                  />
                  <Verdict
                    ok={regimes ? true : null}
                    tone="info"
                    label={t.regime.label}
                    okText={regimeText}
                    badText=""
                    unknownText={t.regime.unknown}
                  >
                    {regimes && regimes.some(r => !r.beginDate) && <Detail>{t.regime.datesNote}</Detail>}
                  </Verdict>
                  {c.rehabilitation !== undefined && (
                    <Verdict
                      ok={rehab ? rehab.state !== 'listed' : null}
                      tone={rehab?.state === 'terminated' ? 'info' : undefined}
                      label={t.rehabilitation.label}
                      okText={rehab?.state === 'terminated' ? t.rehabilitation.terminated : t.rehabilitation.ok}
                      badText={t.rehabilitation.bad(rehab ? formatIsoDate(rehab.since ?? null) : null)}
                      unknownText={t.rehabilitation.unknown}
                    >
                      {rehab && <Detail>{t.rehabilitation.note}</Detail>}
                    </Verdict>
                  )}
                  <Verdict
                    ok={enf ? !enf.found : null}
                    label={t.enforcement.label}
                    okText={t.enforcement.ok}
                    badText={enf ? t.enforcement.bad(String(enf.count), String(enf.activeCount), enfAmount, formatIsoDate(enf.earliestStart)) : ''}
                    unknownText={t.enforcement.unknown}
                  >
                    {enf && <Detail>{t.enforcement.asOfNote}</Detail>}
                    {enf && enf.found && isIndividualId(c.bin) && <Detail>{t.enforcement.ipNote}</Detail>}
                    <Detail>
                      {enf ? (
                        <>
                          {t.enforcement.sourcePrefix}
                          <ExternalLink href={AISOIP_DATASET_URL}>{t.enforcement.sourceLink}</ExternalLink>
                        </>
                      ) : (
                        <ExternalLink href={AISOIP_MANUAL_URL}>{t.enforcement.manualLink}</ExternalLink>
                      )}
                    </Detail>
                  </Verdict>
                  {c.rnu !== undefined && (
                    <Verdict
                      ok={c.rnu ? !c.rnu.found : null}
                      label={t.rnu.label}
                      okText={t.rnu.ok}
                      badText={c.rnu ? t.rnu.bad(String(c.rnu.count)) : ''}
                      unknownText={t.rnu.unknown}
                    >
                      {c.rnu && <Detail>{t.rnu.note}</Detail>}
                      <Detail>
                        {t.rnu.sourcePrefix}
                        <ExternalLink href={rnuSourceUrl(c.bin)}>{t.rnu.sourceLink}</ExternalLink>
                      </Detail>
                    </Verdict>
                  )}
                  <div className="flex items-start gap-2.5 py-2">
                    <span
                      className="w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold flex-shrink-0 mt-0.5"
                      style={{ border: '1.5px solid var(--nav-text-muted)', color: 'var(--nav-text-muted)' }}
                      aria-hidden="true"
                    >
                      ↗
                    </span>
                    <div>
                      <div className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: 'var(--nav-text-muted)' }}>{t.permits.label}</div>
                      <Detail>{t.permits.text}</Detail>
                      <Detail>
                        <ExternalLink href={elicenseSearchUrl(c.bin, lang)}>{t.permits.link}</ExternalLink>
                      </Detail>
                    </div>
                  </div>
                </div>

                {/* «Следить за этим БИН»: пока админ-гейт включён, видна только вошедшему админу. */}
                <BinWatchButton
                  bin={c.bin}
                  lang={lang}
                  className="mt-3"
                  onSignInClick={() => { setLang(lang); track('tool_kontragent_watch_click', { lang }); logToolEvent('tool_watch_click', 'kontragent', { lang }) }}
                />

                {c.hasFullCard && (
                  <div className="rounded-xl p-4 mt-3" style={{ background: 'var(--nav-surface-glass)', border: '1px dashed var(--nav-border)' }}>
                    <div className="text-[13px] font-semibold mb-1" style={{ color: 'var(--nav-text-primary)' }}>
                      {signedIn ? t.fullCardTitleSignedIn : t.fullCardTitle}
                    </div>
                    <p className="text-[12px] mb-2.5" style={{ color: 'var(--nav-text-secondary)' }}>
                      {signedIn ? t.fullCardBodySignedIn : t.fullCardBody}
                    </p>
                    <a
                      href={signedIn ? signedInToolHref('kontragent', 'fullcard') : anonymousToolHref('kontragent', 'fullcard')}
                      onClick={signupClick('tool_kontragent_fullcard_click', 'fullcard')}
                      className="text-[13px] font-semibold"
                      style={{ color: 'var(--nav-accent)' }}
                    >
                      {signedIn ? t.fullCardLinkSignedIn : t.fullCardLink}
                    </a>
                  </div>
                )}
              </motion.div>
            )
          })()}
        </div>
        </>)}

        <div className="text-[11px] mb-2" style={{ color: 'var(--nav-text-muted)' }}>
          {t.sources}
        </div>
        <div className="text-[11px] mb-2" style={{ color: 'var(--nav-text-muted)' }}>
          {t.notCheckedNote}{' '}
          <Link
            href={toolGuidePath(NOT_CHECKED_GUIDE_SLUG, lang)}
            hrefLang={lang === 'en' ? 'ru' : lang}
            className="font-semibold"
            style={{ color: 'var(--nav-accent)' }}
          >
            {t.notCheckedLink}
          </Link>
        </div>

        {/* Пояснения к каждому пункту проверки. Обычные <details> — работают без
            JS и видны роботу в серверном HTML; те же вопросы — в FAQPage JSON-LD
            (KontragentFaqJsonLd в page.tsx). */}
        <section aria-labelledby="kontragent-faq" className="mt-8">
          <h2 id="kontragent-faq" className="text-lg font-bold mb-3" style={{ color: 'var(--nav-text-primary)' }}>
            {t.faq.title}
          </h2>
          <div className="nav-glass rounded-2xl px-5 divide-y" style={{ borderColor: 'var(--nav-border)' }}>
            {t.faq.items.map(item => (
              <details key={item.q} className="group py-3.5">
                <summary
                  className="flex items-start justify-between gap-3 cursor-pointer list-none text-sm font-semibold [&::-webkit-details-marker]:hidden"
                  style={{ color: 'var(--nav-text-primary)' }}
                >
                  <span>{item.q}</span>
                  <span
                    aria-hidden="true"
                    className="flex-shrink-0 text-base leading-5 transition-transform group-open:rotate-45"
                    style={{ color: 'var(--nav-text-muted)' }}
                  >
                    +
                  </span>
                </summary>
                <p className="text-[13px] mt-2 leading-relaxed" style={{ color: 'var(--nav-text-secondary)' }}>
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>

        <ToolCta source="kontragent" lang={lang} />

        <div className="mt-6 flex gap-4 flex-wrap">
          <Link href={toolsIndexPath(lang)} className="text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>{chrome.allTools}</Link>
          <Link href={toolGuidePath(GUIDE_SLUG, lang)} hrefLang={lang === 'en' ? 'ru' : lang} className="text-sm font-semibold" style={{ color: 'var(--nav-accent)' }}>{t.guideLink}</Link>
        </div>
      </div>
    </div>
  )
}
