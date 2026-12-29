'use client'
import type { MouseEvent, ReactNode, Ref } from 'react'
import type { AiAgentSetupDict } from '@/lib/i18n/aiAgentSetup'
import type { AiAgentFormsDict } from '@/lib/i18n/aiAgentForms'
import type { TemplateKey } from '@/lib/aiAgent/agentTemplates'
import { freeText, FIELD_LIMITS } from '@/lib/aiAgent/businessProfile'
import { businessStepComplete, MIN_BUSINESS_DESCRIPTION_CHARS } from '@/lib/aiAgent/setupWizard'
import { plannerPhoneInput } from '@/lib/planner/bookingForm'
import type { AboutForm } from './aboutForm'
import { CheckIcon, INPUT_CLS, LINK_CLS, PRIMARY_BTN, PRIMARY_STYLE, SECONDARY_BTN } from './wizardUi'

// Шаг 2 «О вас»: название, телефон, адрес, часы и описание. Сохраняет и
// переходит дальше SetupWizard, здесь только форма и подсказки под шаблон.

export type KaspiShop = { id: string; name: string; isActive: boolean }
export type LeaveHandler = (e: MouseEvent<HTMLAnchorElement>, href: string) => void

const LABEL_CLS = 'text-sm font-medium mb-1 block'

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className={LABEL_CLS} style={{ color: 'var(--nav-text-primary)' }}>
        {label}{hint && <span className="font-normal" style={{ color: 'var(--nav-text-muted)' }}>{` (${hint})`}</span>}
      </span>
      {children}
    </label>
  )
}

