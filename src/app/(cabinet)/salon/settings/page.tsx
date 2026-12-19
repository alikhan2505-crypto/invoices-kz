'use client'
import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { useLanguage } from '@/components/LanguageProvider'
import PageContainer from '@/components/PageContainer'
import PageHeader from '@/components/PageHeader'
import Skeleton from '@/components/Skeleton'
import LoadErrorCard from '@/components/LoadErrorCard'
import SalonForm from '@/components/salon/SalonForm'
import SalonNotAvailable from '@/components/salon/SalonNotAvailable'
import { SALON_SELF_SERVE_TEXT, salonErrorText } from '@/lib/i18n/salonSelfServe'
import { NotSignedIn, loadSalonMe, salonFetch, type SalonMe } from '@/lib/salonSelfServe/client'
import { wizardFromSalon, type WizardInput } from '@/lib/salonSelfServe/wizard'

export default function SalonSettingsPage() {
  const router = useRouter()
  const { lang } = useLanguage()
  const t = SALON_SELF_SERVE_TEXT[lang]
  const [state, setState] = useState<'loading' | 'error' | 'closed' | 'ready'>('loading')
  const [form, setForm] = useState<WizardInput | null>(null)
  const [slug, setSlug] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null)

  function applyMe(me: SalonMe) {
    if (!me.available) { setState('closed'); return }
    if (!me.site) { router.replace('/salon/new'); return }
    setForm(wizardFromSalon(me.site.salon))
    setSlug(me.site.slug)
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

  async function save() {
    if (!form) return
    setBusy(true)
    setMessage(null)
    try {
      const res = await salonFetch('/api/salon', { method: 'PATCH', body: JSON.stringify(form) })
      const json = await res.json().catch(() => ({}))
      setMessage(res.ok ? { ok: true, text: t.saved } : { ok: false, text: salonErrorText(t, json.error) })
    } catch (e) {
      if (e instanceof NotSignedIn) { router.replace('/login?next=/salon'); return }
      setMessage({ ok: false, text: t.errors.internal })
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageContainer variant="narrow">
      <PageHeader title={t.settingsTitle} subtitle={t.settingsSubtitle} backHref="/salon" />
      {state === 'loading' && (
        <div className="space-y-3"><Skeleton className="h-11 w-full" /><Skeleton className="h-11 w-full" /><Skeleton className="h-32 w-full" /></div>
      )}
      {state === 'error' && <LoadErrorCard onRetry={() => { setState('loading'); void load() }} />}
      {state === 'closed' && <SalonNotAvailable lang={lang} />}
      {state === 'ready' && form && (
        <div className="space-y-5">
          <SalonForm lang={lang} value={form} onChange={setForm} sections={['salon', 'services', 'masters']}
            slug={{ value: slug, onChange: () => {}, readOnly: true }} />
          {message && (
            <p role={message.ok ? 'status' : 'alert'} className="text-sm"
              style={{ color: message.ok ? 'var(--nav-success)' : 'var(--nav-critical)' }}>{message.text}</p>
          )}
          <button type="button" disabled={busy} onClick={() => void save()}
            className="min-h-11 rounded-lg px-5 text-sm font-semibold disabled:opacity-60"
            style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}>
            {busy ? t.saving : t.save}
          </button>
        </div>
      )}
    </PageContainer>
  )
}
