'use client'
import { useCallback, useEffect, useImperativeHandle, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { useLanguage } from '@/components/LanguageProvider'
import { closeLabel } from '@/lib/a11yLabels'
import { cardPayDict } from '@/lib/i18n/cardPayments'
import { type BillingPeriod } from '@/lib/plans/pricing'
import PaymentMarks from '@/components/PaymentMarks'
import { Sheet, SheetCloseButton } from './Sheet'

// Оплата банковской картой через Freedom Pay (10.12.2026). Страница тарифов вызывает choose()
// при нажатии на кнопку тарифа: если карта доступна этому человеку (ключи мерчанта есть и он админ,
// пока карты не открыты всем), открывается выбор способа «Kaspi Pay / Банковская карта», иначе
// choose() возвращает false и страница идёт прежним путём в Kaspi.
// Возврат с платёжной страницы: /upgrade?card_order=<id>[&card_failed=1]. Оплату подтверждает
// колбэк Freedom Pay на сервер, а не этот возврат: окно лишь опрашивает статус и показывает
// «Оплата прошла» (как у Kaspi).

const BTN_PRIMARY: CSSProperties = { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)', border: '1.5px solid transparent' }
const BTN_OUTLINE: CSSProperties = { border: '1.5px solid var(--nav-accent)', color: 'var(--nav-accent)', background: 'transparent' }
const BTN_GHOST: CSSProperties = { background: 'var(--nav-surface-glass)', color: 'var(--nav-text-secondary)', border: '1px solid var(--nav-border-soft)' }
const PRESS = 'transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0 motion-reduce:transition-none motion-reduce:hover:translate-y-0'

interface Subscription { id: string; plan: 'basic' | 'pro'; billing_period: BillingPeriod; consented_amount: number; card_pan: string | null }
interface Info { enabled: boolean; subscription: Subscription | null }
type ReturnState =
  | { kind: 'checking' }
  | { kind: 'paid'; plan: 'basic' | 'pro'; autoRenew: boolean; subscriptionActive: boolean; card: string | null }
  | { kind: 'failed' }
  | { kind: 'timeout' }

export interface CardChoice {
  planKey: 'basic' | 'pro'
  planName: string
  amount: number
  period: BillingPeriod
  /** Человек выбрал Kaspi: страница продолжает прежний путь (кошелёк, QR, телефон). */
  onKaspi: () => void
}
export interface CardPaymentHandle {
  /** true: открыт выбор способа оплаты; false: карта недоступна, оплачивайте через Kaspi как раньше. */
  choose: (c: CardChoice) => boolean
}

const POLL_MS = 3000
const POLL_MAX = 20
// Если Freedom Pay вернул на failure_url, а колбэк «отказ» ещё не дошёл, ждём столько проверок.
const FAILED_AFTER_POLLS = 3
const RETURN_PARAMS = ['card_order', 'card_failed', 'pg_order_id', 'pg_payment_id', 'pg_salt', 'pg_sig']

async function authHeaders(): Promise<Record<string, string>> {
  const { data: { session } } = await supabase.auth.getSession()
  return { Authorization: `Bearer ${session?.access_token}` }
}

function Tile({ bg, color, children }: { bg: string; color: string; children: ReactNode }) {
  return (
    <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full" style={{ background: bg, color }} aria-hidden="true">
      {children}
    </div>
  )
}

function QrIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.2" /><rect x="13.5" y="3.5" width="7" height="7" rx="1.2" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.2" /><path d="M14 14h2.5v2.5M20.5 14v.01M14 20.5h.01M17 20.5h3.5V18" />
    </svg>
  )
}
function CardIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="2.5" y="5" width="19" height="14" rx="2.5" /><path d="M2.5 10h19M6 15h4" />
    </svg>
  )
}

