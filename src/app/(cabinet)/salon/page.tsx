'use client'
import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useLanguage } from '@/components/LanguageProvider'
import PageContainer from '@/components/PageContainer'
import PageHeader from '@/components/PageHeader'
import Skeleton from '@/components/Skeleton'
import LoadErrorCard from '@/components/LoadErrorCard'
import SalonNotAvailable from '@/components/salon/SalonNotAvailable'
import { SALON_SELF_SERVE_TEXT } from '@/lib/i18n/salonSelfServe'
import { NotSignedIn, loadSalonMe, openPlanner, salonFetch, type SalonMe } from '@/lib/salonSelfServe/client'
import type { JourneyStep } from '@/lib/salonSelfServe/journey'

const cardCls = 'rounded-2xl border border-[color:var(--nav-border)] p-5'
const primaryCls = 'inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold disabled:opacity-60'
const primaryStyle = { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }
const ghostCls = 'inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-medium border border-[color:var(--nav-border)] text-[color:var(--nav-text-primary)]'

async function loadAll(): Promise<{ me: SalonMe; steps: JourneyStep[]; agentWizard: boolean }> {
  const me = await loadSalonMe()
  if (!me.available) return { me, steps: [], agentWizard: false }
  const res = await salonFetch('/api/salon/journey')
  if (!res.ok) throw new Error(`journey ${res.status}`)
  const journey = await res.json()
  return { me, steps: journey.steps ?? [], agentWizard: journey.agentWizard === true }
}

