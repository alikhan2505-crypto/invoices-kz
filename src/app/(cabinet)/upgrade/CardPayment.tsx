'use client'
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { useLanguage } from '@/components/LanguageProvider'
import { cardPayDict } from '@/lib/i18n/cardPayments'
import { PLAN_PRICES, type BillingPeriod } from '@/lib/plans/pricing'

// Оплата банковской картой через Freedom Pay (10.12.2026). Блок виден, только если сервер
// ответил enabled (ключи мерчанта есть и человек админ, пока карты не открыты всем).
// Возврат с платёжной страницы: /upgrade?card_order=<id>[&card_failed=1]. Оплату подтверждает
// колбэк Freedom Pay на сервер, а не этот возврат: страница лишь опрашивает статус и показывает
// крупную карточку «Оплата прошла» (как у Kaspi).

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

const POLL_MS = 3000
const POLL_MAX = 20
// Если Freedom Pay вернул на failure_url, а колбэк «отказ» ещё не дошёл, ждём столько проверок.
const FAILED_AFTER_POLLS = 3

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

export default function CardPayment({ period, currentPlan, onPaid }: {
  period: BillingPeriod
  /** Действующий платный тариф ('basic' | 'pro') или другое значение. Нужен для «Продлить» и чтобы не предлагать Базовый поверх Про. */
  currentPlan: string
  /** Оплата подтверждена: страница перечитает свой тариф. */
  onPaid: () => void
}) {
  const router = useRouter()
  const { lang } = useLanguage()
  const t = cardPayDict[lang]
  const [info, setInfo] = useState<Info | null>(null) // null: ещё грузим, ничего не рисуем
  const [autoRenew, setAutoRenew] = useState(false)
  const [busy, setBusy] = useState<'basic' | 'pro' | null>(null)
  const [error, setError] = useState('')
  const [confirmOff, setConfirmOff] = useState(false)
  const [offDone, setOffDone] = useState(false)
  const [ret, setRet] = useState<ReturnState | null>(null)
  const sectionRef = useRef<HTMLElement>(null)
  const onPaidRef = useRef(onPaid)
  useEffect(() => { onPaidRef.current = onPaid })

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
        q.delete('card_order'); q.delete('card_failed')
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

  // Итог оплаты стоит ниже тарифов: после возврата прокручиваем к нему, иначе его не видно.
  const retKind = ret?.kind
  useEffect(() => {
    if (!retKind) return
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    sectionRef.current?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
  }, [retKind])

  async function pay(plan: 'basic' | 'pro') {
    setError('')
    setBusy(plan)
    try {
      const res = await fetch('/api/payment/card/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(await authHeaders()) },
        body: JSON.stringify({ plan, period, autoRenew, consent: autoRenew }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.redirect_url) {
        setError(t.errors[data.error as string] ?? t.errors.default)
        setBusy(null)
        return
      }
      window.location.assign(data.redirect_url) // busy остаётся: идёт переход
    } catch {
      setError(t.errors.default)
      setBusy(null)
    }
  }

  async function turnOff() {
    setConfirmOff(false)
    try {
      const res = await fetch('/api/payment/card/subscription', { method: 'DELETE', headers: await authHeaders() })
      if (res.ok) setOffDone(true)
    } catch { /* останется как было; человек увидит, что подписка на месте */ }
    await loadInfo()
  }

  if (!info && !ret) return null
  const sub = info?.subscription ?? null
  if (!ret && info && !info.enabled && !sub) return null

  const planName = (p: 'basic' | 'pro') => (p === 'pro' ? t.planPro : t.planBasic)
  const amountFor = (p: 'basic' | 'pro') => PLAN_PRICES[p][period].toLocaleString('ru-KZ')

  return (
    <section ref={sectionRef} className="max-w-xl mx-auto mb-6" aria-labelledby="card-pay-title">
      {ret && (
        <div className="nav-glass nav-card-accent rounded-2xl p-5 mb-4 text-center" role="status" aria-live="polite" style={{ boxShadow: 'var(--nav-card-glow)' }}>
          {ret.kind === 'checking' && (
            <div className="text-sm py-3" style={{ color: 'var(--nav-text-secondary)' }}>{t.checking}</div>
          )}
          {ret.kind === 'paid' && (
            <>
              <Tile bg="var(--nav-success-soft)" color="var(--nav-success)">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
              </Tile>
              <div className="font-bold text-xl mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.paidTitle}</div>
              <div className="text-sm mb-1" style={{ color: 'var(--nav-text-secondary)' }}>{t.paidBody(planName(ret.plan))}</div>
              {ret.autoRenew && ret.subscriptionActive && (
                <div className="text-sm mb-1" style={{ color: 'var(--nav-success)' }}>{t.paidAuto(ret.card)}</div>
              )}
              {ret.autoRenew && !ret.subscriptionActive && (
                <div className="text-xs mb-1" style={{ color: 'var(--nav-text-muted)' }}>{t.autoNotStarted}</div>
              )}
              <button type="button" onClick={() => router.push('/dashboard')}
                className={`mt-4 w-full min-h-[48px] rounded-xl py-3 text-sm font-semibold ${PRESS}`} style={BTN_PRIMARY}>
                {t.goWork}
              </button>
            </>
          )}
          {ret.kind === 'failed' && (
            <>
              <div className="font-bold text-lg mb-1" style={{ color: 'var(--nav-critical)' }}>{t.failedTitle}</div>
              <div className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{t.failedBody}</div>
              <button type="button" onClick={() => setRet(null)}
                className={`w-full min-h-[48px] rounded-xl py-3 text-sm font-semibold ${PRESS}`} style={BTN_OUTLINE}>
                {t.retry}
              </button>
            </>
          )}
          {ret.kind === 'timeout' && (
            <>
              <div className="font-bold text-lg mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.timeoutTitle}</div>
              <div className="text-sm" style={{ color: 'var(--nav-text-secondary)' }}>{t.timeoutBody}</div>
            </>
          )}
        </div>
      )}

      {sub && (
        <div className="nav-glass rounded-2xl p-4 mb-4">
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
        <p className="text-sm text-center mb-4" style={{ color: 'var(--nav-success)' }} role="status">{t.subOffDone}</p>
      )}

      {info?.enabled && (
        <div className="nav-glass rounded-2xl p-4">
          <h2 id="card-pay-title" className="font-bold text-base mb-1" style={{ color: 'var(--nav-text-primary)' }}>{t.title}</h2>
          <p className="text-xs mb-4" style={{ color: 'var(--nav-text-muted)' }}>{t.subtitle}</p>

          <label className="flex items-start gap-3 min-h-[44px] mb-1 cursor-pointer">
            <input type="checkbox" checked={autoRenew} onChange={e => setAutoRenew(e.target.checked)}
              className="mt-1 h-5 w-5 flex-shrink-0" style={{ accentColor: 'var(--nav-accent)' }} />
            <span className="text-sm font-medium" style={{ color: 'var(--nav-text-primary)' }}>{t.autoLabel}</span>
          </label>

          <div className="grid gap-3 mt-3">
            {(['pro', 'basic'] as const)
              .filter(p => !(p === 'basic' && currentPlan === 'pro'))
              .map(p => (
                <div key={p}>
                  <button type="button" onClick={() => pay(p)} disabled={busy !== null}
                    className={`w-full min-h-[48px] rounded-xl py-3 text-sm font-semibold disabled:opacity-60 ${PRESS}`}
                    style={p === 'pro' ? BTN_PRIMARY : BTN_OUTLINE}>
                    {busy === p ? t.redirecting : `${t.payButton(currentPlan === p, planName(p))} · ${amountFor(p)} ₸`}
                  </button>
                  {autoRenew && (
                    <p className="text-xs mt-1.5 px-1" style={{ color: 'var(--nav-text-secondary)' }}>{t.autoTerms(amountFor(p), period)}</p>
                  )}
                </div>
              ))}
          </div>
          {error && <p className="text-xs mt-3" style={{ color: 'var(--nav-critical)' }} role="alert">{error}</p>}
        </div>
      )}
    </section>
  )
}