function MethodTile({ selected, onSelect, icon, title, hint }: {
  selected: boolean; onSelect: () => void; icon: ReactNode; title: string; hint: string
}) {
  return (
    <button type="button" role="radio" aria-checked={selected} onClick={onSelect}
      className="w-full text-left rounded-2xl p-4 min-h-[64px] flex items-center gap-3 transition-colors"
      style={{
        border: `2px solid ${selected ? 'var(--nav-accent)' : 'var(--nav-border-soft)'}`,
        background: selected ? 'var(--nav-accent-soft)' : 'var(--nav-surface-glass)',
      }}>
      <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl"
        style={{ background: 'var(--nav-surface-chrome)', color: selected ? 'var(--nav-accent)' : 'var(--nav-text-secondary)' }}>
        {icon}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold" style={{ color: 'var(--nav-text-primary)' }}>{title}</span>
        <span className="block text-xs mt-0.5" style={{ color: 'var(--nav-text-muted)' }}>{hint}</span>
      </span>
      <span aria-hidden="true" className="flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full"
        style={{ border: `2px solid ${selected ? 'var(--nav-accent)' : 'var(--nav-border)'}` }}>
        {selected && <span className="h-2.5 w-2.5 rounded-full" style={{ background: 'var(--nav-accent)' }} />}
      </span>
    </button>
  )
}