export default function SalonHomePage() {
  const router = useRouter()
  const { lang } = useLanguage()
  const t = SALON_SELF_SERVE_TEXT[lang]
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading')
  const [me, setMe] = useState<SalonMe | null>(null)
  const [steps, setSteps] = useState<JourneyStep[]>([])
  // Открыт ли мастер ИИ-агента этому владельцу (решает сервер).
  const [agentWizard, setAgentWizard] = useState(false)
  const [opening, setOpening] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  // Состояние меняется только в колбэках промиса: первая загрузка идёт с 'loading' из useState,
  // повтор ставит 'loading' сам (onRetry).
  const load = () =>
    loadAll()
      .then((r) => { setMe(r.me); setSteps(r.steps); setAgentWizard(r.agentWizard); setState('ready') })
      .catch((e: unknown) => {
        if (e instanceof NotSignedIn) { router.replace('/login?next=/salon'); return }
        setState('error')
      })

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function goPlanner(slug: string) {
    setOpening(true)
    setNotice(null)
    try {
      if ((await openPlanner(slug)) === 'ok') {
        router.push(`/planner/${slug}`)
        return
      }
      setNotice(t.openFailed)
    } catch {
      setNotice(t.openFailed)
    } finally {
      setOpening(false)
    }
  }

  const site = me?.site ?? null
  const tabletUrl = site ? `https://invoices.kz/planner/${site.slug}` : ''

  async function copyTablet() {
    try {
      await navigator.clipboard.writeText(tabletUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* без буфера обмена ссылка видна текстом */ }
  }

  const stateLabel = (s: JourneyStep['state']) =>
    s === 'done' ? t.stateDone : s === 'next' ? t.stateNext : s === 'soon' ? t.stateSoon : ''
  const stateColor = (s: JourneyStep['state']) =>
    s === 'done' ? 'var(--nav-success)' : s === 'next' ? 'var(--nav-accent)' : 'var(--nav-text-muted)'

  // Кнопка только у незавершённых открытых шагов. Шаг «Планировщик» своей кнопки не имеет:
  // «Создать» и «Открыть» уже есть в карточке над списком, второй такой же кнопки не нужно.
  function stepAction(step: JourneyStep) {
    if (step.state === 'soon' || step.state === 'done' || step.key === 'planner') return null
    if (step.key === 'first_booking' && site) {
      return <button type="button" disabled={opening} onClick={() => void goPlanner(site.slug)} className={step.state === 'next' ? primaryCls : ghostCls}
        style={step.state === 'next' ? primaryStyle : undefined}>{t.openPlanner}</button>
    }
    if (step.key === 'agent') {
      return <Link href={agentWizard ? '/ai-agent/setup?template=salon' : '/ai-agent/overview'} className={step.state === 'next' ? primaryCls : ghostCls}
        style={step.state === 'next' ? primaryStyle : undefined}>{t.connectAgent}</Link>
    }
    return null
  }

  return (
    <PageContainer variant="wide">
      <PageHeader title={t.homeTitle} subtitle={t.homeSubtitle} />
      {state === 'loading' && (
        <div className="space-y-3"><Skeleton className="h-28 w-full" /><Skeleton className="h-64 w-full" /></div>
      )}
      {state === 'error' && <LoadErrorCard onRetry={() => { setState('loading'); void load() }} />}
      {state === 'ready' && me && !me.available && <SalonNotAvailable lang={lang} />}
      {state === 'ready' && me?.available && (
        <div className="space-y-5">
          {site ? (
            <section className={`${cardCls} space-y-4`} style={{ background: 'var(--nav-surface-glass)' }}>
              <h2 className="text-lg font-semibold text-[color:var(--nav-text-primary)]">{site.salon.name}</h2>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={opening} onClick={() => void goPlanner(site.slug)} className={primaryCls} style={primaryStyle}>
                  {t.openPlanner}
                </button>
                <Link href="/salon/settings" className={ghostCls}>{t.editSalon}</Link>
              </div>
              {notice && <p role="alert" className="text-sm text-[color:var(--nav-critical)]">{notice}</p>}
              <div className="space-y-1">
                <div className="text-xs font-medium text-[color:var(--nav-text-secondary)]">{t.tabletLabel}</div>
                <div className="flex flex-wrap items-center gap-2">
                  <code className="text-sm break-all text-[color:var(--nav-text-primary)]">{tabletUrl}</code>
                  <button type="button" onClick={() => void copyTablet()} className={ghostCls}>{copied ? t.copied : t.copy}</button>
                </div>
                <p className="text-xs text-[color:var(--nav-text-muted)]">{t.tabletHint}</p>
              </div>
            </section>
          ) : (
            <section className={`${cardCls} space-y-3`} style={{ background: 'var(--nav-surface-glass)' }}>
              <h2 className="text-lg font-semibold text-[color:var(--nav-text-primary)]">{t.emptyTitle}</h2>
              <p className="text-sm text-[color:var(--nav-text-secondary)]">{t.emptyText}</p>
              <Link href="/salon/new" className={primaryCls} style={primaryStyle}>{t.emptyCta}</Link>
            </section>
          )}

          <section className={`${cardCls} space-y-1`}>
            <h2 className="text-base font-semibold mb-2 text-[color:var(--nav-text-primary)]">{t.journeyTitle}</h2>
            <ol className="divide-y divide-[color:var(--nav-border-soft)]">
              {steps.map((step) => (
                <li key={step.key} className={`py-3 flex flex-wrap items-center gap-3 ${step.state === 'soon' ? 'opacity-60' : ''}`}>
                  <span aria-hidden="true" className="h-2.5 w-2.5 rounded-full flex-shrink-0" style={{ background: stateColor(step.state) }} />
                  <div className="min-w-0 flex-1 basis-56">
                    <div className="text-sm font-medium text-[color:var(--nav-text-primary)]">
                      {t.steps[step.key].title}
                      {stateLabel(step.state) && (
                        <span className="ml-2 text-xs font-normal" style={{ color: stateColor(step.state) }}>{stateLabel(step.state)}</span>
                      )}
                    </div>
                    <div className="text-sm text-[color:var(--nav-text-secondary)]">{t.steps[step.key].text}</div>
                  </div>
                  {stepAction(step)}
                </li>
              ))}
            </ol>
          </section>
        </div>
      )}
    </PageContainer>
  )
}
