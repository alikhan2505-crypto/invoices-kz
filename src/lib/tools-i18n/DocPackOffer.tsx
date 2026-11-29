'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DOC_PACK } from '@/lib/plans/pricing'
import type { ToolLang } from '@/lib/tools-i18n'
import { logToolEvent } from '@/lib/tools-i18n/toolEvents'
import { fetchQuota, type DocQuota } from '@/lib/tools-i18n/docQuota'

// Разовый пакет «10 документов за 990 ₸» прямо в блоке лимита КП, АВР и накладной
// (решение основателя 29.11.2026). Только для вошедшего без Про: покупка — обычная
// строка payment_requests (plan 'docs10') через /api/payment/create, статус — через
// /api/payment/status (он же начисляет пакет, см. settlePlanPayment.ts). После оплаты окно
// показывает остаток (читает квоту инструмента само), а onPaid зовётся при закрытии окна:
// он перечитывает квоту инструмента, блок лимита исчезает вместе с этой кнопкой, и если
// позвать его раньше, окно «Оплачено» пропало бы, не успев показаться.
//
// Окно рисуется порталом в document.body: в WebKit элемент с backdrop-filter становится
// containing block для position: fixed (правило invoices-kz-ui, раздел 2).

type Tool = 'kp' | 'avr' | 'nakladnaya'

const QUOTA_URL: Record<Tool, string> = {
  kp: '/api/tools/kp/quota',
  avr: '/api/tools/doc-quota?tool=avr',
  nakladnaya: '/api/tools/doc-quota?tool=nakladnaya',
}

const DICT = {
  ru: {
    buy: (n: number, price: string) => `Купить ${n} документов за ${price} ₸`,
    note: (n: number) => `Без подписки: ${n} КП, АВР или накладных здесь, в бесплатных инструментах, на 3 месяца.`,
    title: (n: number) => `Пакет: ${n} документов`,
    creating: 'Создаём оплату…',
    scan: 'Отсканируйте код камерой в приложении Kaspi или откройте Kaspi на этом телефоне.',
    openKaspi: 'Открыть Kaspi',
    waiting: 'Ждём оплату. Окно само увидит её.',
    paid: (n: number, until: string) => `Оплачено. В пакете ${n} документов, действуют до ${until}.`,
    continue: 'Продолжить',
    expired: 'Код оплаты устарел.',
    retry: 'Получить новый код',
    rateLimited: 'Слишком много попыток. Подождите минуту и попробуйте снова.',
    error: 'Не получилось создать оплату. Попробуйте ещё раз.',
    close: 'Закрыть',
    left: (n: number, until: string) => `Из пакета осталось: ${n}, до ${until}`,
  },
  kk: {
    buy: (n: number, price: string) => `${n} құжатты ${price} ₸-ге сатып алу`,
    note: (n: number) => `Жазылымсыз: осы тегін құралдарда 3 ай бойы ${n} КҰ, ОЖА немесе жүкқұжат жасауға болады.`,
    title: (n: number) => `${n} құжаттан тұратын пакет`,
    creating: 'Төлем жасалып жатыр…',
    scan: 'Кодты Kaspi қосымшасында камерамен сканерлеңіз немесе осы телефонда Kaspi-ді ашыңыз.',
    openKaspi: 'Kaspi ашу',
    waiting: 'Төлемді күтіп тұрмыз. Төлем түскенін терезе автоматты түрде анықтайды.',
    paid: (n: number, until: string) => `Төлем жасалды. Пакеттегі ${n} құжат ${until} күніне дейін жарамды.`,
    continue: 'Жалғастыру',
    expired: 'Төлем кодының мерзімі аяқталды.',
    retry: 'Жаңа код алу',
    rateLimited: 'Тым көп әрекет жасадыңыз. Бір минут күтіп, қайтадан көріңіз.',
    error: 'Төлемді жасау мүмкін болмады. Қайталап көріңіз.',
    close: 'Жабу',
    left: (n: number, until: string) => `Қалғаны: ${n} құжат. ${until} дейін жарамды.`,
  },
  en: {
    buy: (n: number, price: string) => `Buy ${n} documents for ${price} ₸`,
    note: (n: number) => `No subscription: ${n} quotes, acts or delivery notes here in the free tools, valid for 3 months.`,
    title: (n: number) => `Pack: ${n} documents`,
    creating: 'Creating the payment…',
    scan: 'Scan the code with the camera in the Kaspi app, or open Kaspi on this phone.',
    openKaspi: 'Open Kaspi',
    waiting: 'Waiting for the payment. This window will notice it by itself.',
    paid: (n: number, until: string) => `Paid. Your pack has ${n} documents, valid until ${until}.`,
    continue: 'Continue',
    expired: 'The payment code has expired.',
    retry: 'Get a new code',
    rateLimited: 'Too many attempts. Wait a minute and try again.',
    error: 'Could not create the payment. Please try again.',
    close: 'Close',
    left: (n: number, until: string) => `Left in your pack: ${n}, until ${until}`,
  },
} as const