export default function CardPayment({ onPaid, ref }: { onPaid: () => void; ref?: Ref<CardPaymentHandle> }) {
  const router = useRouter()
  const { lang } = useLanguage()
  const t = cardPayDict[lang]
  const [info, setInfo] = useState<Info | null>(null)
  const infoRef = useRef<Info | null>(null)
  const [choice, setChoice] = useState<CardChoice | null>(null)
  const [method, setMethod] = useState<'kaspi' | 'card'>('kaspi')
  const [autoRenew, setAutoRenew] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmOff, setConfirmOff] = useState(false)
  const [offDone, setOffDone] = useState(false)
  const [ret, setRet] = useState<ReturnState | null>(null)
  const onPaidRef = useRef(onPaid)
  useEffect(() => { onPaidRef.current = onPaid })
  useEffect(() => { infoRef.current = info }, [info])

  useImperativeHandle(ref, () => ({
    choose: (c: CardChoice) => {
      if (!infoRef.current?.enabled) return false
      setMethod('kaspi')
      setAutoRenew(false)
      setError('')
      setBusy(false)
      setChoice(c)
      return true
    },
  }), [])

  const loadInfo = useCallback(async () => {
    try {
      const res = await fetch('/api/payment/card/subscription', { headers: await authHeaders() })
      if (!res.ok) { setInfo({ enabled: false, subscription: null }); return }
      setInfo(await res.json())
    } catch {
      setInfo({ enabled: false, subscription: null })
    }
  }, [])

  useEffect(() => { queueMicrotask(() => { void loadInfo() }) }, [loadInfo])

  // Возврат с платёжной страницы: читаем метки из адреса один раз и убираем их.
  const [returnOrder, setReturnOrder] = useState<{ id: string; failedFlag: boolean } | null>(null)
  useEffect(() => {
    // Читаем адрес после первого кадра (на сервере его нет) и не меняем состояние прямо в теле эффекта.
    queueMicrotask(() => {
      try {
        const q = new URLSearchParams(window.location.search)
        const id = q.get('card_order')
        if (!id) return
        setReturnOrder({ id, failedFlag: q.get('card_failed') === '1' })
        setRet({ kind: 'checking' })
        for (const k of RETURN_PARAMS) q.delete(k)
        const rest = q.toString()
        window.history.replaceState(null, '', window.location.pathname + (rest ? `?${rest}` : ''))
      } catch { /* без адреса просто не показываем итог */ }
    })
  }, [])

  useEffect(() => {
    if (!returnOrder) return
    let cancelled = false
    let tries = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = async () => {
      tries++
      try {
        const res = await fetch(`/api/payment/card/status?order=${encodeURIComponent(returnOrder.id)}`, { headers: await authHeaders() })
        const data = res.ok ? await res.json() : null
        if (cancelled) return
        if (data?.status === 'paid') {
          setRet({ kind: 'paid', plan: data.plan, autoRenew: !!data.auto_renew, subscriptionActive: !!data.subscription_active, card: data.card ?? null })
          onPaidRef.current()
          void loadInfo()
          return
        }
        if (data?.status === 'failed' || (returnOrder.failedFlag && tries >= FAILED_AFTER_POLLS)) { setRet({ kind: 'failed' }); return }
        if (data?.status === 'expired' || data?.status === null) { setRet({ kind: 'timeout' }); return }
      } catch { /* повторим на следующем тике */ }
      if (tries >= POLL_MAX) { if (!cancelled) setRet({ kind: 'timeout' }); return }
      timer = setTimeout(tick, POLL_MS)
    }
    void tick()
    return () => { cancelled = true; if (timer) clearTimeout(timer) }
  }, [returnOrder, loadInfo])

  async function payByCard() {
    if (!choice) return
    setError('')
    setBusy(true)
    try {
      const res = await fetch('/api/payment/card/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ plan: choice.planKey, period: choice.period, autoRenew, consent: autoRenew }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.redirect_url) {
        setError(t.errors[data.error as string] ?? t.errors.default)
        setBusy(false)
        return
      }
      window.location.assign(data.redirect_url) // busy остаётся: идёт переход
    } catch {
      setError(t.errors.default)
      setBusy(false)
    }
  }

  function submitChoice() {
    if (!choice) return
    if (method === 'kaspi') {
      const c = choice
      setChoice(null)
      c.onKaspi()
      return
    }
    void payByCard()
  }

  async function turnOff() {
    setConfirmOff(false)
    try {
      const res = await fetch('/api/payment/card/subscription', { method: 'DELETE', headers: await authHeaders() })
      if (res.ok) setOffDone(true)
    } catch { /* останется как было; человек увидит, что подписка на месте */ }
    await loadInfo()
  }

  const sub = info?.subscription ?? null
  const planName = (p: 'basic' | 'pro') => (p === 'pro' ? t.planPro : t.planBasic)
  const amountStr = choice ? choice.amount.toLocaleString('ru-KZ') : ''
  const retTerminal = ret !== null && ret.kind !== 'checking'

  return (
    <>
      {(sub || offDone) && (
        <section className="max-w-xl mx-auto mb-6" aria-label={t.subTitle}>
          {sub && (
            <div className="nav-glass rounded-2xl p-4">
              <div className="font-semibold text-sm mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.subTitle}</div>
              <div className="text-sm mb-3" style={{ color: 'var(--nav-text-secondary)' }}>
                {t.subDetails(planName(sub.plan), sub.consented_amount.toLocaleString('ru-KZ'), sub.billing_period, sub.card_pan)}
              </div>
              {!confirmOff ? (
                <button type="button" onClick={() => setConfirmOff(true)}
                  className="min-h-[44px] px-4 rounded-xl text-sm font-medium" style={BTN_GHOST}>
                  {t.subOff}
                </button>
              ) : (
                <div role="alertdialog" aria-label={t.subOffConfirm}>
                  <p className="text-sm mb-3" style={{ color: 'var(--nav-text-secondary)' }}>{t.subOffConfirm}</p>
                  <div className="flex gap-2">
                    <button type="button" onClick={turnOff} className="flex-1 min-h-[44px] rounded-xl text-sm font-semibold" style={BTN_OUTLINE}>{t.subOffYes}</button>
                    <button type="button" onClick={() => setConfirmOff(false)} className="flex-1 min-h-[44px] rounded-xl text-sm font-medium" style={BTN_GHOST}>{t.subOffKeep}</button>
                  </div>
                </div>
              )}
            </div>
          )}
          {!sub && offDone && (
            <p className="text-sm text-center" style={{ color: 'var(--nav-success)' }} role="status">{t.subOffDone}</p>
          )}
        </section>
      )}

      {choice && (
        <Sheet zClass="z-[70]" labelledBy="pay-method-title" onBackdrop={busy ? undefined : () => setChoice(null)} onEscape={busy ? undefined : () => setChoice(null)}>
          <div className="flex items-center justify-between gap-3 mb-1 -mt-2">
            <div id="pay-method-title" className="font-semibold" style={{ color: 'var(--nav-text-primary)' }}>{t.chooseTitle}</div>
            <SheetCloseButton onClick={() => setChoice(null)} label={closeLabel(lang)} />
          </div>
          <div className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>
            {t.chooseFor(choice.planName, amountStr, choice.period)}
          </div>

          <div role="radiogroup" aria-labelledby="pay-method-title" className="grid gap-2.5">
            <MethodTile selected={method === 'kaspi'} onSelect={() => setMethod('kaspi')} icon={<QrIcon />} title={t.kaspiTitle} hint={t.kaspiHint} />
            <MethodTile selected={method === 'card'} onSelect={() => setMethod('card')} icon={<CardIcon />} title={t.cardTitle} hint={t.cardHint} />
          </div>

          {method === 'card' && (
            <div className="mt-4">
              <label className="flex items-start gap-3 min-h-[44px] cursor-pointer">
                <input type="checkbox" checked={autoRenew} onChange={e => setAutoRenew(e.target.checked)}
                  className="mt-1 h-5 w-5 flex-shrink-0" style={{ accentColor: 'var(--nav-accent)' }} />
                <span className="text-sm font-medium" style={{ color: 'var(--nav-text-primary)' }}>{t.autoLabel}</span>
              </label>
              {autoRenew && (
                <p className="text-xs mt-1 ml-8" style={{ color: 'var(--nav-text-secondary)' }}>{t.autoTerms(amountStr, choice.period)}</p>
              )}
              <div className="mt-3 flex items-center gap-3">
                <PaymentMarks />
                <p className="text-[11px] leading-snug flex-1" style={{ color: 'var(--nav-text-muted)' }}>{t.cardSecure}</p>
              </div>
            </div>
          )}

          {error && <p className="text-xs mt-3" style={{ color: 'var(--nav-critical)' }} role="alert">{error}</p>}

          <button type="button" onClick={submitChoice} disabled={busy}
            className={`mt-5 w-full min-h-[48px] rounded-xl py-3.5 text-sm font-semibold disabled:opacity-60 ${PRESS}`} style={BTN_PRIMARY}>
            {busy ? t.redirecting : method === 'kaspi' ? t.continueKaspi : t.payCard(amountStr)}
          </button>
        </Sheet>
      )}

      {ret && (
        <Sheet zClass="z-[75]" labelledBy="card-result-title"
          onBackdrop={retTerminal ? () => setRet(null) : undefined}
          onEscape={retTerminal ? () => setRet(null) : undefined}>
          <div className="text-center py-4" role="status" aria-live="polite">
            {ret.kind === 'checking' && (
              <>
                <div className="flex justify-center mb-4">
                  <div className="w-10 h-10 border-2 rounded-full animate-spin" style={{ borderColor: 'var(--nav-accent)', borderTopColor: 'transparent' }} aria-hidden="true" />
                </div>
                <div id="card-result-title" className="text-sm" style={{ color: 'var(--nav-text-secondary)' }}>{t.checking}</div>
              </>
            )}
            {ret.kind === 'paid' && (
              <>
                <Tile bg="var(--nav-success-soft)" color="var(--nav-success)">
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                </Tile>
                <div id="card-result-title" className="font-bold text-xl mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.paidTitle}</div>
                <div className="text-sm mb-1" style={{ color: 'var(--nav-text-secondary)' }}>{t.paidBody(planName(ret.plan))}</div>
                {ret.autoRenew && ret.subscriptionActive && (
                  <div className="text-sm mb-1" style={{ color: 'var(--nav-success)' }}>{t.paidAuto(ret.card)}</div>
                )}
                {ret.autoRenew && !ret.subscriptionActive && (
                  <div className="text-xs mb-1" style={{ color: 'var(--nav-text-muted)' }}>{t.autoNotStarted}</div>
                )}
                <button type="button" onClick={() => { setRet(null); router.push('/dashboard') }}
                  className={`mt-5 w-full min-h-[48px] rounded-xl py-3 text-sm font-semibold ${PRESS}`} style={BTN_PRIMARY}>
                  {t.goWork}
                </button>
                <button type="button" onClick={() => setRet(null)}
                  className="mt-2 w-full min-h-[44px] rounded-xl text-sm font-medium" style={{ color: 'var(--nav-text-muted)' }}>
                  {t.close}
                </button>
              </>
            )}
            {ret.kind === 'failed' && (
              <>
                <div id="card-result-title" className="font-bold text-lg mb-1" style={{ color: 'var(--nav-critical)' }}>{t.failedTitle}</div>
                <div className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{t.failedBody}</div>
                <button type="button" onClick={() => setRet(null)}
                  className={`w-full min-h-[48px] rounded-xl py-3 text-sm font-semibold ${PRESS}`} style={BTN_OUTLINE}>
                  {t.retry}
                </button>
              </>
            )}
            {ret.kind === 'timeout' && (
              <>
                <div id="card-result-title" className="font-bold text-lg mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.timeoutTitle}</div>
                <div className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{t.timeoutBody}</div>
                <button type="button" onClick={() => setRet(null)}
                  className="w-full min-h-[44px] rounded-xl text-sm font-medium" style={BTN_GHOST}>
                  {t.close}
                </button>
              </>
            )}
          </div>
        </Sheet>
      )}
    </>
  )
}