export default function AboutStep({ headingRef, ...p }: {
  s: AiAgentSetupDict
  tf: AiAgentFormsDict
  headingRef: Ref<HTMLHeadingElement>
  // null: по полям агента шаблон не узнать, тогда «не выбран» и «Выбрать».
  template: TemplateKey | null
  form: AboutForm
  onChange: (patch: Partial<AboutForm>) => void
  // Связанный салон: что агент знает из планировщика. null: не связан.
  // readFailed: салон сейчас не прочитался, пустым его не называем.
  linkedSalon: { services: number; masters: number; hours: string; readFailed: boolean } | null
  // Салона нет и владелец ещё не сказал «Продолжить без планировщика».
  askPlanner: boolean
  onSkipPlanner: () => void
  // Свой салон есть, но с агентом не связан: предложить связать.
  link: { busy: boolean; error: string | null; onLink: () => void } | null
  shop: KaspiShop | null
  shops: KaspiShop[]
  shopId: string
  onShopId: (id: string) => void
  requisitesReady: boolean
  hrefs: { salonNew: string; salonSettings: string; requisites: string }
  onLeave: LeaveHandler
  saving: boolean
  saveError: string | null
  canNext: boolean
  onBack: () => void
  onNext: () => void
}) {
  const { s, tf, form, onChange, template, linkedSalon } = p
  const textStyle = { color: 'var(--nav-text-primary)' }
  // На цветных карточках акцентный цвет не проходит по контрасту (3–4,3 к 1),
  // поэтому ссылка цвета текста и с подчёркиванием.
  // Привязка и сохранение пишут в одну строку агента: пока идёт одно, другое ждёт.
  const locked = p.saving || !!p.link?.busy
  const link = (href: string, label: string) => (
    <a href={href} onClick={e => p.onLeave(e, href)} aria-disabled={locked || undefined} className={`${LINK_CLS} underline`} style={textStyle}>{label}</a>
  )

  const heading = (
    <>
      <h2 ref={headingRef} tabIndex={-1} className="text-xl font-bold mb-1 outline-none" style={textStyle}>{s.aboutTitle}</h2>
      {/* С /salon и по ссылке с шаблоном шаг 1 пропускается: выбор должен быть виден и здесь. */}
      <div className="flex items-center gap-3 mt-2 mb-3">
        <p id="setup-template" className="min-w-0 break-words text-sm" style={{ color: 'var(--nav-text-secondary)' }}>
          {`${s.templateLabel}: `}<span className="font-semibold" style={textStyle}>{template ? s.templates[template].title : s.templateNone}</span>
        </p>
        <button type="button" onClick={p.onBack} disabled={locked} aria-describedby="setup-template" className={`${SECONDARY_BTN} flex-shrink-0`} style={textStyle}>{template ? s.templateChange : s.templateChoose}</button>
      </div>
      {!p.askPlanner && <p className="text-sm mb-4" style={{ color: 'var(--nav-text-secondary)' }}>{s.aboutText}</p>}
    </>
  )

  if (p.askPlanner) return (
    <div>
      {heading}
      <div className="nav-glass nav-card-accent rounded-2xl p-5 mt-4">
        <h3 className="text-base font-semibold" style={textStyle}>{s.noSalonTitle}</h3>
        <p className="text-sm mt-1" style={{ color: 'var(--nav-text-secondary)' }}>{s.noSalonText}</p>
        <div className="flex flex-col sm:flex-row gap-2 mt-4">
          <a href={p.hrefs.salonNew} onClick={e => p.onLeave(e, p.hrefs.salonNew)} className={PRIMARY_BTN} style={PRIMARY_STYLE}>{s.noSalonCreate}</a>
          <button type="button" onClick={p.onSkipPlanner} className={SECONDARY_BTN} style={textStyle}>{s.noSalonContinue}</button>
        </div>
        <p className="text-sm mt-3" style={{ color: 'var(--nav-text-muted)' }}>{s.noSalonNote}</p>
      </div>
      <div role="alert" className="text-sm mt-3 empty:hidden" style={{ color: 'var(--nav-critical)' }}>{p.saveError}</div>
      <div className="mt-4">
        <button type="button" onClick={p.onBack} disabled={locked} className={SECONDARY_BTN} style={textStyle}>{s.back}</button>
      </div>
    </div>
  )

  // Описание обязательно, пока агенту неоткуда больше узнать о бизнесе.
  const salonKnown = !!linkedSalon && (linkedSalon.readFailed || linkedSalon.services > 0)
  const descOptional = !!p.shop || salonKnown
  // Та же мера, что у businessStepComplete: иначе счётчик уходил в минус.
  const descLen = freeText(form.text).trim().length
  const enough = businessStepComplete(form.text, false)

  return (
    <div>
      {heading}

      {linkedSalon && (
        <div className="rounded-2xl p-4 mb-3 flex items-start gap-3" style={{ background: 'var(--nav-success-soft)' }}>
          <span className="mt-1" style={{ color: 'var(--nav-success)' }}><CheckIcon /></span>
          <div className="min-w-0">
            <div className="text-sm font-semibold" style={textStyle}>{s.salonLinkedTitle}</div>
            {!linkedSalon.readFailed && (
              <p className="text-sm mt-0.5" style={{ color: 'var(--nav-text-secondary)' }}>
                {linkedSalon.services > 0 ? s.salonLinkedCounts(linkedSalon.services, linkedSalon.masters) : s.salonLinkedEmpty}
              </p>
            )}
            {link(p.hrefs.salonSettings, s.salonEditLink)}
          </div>
        </div>
      )}
      {p.link && (
        <div className="rounded-2xl p-4 mb-3" style={{ background: 'var(--nav-accent-soft)' }}>
          <h3 className="text-sm font-semibold" style={textStyle}>{s.linkSalonTitle}</h3>
          <p className="text-sm mt-0.5" style={textStyle}>{s.linkSalonText}</p>
          <button type="button" onClick={p.link.onLink} disabled={locked} aria-busy={p.link.busy || undefined} className={`${PRIMARY_BTN} mt-3`} style={PRIMARY_STYLE}>
            {p.link.busy ? s.linkSalonBusy : s.linkSalonButton}
          </button>
          <div role="alert" className="text-sm mt-2 empty:hidden" style={{ color: 'var(--nav-critical)' }}>{p.link.error}</div>
        </div>
      )}
      {template === 'salon' && !linkedSalon && !p.link && (
        <div className="rounded-2xl p-4 mb-3" style={{ background: 'var(--nav-accent-soft)' }}>
          <p className="text-sm" style={textStyle}>{s.noSalonNote}</p>
          {link(p.hrefs.salonNew, s.noSalonCreate)}
        </div>
      )}
      {p.shop && (
        <div className="rounded-2xl p-4 mb-3 flex items-start gap-3" style={{ background: 'var(--nav-success-soft)' }}>
          <span className="mt-1" style={{ color: 'var(--nav-success)' }}><CheckIcon /></span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold" style={textStyle}>{s.kaspiCardTitle}</div>
            <p className="text-sm mt-0.5" style={{ color: 'var(--nav-text-secondary)' }}>{s.kaspiCardText(p.shop.name)}</p>
            {p.shops.length > 1 && (
              <label className="block mt-2">
                <span className={LABEL_CLS} style={textStyle}>{s.kaspiStoreLabel}</span>
                <select value={p.shopId} onChange={e => p.onShopId(e.target.value)} className={INPUT_CLS} style={{ ...textStyle, background: 'var(--nav-surface-chrome)' }}>
                  <option value="">{tf.kaspiShopDefaultOption}</option>
                  {p.shops.map(sh => <option key={sh.id} value={sh.id}>{sh.name}{sh.isActive ? tf.kaspiShopActiveSuffix : ''}</option>)}
                </select>
              </label>
            )}
          </div>
        </div>
      )}

      <div className="nav-glass nav-card-accent rounded-2xl p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label={s.nameLabel}>
            <input className={INPUT_CLS} style={textStyle} maxLength={120} autoComplete="organization"
              aria-describedby={form.name.trim() ? undefined : 'setup-name-hint'}
              value={form.name} onChange={e => onChange({ name: e.target.value })} />
            {!form.name.trim() && <span id="setup-name-hint" className="block text-sm mt-1" style={{ color: 'var(--nav-text-muted)' }}>{s.nameNeeded}</span>}
          </Field>
          <Field label={s.phoneLabel}>
            <input className={INPUT_CLS} style={textStyle} type="tel" inputMode="tel" autoComplete="tel" spellCheck={false} placeholder="+7 777 123 45 67"
              value={form.phone} onChange={e => onChange({ phone: plannerPhoneInput(e.target.value) })} />
          </Field>
          <Field label={s.addressLabel}>
            <input className={INPUT_CLS} style={textStyle} maxLength={FIELD_LIMITS.address} autoComplete="street-address" placeholder={s.addressPlaceholder}
              value={form.address} onChange={e => onChange({ address: e.target.value })} />
          </Field>
          {linkedSalon?.hours ? (
            <div className="min-w-0">
              <div className={LABEL_CLS} style={textStyle}>
                {s.hoursLabel}<span className="font-normal" style={{ color: 'var(--nav-text-muted)' }}>{` (${s.hoursFromPlanner})`}</span>
              </div>
              <p className="sm:min-h-11 sm:flex sm:items-center text-sm break-words" style={textStyle}>{linkedSalon.hours}</p>
            </div>
          ) : !linkedSalon?.readFailed && (
            <Field label={s.hoursLabel}>
              <input className={INPUT_CLS} style={textStyle} maxLength={FIELD_LIMITS.hours} placeholder={s.hoursPlaceholder}
                value={form.hours} onChange={e => onChange({ hours: e.target.value })} />
            </Field>
          )}
        </div>
        <div>
          <Field label={s.descLabel} hint={descOptional ? s.optional : undefined}>
            <textarea className={`${INPUT_CLS} min-h-[140px]`} style={textStyle} placeholder={salonKnown ? s.descSalonPlaceholder : s.descPlaceholder[template ?? 'other']} aria-describedby="setup-desc-hint"
              value={form.text} onChange={e => onChange({ text: e.target.value })} />
          </Field>
          <div id="setup-desc-hint" className="text-sm mt-1" style={{ color: enough && !salonKnown ? 'var(--nav-success)' : 'var(--nav-text-muted)' }}>
            {salonKnown ? s.descSalonHint : enough ? s.descEnough : descOptional ? null : s.descMore(MIN_BUSINESS_DESCRIPTION_CHARS - descLen)}
          </div>
          {/* Скринридеру только пересечение порога, а не каждое нажатие. */}
          {!descOptional && (
            <div className="sr-only" role="status" aria-live="polite">{enough ? s.descEnough : s.descReachedShort(MIN_BUSINESS_DESCRIPTION_CHARS)}</div>
          )}
        </div>
      </div>

      {/* Агент связанного салона записывает, а счета из диалога не выставляет. */}
      {!linkedSalon && (
        <div className="mt-3 text-sm" style={{ color: 'var(--nav-text-muted)' }}>
          <p>{s.invoicesNote}</p>
          {!p.requisitesReady && link(p.hrefs.requisites, s.invoicesFillLink)}
        </div>
      )}

      <div role="alert" className="text-sm mt-3 empty:hidden" style={{ color: 'var(--nav-critical)' }}>{p.saveError}</div>
      <div className="flex items-center justify-between gap-3 mt-4">
        <button type="button" onClick={p.onBack} disabled={locked} className={SECONDARY_BTN} style={textStyle}>{s.back}</button>
        <button type="button" onClick={p.onNext} disabled={locked || !p.canNext} className={PRIMARY_BTN} style={PRIMARY_STYLE}>
          {p.saving ? tf.savingButton : s.next}
        </button>
      </div>
    </div>
  )
}