const LOCALE: Record<ToolLang, string> = { ru: 'ru-RU', kk: 'kk-KZ', en: 'en-GB' }

export function formatPackDate(iso: string | null | undefined, lang: ToolLang): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  // kk: в браузерах нет казахских названий месяцев (выходит «2027 M02 27»), а «ақпан дейін»
  // ещё и требует падежа, поэтому цифрами. ru/en: без года («до 27 февраля 2027 г..»
  // давало двойную точку), пакет живёт 90 дней.
  if (lang === 'kk') return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Almaty' })
  return d.toLocaleDateString(LOCALE[lang], { day: 'numeric', month: 'long', timeZone: 'Asia/Almaty' })
}

/** Строка под кнопкой «Создать», когда документ берётся из пакета. null — пакета нет. */
export function packLeftText(lang: ToolLang, quota: DocQuota | null): string | null {
  if (!quota || quota.remaining > 0 || !((quota.credits ?? 0) > 0)) return null
  return DICT[lang].left(quota.credits!, formatPackDate(quota.creditsUntil, lang))
}

type Phase =
  | { kind: 'creating' }
  | { kind: 'qr'; link: string; orderId: string; qr: string }
  | { kind: 'paid'; credits: number | null; until: string | null }
  | { kind: 'expired' }
  | { kind: 'error'; message: string }

async function session() {
  const { supabase } = await import('@/lib/supabase')
  const { data } = await supabase.auth.getSession()
  return data.session
}

