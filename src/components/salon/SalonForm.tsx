'use client'
import type { Lang } from '@/components/LanguageProvider'
import { SALON_SELF_SERVE_TEXT } from '@/lib/i18n/salonSelfServe'
import { emptyWizard, LIMITS, SERVICE_PRESETS, type SalonPresetKey, type WizardInput, type WizardService } from '@/lib/salonSelfServe/wizard'
import { plannerPhoneInput, salonPhoneDisplay } from '@/lib/planner/bookingForm'

// Поля салона для мастера (по шагу на секцию) и для правки (все секции сразу).
export type SalonFormSection = 'salon' | 'services' | 'masters'

export const salonInputCls =
  'w-full min-h-11 rounded-lg px-3 py-2.5 text-sm outline-none transition-colors border border-[color:var(--nav-border)] bg-[color:var(--nav-surface-elevated)] text-[color:var(--nav-text-primary)] focus:border-[color:var(--nav-accent)] focus:ring-2 focus:ring-[color:var(--nav-accent-track)]'
const labelCls = 'block text-xs font-medium mb-1 text-[color:var(--nav-text-secondary)]'
const ghostBtnCls =
  'min-h-11 rounded-lg px-3 text-sm font-medium border border-[color:var(--nav-border)] text-[color:var(--nav-text-primary)] transition-colors hover:border-[color:var(--nav-accent)]'
const PRESET_KEYS: SalonPresetKey[] = ['nails', 'hair', 'brows', 'barber']

