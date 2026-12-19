'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { supabase } from '@/lib/supabase'
import { useLanguage } from '@/components/LanguageProvider'
import PageContainer from '@/components/PageContainer'
import PageHeader from '@/components/PageHeader'
import Skeleton from '@/components/Skeleton'
import LoadErrorCard from '@/components/LoadErrorCard'
import SalonForm from '@/components/salon/SalonForm'
import SalonNotAvailable from '@/components/salon/SalonNotAvailable'
import { SALON_SELF_SERVE_TEXT, salonErrorText } from '@/lib/i18n/salonSelfServe'
import { NotSignedIn, loadSalonMe, salonFetch, type SalonMe } from '@/lib/salonSelfServe/client'
import { slugFromName } from '@/lib/salonSelfServe/slug'
import { emptyWizard, type WizardInput } from '@/lib/salonSelfServe/wizard'

// Черновик мастера в браузере: обновление страницы ввод не теряет (обёрнуто в try/catch,
// в приватном режиме просто не сохраняется).
const DRAFT_KEY = 'salon_wizard_draft'

function readDraft(): { form: WizardInput; slug: string; slugEdited: boolean } | null {
  try {
    const raw = localStorage.getItem(DRAFT_KEY)
    if (!raw) return null
    const d = JSON.parse(raw)
    return d && typeof d === 'object' && d.form && Array.isArray(d.form.services) ? d : null
  } catch {
    return null
  }
}

export default function NewSalonPage() {
  const router = useRouter()
  const { lang } = useLanguage()
  const t = SALON_SELF_SERVE_TEXT[lang]
  const [state, setState] = useState<'loading' | 'error' | 'closed' | 'ready'>('loading')
  const [step, setStep] = useState(0)
  const [form, setForm] = useState<WizardInput>(emptyWizard())
  const [slug, setSlug] = useState('')
  const [slugEdited, setSlugEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  async function applyMe(me: SalonMe) {
    if (!me.available) { setState('closed'); return }
    if (me.site) { router.replace('/salon'); return }
    const draft = readDraft()
    if (draft) {
      setForm(draft.form)
      setSlug(draft.slug)
      setSlugEdited(draft.slugEdited)
    } else {
      // Телефон салона подставляем из профиля, если он там есть.
      const { data: { user } } = await supabase.auth.getUser()
      if (user) {
        const { data } = await supabase.from('profiles').select('phone').eq('id', user.id).maybeSingle()
        const phone = typeof data?.phone === 'string' ? data.phone.slice(0, 20) : ''
        if (phone) setForm((f) => ({ ...f, phone }))
      }
    }
    setState('ready')
  }

  function applyError(e: unknown) {
    if (e instanceof NotSignedIn) { router.replace('/login?next=/salon'); return }
    setState('error')
  }

  // Состояние меняется только в колбэках промиса: первая загрузка идёт с 'loading' из useState,
  // повтор ставит 'loading' сам (onRetry).
  const load = () => loadSalonMe().then(applyMe).catch(applyError)

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (state !== 'ready') return
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, slug, slugEdited })) } catch { /* без черновика */ }
  }, [state, form, slug, slugEdited])

  // Пока человек не трогал адрес, он следует за названием.
  const shownSlug = slugEdited ? slug : (form.name.trim() ? slugFromName(form.name) : '')

  function stepError(n: number): string | null {
    if (n === 0 && !form.name.trim()) return t.needName
    if (n === 1 && !form.services.some((s) => s.name.trim() && /^\d[\d\s]*$/.test(s.price.trim()))) return t.needService
    return null
  }

  function goNext() {
    const err = stepError(step)
    setMessage(err)
    if (!err) setStep((s) => Math.min(2, s + 1))
  }

  async function submit() {
    const err = stepError(0) ?? stepError(1)
    if (err) { setMessage(err); return }
    setBusy(true)
    setMessage(null)
    try {
      const res = await salonFetch('/api/salon', {
        method: 'POST',
        body: JSON.stringify({ ...form, ...(slugEdited && slug.trim() ? { slug: slug.trim() } : {}) }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && typeof json.slug === 'string') {
        try { localStorage.removeItem(DRAFT_KEY) } catch { /* ничего */ }
        router.push(`/planner/${json.slug}`)
        return
      }
      if (json.error === 'already_has_salon') { router.replace('/salon'); return }
      if (json.error === 'bad_name') setStep(0)
      if (json.error === 'bad_slug' || json.error === 'slug_taken') { setStep(0); setSlugEdited(true); setSlug(shownSlug) }
      if (json.error === 'bad_services') setStep(1)
      setMessage(salonErrorText(t, json.error))
    } catch (e) {
      if (e instanceof NotSignedIn) { router.replace('/login?next=/salon'); return }
      setMessage(t.errors.internal)
    } finally {
      setBusy(false)
    }
  }

  const sections = (['salon', 'services', 'masters'] as const)[step]
  const primaryCls = 'min-h-11 rounded-lg px-5 text-sm font-semibold disabled:opacity-60'
  const primaryStyle = { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }

  return (
    <PageContainer variant="narrow">
      <PageHeader title={t.wizardTitle} subtitle={t.wizardSubtitle} backHref="/salon" />
      {state === 'loading' && (
        <div className="space-y-3"><Skeleton className="h-6 w-40" /><Skeleton className="h-11 w-full" /><Skeleton className="h-11 w-full" /></div>
      )}
      {state === 'error' && <LoadErrorCard onRetry={() => { setState('loading'); void load() }} />}
      {state === 'closed' && <SalonNotAvailable lang={lang} />}
      {state === 'ready' && (
        <div className="space-y-5">
          <div className="flex items-center gap-2 text-xs text-[color:var(--nav-text-secondary)]">
            <span>{t.stepOf.replace('{n}', String(step + 1))}</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-[color:var(--nav-text-primary)]">{t.stepNames[step]}</span>
          </div>
          <SalonForm
            lang={lang}
            value={form}
            onChange={setForm}
            sections={[sections]}
            slug={step === 0 ? { value: shownSlug, onChange: (v) => { setSlugEdited(true); setSlug(v) } } : undefined}
          />
          {message && <p role="alert" className="text-sm text-[color:var(--nav-critical)]">{message}</p>}
          <div className="flex gap-2 justify-between">
            <button type="button" disabled={step === 0 || busy} onClick={() => { setMessage(null); setStep((s) => Math.max(0, s - 1)) }}
              className="min-h-11 rounded-lg px-4 text-sm font-medium border border-[color:var(--nav-border)] text-[color:var(--nav-text-primary)] disabled:opacity-40">
              {t.back}
            </button>
            {step < 2 ? (
              <button type="button" onClick={goNext} className={primaryCls} style={primaryStyle}>{t.next}</button>
            ) : (
              <button type="button" disabled={busy} onClick={() => void submit()} className={primaryCls} style={primaryStyle}>
                {busy ? t.creating : t.create}
              </button>
            )}
          </div>
        </div>
      )}
    </PageContainer>
  )
}