export function DocPackButton({ tool, lang, onPaid }: { tool: Tool; lang: ToolLang; onPaid: () => Promise<DocQuota | null | void> }) {
  const t = DICT[lang]
  const price = DOC_PACK.price.toLocaleString('ru-KZ')
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<Phase>({ kind: 'creating' })
  const closeRef = useRef<HTMLButtonElement>(null)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const startedRef = useRef(0)
  // Текущая фаза для close(): обработчик Escape создаётся один раз при открытии окна.
  const phaseRef = useRef<Phase['kind']>('creating')
  useEffect(() => { phaseRef.current = phase.kind }, [phase])

  const stopPolling = () => { if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null } }

  const finishPaid = useCallback(async () => {
    stopPolling()
    const q = await fetchQuota(QUOTA_URL[tool])
    setPhase({ kind: 'paid', credits: q && typeof q.credits === 'number' ? q.credits : null, until: q ? q.creditsUntil ?? null : null })
  }, [tool])

  const check = useCallback(async (orderId: string) => {
    try {
      const s = await session()
      if (!s) return
      const res = await fetch(`/api/payment/status?order_id=${encodeURIComponent(orderId)}`, {
        cache: 'no-store', headers: { Authorization: `Bearer ${s.access_token}` },
      })
      const data = await res.json().catch(() => null) as { status?: string } | null
      if (data?.status === 'paid' || data?.status === 'activated') await finishPaid()
      else if (data?.status === 'expired' || data?.status === 'failed' || data?.status === 'rejected') { stopPolling(); setPhase({ kind: 'expired' }) }
    } catch { /* сеть: следующий тик */ }
  }, [finishPaid])

  const create = useCallback(async () => {
    stopPolling()
    setPhase({ kind: 'creating' })
    try {
      const s = await session()
      if (!s) { setPhase({ kind: 'error', message: t.error }); return }
      const post = () => fetch('/api/payment/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.access_token}` },
        body: JSON.stringify({ userId: s.user.id, plan: DOC_PACK.key }),
      })
      type CreateResponse = { qr_token?: string; ext_tran_id?: string; error?: string; plan?: string } | null
      let res = await post()
      let data = await res.json().catch(() => null) as CreateResponse
      // Сервер засчитал висевшую оплату ДРУГОЙ покупки (тарифа): пакет ещё не куплен — просим QR снова.
      if (data?.error === 'already_paid' && data.plan !== DOC_PACK.key) {
        res = await post()
        data = await res.json().catch(() => null) as CreateResponse
      }
      if (!res.ok || !data?.qr_token || !data.ext_tran_id) {
        if (data?.error === 'already_paid' && data.plan === DOC_PACK.key) { await finishPaid(); return }
        setPhase({ kind: 'error', message: res.status === 429 ? t.rateLimited : t.error })
        return
      }
      const QRCode = (await import('qrcode')).default
      const qr = await QRCode.toDataURL(data.qr_token, { width: 220, margin: 1 }).catch(() => '')
      const orderId = data.ext_tran_id
      setPhase({ kind: 'qr', link: data.qr_token, orderId, qr })
      startedRef.current = Date.now()
      pollRef.current = setInterval(() => {
        // Код Kaspi живёт минуты: через 10 минут перестаём спрашивать, статус сам скажет «устарел».
        if (Date.now() - startedRef.current > 10 * 60_000) { stopPolling(); setPhase({ kind: 'expired' }); return }
        void check(orderId)
      }, 4000)
    } catch {
      setPhase({ kind: 'error', message: t.error })
    }
  }, [check, finishPaid, t])

  // Вернулись из приложения Kaspi: проверяем сразу, не дожидаясь тика.
  useEffect(() => {
    if (!open || phase.kind !== 'qr') return
    const orderId = phase.orderId
    const onVisible = () => { if (document.visibilityState === 'visible') void check(orderId) }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [open, phase, check])

  useEffect(() => {
    if (!open) return
    closeRef.current?.focus()
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close() }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  useEffect(() => () => stopPolling(), [])

  function start() {
    logToolEvent('cta', tool, { lang, medium: 'pack' })
    setOpen(true)
    void create()
  }

  function close() {
    stopPolling()
    setOpen(false)
    if (phaseRef.current === 'paid') void onPaid()
  }

  const muted = { color: 'var(--nav-text-secondary)' }
  const primary = { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }

  return (
    <>
      <button type="button" onClick={start}
        className="inline-block rounded-xl px-5 py-2.5 text-sm font-semibold transition-transform hover:-translate-y-0.5 min-h-[44px]"
        style={primary}>
        {t.buy(DOC_PACK.count, price)}
      </button>
      <p className="text-[11px] mt-2 mb-3" style={muted}>{t.note(DOC_PACK.count)}</p>
      {open && typeof document !== 'undefined' && createPortal(
        <div className="fixed inset-0 z-[1000] flex items-center justify-center p-4" style={{ background: 'rgba(15, 17, 23, 0.55)', overscrollBehavior: 'contain' }}
          onClick={e => { if (e.target === e.currentTarget) close() }}>
          <div role="dialog" aria-modal="true" aria-labelledby="doc-pack-title"
            className="w-full max-w-sm rounded-2xl p-6 relative"
            style={{ background: 'var(--nav-bg)', border: '1px solid var(--nav-border)' }}>
            <button ref={closeRef} type="button" onClick={close} aria-label={t.close}
              className="absolute top-2 right-2 w-11 h-11 rounded-full flex items-center justify-center text-lg"
              style={{ color: 'var(--nav-text-secondary)' }}>×</button>
            <h2 id="doc-pack-title" className="text-base font-bold mb-1 pr-10" style={{ color: 'var(--nav-text-primary)' }}>{t.title(DOC_PACK.count)}</h2>
            <div className="text-2xl font-bold tabular-nums mb-4" style={{ color: 'var(--nav-text-primary)' }}>{price} ₸</div>

            <div aria-live="polite">
              {phase.kind === 'creating' && <p className="text-sm" style={muted}>{t.creating}</p>}

              {phase.kind === 'qr' && (
                <div className="flex flex-col items-center text-center">
                  {phase.qr && <img src={phase.qr} alt="" width={220} height={220} className="rounded-lg mb-3" style={{ background: '#fff' }} />}
                  <p className="text-sm mb-3" style={muted}>{t.scan}</p>
                  <a href={phase.link} target="_blank" rel="noopener noreferrer"
                    className="w-full rounded-xl px-5 py-3 text-sm font-semibold text-center min-h-[44px]" style={primary}>{t.openKaspi}</a>
                  <p className="text-[11px] mt-3" style={muted}>{t.waiting}</p>
                </div>
              )}

              {phase.kind === 'paid' && (
                <div>
                  <p className="text-sm mb-4" style={{ color: 'var(--nav-success)' }}>
                    {t.paid(phase.credits && phase.credits > 0 ? phase.credits : DOC_PACK.count, formatPackDate(phase.until, lang))}
                  </p>
                  <button type="button" onClick={close} className="w-full rounded-xl px-5 py-3 text-sm font-semibold min-h-[44px]" style={primary}>{t.continue}</button>
                </div>
              )}

              {phase.kind === 'expired' && (
                <div>
                  <p className="text-sm mb-4" style={muted}>{t.expired}</p>
                  <button type="button" onClick={() => void create()} className="w-full rounded-xl px-5 py-3 text-sm font-semibold min-h-[44px]" style={primary}>{t.retry}</button>
                </div>
              )}

              {phase.kind === 'error' && (
                <div>
                  <p role="alert" className="text-sm mb-4" style={{ color: 'var(--nav-critical)' }}>{phase.message}</p>
                  <button type="button" onClick={() => void create()} className="w-full rounded-xl px-5 py-3 text-sm font-semibold min-h-[44px]" style={primary}>{t.retry}</button>
                </div>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  )
}
