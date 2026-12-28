'use client'
import { useLanguage } from '@/components/LanguageProvider'
import { invoiceFlowDict } from '@/lib/i18n/invoiceFlow'
import { KNP_SERVICES_DEFAULT } from '@/lib/invoiceTax'

// Поле КНП счёта: одно на /create и /invoice/[id]/edit (№ 43, 29.12.2026), те же 14 кодов и
// подсказки. value пусто = код не выбран: список просит выбрать, под ним emptyHint (почему пусто
// и что делать, решает страница). Что писать в счёт, тоже решает страница.
export default function KnpField({ id, value, onChange, emptyHint }: {
  id: string
  value: string
  onChange: (code: string) => void
  emptyHint: string
}) {
  const { lang } = useLanguage()
  const t = invoiceFlowDict[lang]
  const hint = !value ? emptyHint : value === KNP_SERVICES_DEFAULT ? t.knpHintServices : ''
  const hintId = id + '-hint'
  return (
    <>
      <label htmlFor={id} className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.knpLabel}</label>
      <select id={id} className="w-full rounded-lg px-3 py-2.5 text-sm outline-none transition-colors border border-[color:var(--nav-border)] focus:border-[color:var(--nav-accent)] focus:ring-2 focus:ring-[color:var(--nav-accent-track)]"
        value={value} onChange={e => onChange(e.target.value)} aria-describedby={hint ? hintId : undefined}>
        {!value && <option value="" disabled>{t.knpPlaceholder}</option>}
        {t.knpOptions.map(opt => <option key={opt.value} value={opt.value}>{opt.label}</option>)}
      </select>
      {hint && (
        <div id={hintId} className="text-[11px] leading-snug mt-1" style={{ color: value ? 'var(--nav-text-muted)' : 'var(--nav-warning)' }}>{hint}</div>
      )}
    </>
  )
}
