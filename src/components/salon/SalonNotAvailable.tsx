'use client'
import type { Lang } from '@/components/LanguageProvider'
import { SALON_SELF_SERVE_TEXT } from '@/lib/i18n/salonSelfServe'

// Путь пока закрыт для этого аккаунта: честно говорим «по заявке» и ведём на лендинг салонов.
export default function SalonNotAvailable({ lang }: { lang: Lang }) {
  const t = SALON_SELF_SERVE_TEXT[lang]
  return (
    <div className="rounded-2xl border border-[color:var(--nav-border)] p-5 space-y-3" style={{ background: 'var(--nav-surface-glass)' }}>
      <h2 className="text-base font-semibold text-[color:var(--nav-text-primary)]">{t.notAvailableTitle}</h2>
      <p className="text-sm text-[color:var(--nav-text-secondary)]">{t.notAvailableText}</p>
      <a href="https://salon.invoices.kz" className="inline-flex min-h-11 items-center rounded-lg px-4 text-sm font-semibold"
        style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}>{t.notAvailableCta}</a>
    </div>
  )
}