export default function SalonForm({
  lang, value, onChange, sections, slug,
}: {
  lang: Lang
  value: WizardInput
  onChange: (v: WizardInput) => void
  sections: SalonFormSection[]
  slug?: { value: string; onChange: (v: string) => void; readOnly?: boolean }
}) {
  const t = SALON_SELF_SERVE_TEXT[lang]
  const set = (patch: Partial<WizardInput>) => onChange({ ...value, ...patch })

  function setService(i: number, patch: Partial<WizardService>) {
    const old = value.services[i]
    const services = value.services.map((s, j) => (j === i ? { ...s, ...patch } : s))
    // Переименование услуги не должно отвязывать её от мастеров.
    const masters = patch.name !== undefined && old && old.name !== patch.name
      ? value.masters.map((m) => ({ ...m, services: m.services.map((x) => (x === old.name ? patch.name! : x)) }))
      : value.masters
    set({ services, masters })
  }

  function removeService(i: number) {
    const gone = value.services[i]?.name
    const services = value.services.filter((_, j) => j !== i)
    set({
      services: services.length ? services : [{ name: '', price: '', duration: '' }],
      masters: value.masters.map((m) => ({ ...m, services: m.services.filter((x) => x !== gone) })),
    })
  }

  function applyPreset(k: SalonPresetKey) {
    const kept = value.services.filter((s) => s.name.trim())
    const have = new Set(kept.map((s) => s.name.trim().toLowerCase()))
    const add = SERVICE_PRESETS[k].filter((s) => !have.has(s.name.toLowerCase()))
    set({ services: [...kept, ...add].slice(0, LIMITS.services) })
  }

  function toggleMasterService(mi: number, serviceName: string) {
    set({
      masters: value.masters.map((m, j) => j !== mi ? m : {
        ...m,
        services: m.services.includes(serviceName) ? m.services.filter((x) => x !== serviceName) : [...m.services, serviceName],
      }),
    })
  }

  const namedServices = value.services.filter((s) => s.name.trim())

  return (
    <div className="space-y-6">
      {sections.includes('salon') && (
        <div className="space-y-4">
          <div>
            <label htmlFor="salon-name" className={labelCls}>{t.fieldName}</label>
            <input id="salon-name" className={salonInputCls} value={value.name} maxLength={LIMITS.name} autoComplete="organization"
              onChange={(e) => set({ name: e.target.value })} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="salon-city" className={labelCls}>{t.fieldCity}</label>
              <input id="salon-city" className={salonInputCls} value={value.city} maxLength={LIMITS.city} autoComplete="address-level2"
                onChange={(e) => set({ city: e.target.value })} />
            </div>
            <div>
              <label htmlFor="salon-phone" className={labelCls}>{t.fieldPhone}</label>
              {/* Как в форме записи планировщика: 8 в начале сразу становится +7, номер идёт как «+7 776 355 51 77».
                  maxLength не ставим: вставка «+7 (776) 355-51-77» длиннее 20 знаков, а результат не длиннее 16. */}
              <input id="salon-phone" type="tel" className={`${salonInputCls} tabular-nums`} value={salonPhoneDisplay(value.phone)} inputMode="tel"
                autoComplete="tel" spellCheck={false} placeholder="+7 777 123 45 67"
                onChange={(e) => set({ phone: plannerPhoneInput(e.target.value) })} />
            </div>
          </div>
          {slug && (
            <div>
              <label htmlFor="salon-slug" className={labelCls}>{t.fieldSlug}</label>
              <input id="salon-slug" className={salonInputCls} value={slug.value} maxLength={32} readOnly={slug.readOnly}
                spellCheck={false} autoCapitalize="none" autoComplete="off"
                onChange={(e) => slug.onChange(e.target.value.toLowerCase())} />
              <p className="mt-1 text-xs text-[color:var(--nav-text-muted)]">{t.slugHint.replace('{slug}', slug.value || 'salon-name')}</p>
            </div>
          )}
        </div>
      )}

      {sections.includes('services') && (
        <div className="space-y-3">
          <div>
            <div className={labelCls}>{t.presetsLabel}</div>
            <div className="flex flex-wrap gap-2">
              {PRESET_KEYS.map((k) => (
                <button key={k} type="button" className={ghostBtnCls} onClick={() => applyPreset(k)}>{t.presets[k]}</button>
              ))}
            </div>
          </div>
          {value.services.map((s, i) => (
            // Телефон: название на всю строку рядом с «×», цена и минуты под ним (на 375 px в одну строку
            // название сжималось до ~100 px). С 640 px всё в одну строку, как было.
            <div key={i} className="grid grid-cols-[1fr_1fr_auto] sm:grid-cols-[1fr_6.5rem_4.5rem_auto] gap-2 items-end max-sm:pb-3 max-sm:border-b max-sm:border-[color:var(--nav-border-soft)] max-sm:last-of-type:border-b-0">
              <div className="col-span-2 sm:col-span-1">
                <label htmlFor={`svc-name-${i}`} className={labelCls}>{t.serviceName}</label>
                <input id={`svc-name-${i}`} className={salonInputCls} value={s.name} maxLength={LIMITS.serviceName}
                  onChange={(e) => setService(i, { name: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`svc-price-${i}`} className={labelCls}>{t.servicePrice}</label>
                <input id={`svc-price-${i}`} className={`${salonInputCls} tabular-nums`} value={s.price} inputMode="numeric" maxLength={15}
                  onChange={(e) => setService(i, { price: e.target.value })} />
              </div>
              <div>
                <label htmlFor={`svc-dur-${i}`} className={labelCls}>{t.serviceDuration}</label>
                <input id={`svc-dur-${i}`} className={`${salonInputCls} tabular-nums`} value={s.duration} inputMode="numeric" maxLength={4}
                  onChange={(e) => setService(i, { duration: e.target.value })} />
              </div>
              <button type="button" className={`${ghostBtnCls} col-start-3 row-start-1 sm:col-start-auto sm:row-start-auto`}
                aria-label={`${t.remove}: ${s.name || t.serviceName}`} onClick={() => removeService(i)}>×</button>
            </div>
          ))}
          {value.services.length < LIMITS.services && (
            <button type="button" className={ghostBtnCls}
              onClick={() => set({ services: [...value.services, { name: '', price: '', duration: '' }] })}>{t.addService}</button>
          )}
        </div>
      )}

      {sections.includes('masters') && (
        <div className="space-y-3">
          <p className="text-sm text-[color:var(--nav-text-secondary)]">{t.mastersHint}</p>
          {value.masters.map((m, mi) => (
            <div key={mi} className="rounded-xl border border-[color:var(--nav-border)] p-3 space-y-2">
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <label htmlFor={`master-${mi}`} className={labelCls}>{t.masterName}</label>
                  <input id={`master-${mi}`} className={salonInputCls} value={m.name} maxLength={LIMITS.masterName}
                    onChange={(e) => set({ masters: value.masters.map((x, j) => (j === mi ? { ...x, name: e.target.value } : x)) })} />
                </div>
                <button type="button" className={ghostBtnCls} aria-label={`${t.remove}: ${m.name || t.masterName}`}
                  onClick={() => set({ masters: value.masters.filter((_, j) => j !== mi) })}>×</button>
              </div>
              {namedServices.length > 0 && (
                <div className="flex flex-wrap gap-x-4 gap-y-1">
                  {namedServices.map((s) => (
                    <label key={s.name} className="inline-flex items-center gap-2 min-h-11 text-sm text-[color:var(--nav-text-primary)]">
                      <input type="checkbox" className="h-4 w-4 accent-[color:var(--nav-accent)]" checked={m.services.includes(s.name)}
                        onChange={() => toggleMasterService(mi, s.name)} />
                      {s.name}
                    </label>
                  ))}
                </div>
              )}
            </div>
          ))}
          {value.masters.length < LIMITS.masters && (
            <button type="button" className={ghostBtnCls}
              onClick={() => set({ masters: [...value.masters, { name: '', services: [] }] })}>{t.addMaster}</button>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="salon-hours" className={labelCls}>{t.fieldHours}</label>
              <input id="salon-hours" className={salonInputCls} value={value.workingHours} maxLength={LIMITS.hours} placeholder={t.hoursPlaceholder}
                onChange={(e) => set({ workingHours: e.target.value })} />
            </div>
            <div>
              <label htmlFor="salon-break" className={labelCls}>{t.fieldBreak}</label>
              {/* В черновике, сохранённом до появления поля, значения нет. */}
              <input id="salon-break" className={`${salonInputCls} tabular-nums`} value={value.breakMinutes ?? emptyWizard().breakMinutes} inputMode="numeric" autoComplete="off" maxLength={3}
                onChange={(e) => { const n = e.target.value.replace(/\D/g, ''); set({ breakMinutes: Number(n) > LIMITS.breakMinutes ? String(LIMITS.breakMinutes) : n }) }} />
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
