'use client'
// Новый контрагент. БИН заполняет карточку из открытых реестров; без БИН всё вводится руками.

import { useRef, useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import { CrmRpcError, createCounterparty, lookupBin } from '@/lib/crm/client/data'
import type { CounterpartyKind, CrmCounterparty } from '@/lib/crm/client/types'
import { useCrm } from '@/lib/crm/client/useCrm'
import type { KgdRisk } from '@/lib/crm/kgdRisk'
import { CRM_TEXT } from '@/lib/i18n/crm'
import { digitsOnly, validateBinIin } from '@/lib/kzIdentifiers'
import { CrmDialog, Field, GhostButton, KgdBadge, Notice, PrimaryButton, QuietButton, type Tone } from '../ui'

const KINDS: readonly CounterpartyKind[] = ['legal', 'ip', 'person', 'foreign']
const UNIQUE_VIOLATION = '23505'

type Vat = '' | 'yes' | 'no'

export default function CounterpartyForm({
  onClose,
  onCreated,
  onShowExisting,
}: {
  onClose: () => void
  onCreated: (c: CrmCounterparty) => void
  /** Карточка с таким БИН уже заведена: показать её в реестре. */
  onShowExisting: (bin: string) => void
}) {
  const { lang } = useLanguage()
  const { org } = useCrm()
  const t = CRM_TEXT[lang].cp
  const common = CRM_TEXT[lang].common

  const [kind, setKind] = useState<CounterpartyKind>('legal')
  const [bin, setBin] = useState('')
  const [name, setName] = useState('')
  const [vat, setVat] = useState<Vat>('')
  const [country, setCountry] = useState('')
  const [foreignTaxId, setForeignTaxId] = useState('')
  const [address, setAddress] = useState('')
  const [director, setDirector] = useState('')
  // Полоса КГД действительна только для того БИН, по которому её получили.
  const [checked, setChecked] = useState<{ bin: string; risk: KgdRisk } | null>(null)
  const [notice, setNotice] = useState<{ tone: Tone; text: string; existingBin?: string } | null>(null)
  const [busy, setBusy] = useState<'lookup' | 'save' | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const lookup = useRef(0)

  const foreign = kind === 'foreign'
  const binDigits = digitsOnly(bin)
  const binProblem = validateBinIin(bin)
  // Пустой БИН не мешает сохранить; неверный мешает всегда.
  const binError = binProblem && binProblem !== 'empty' ? t.binError[binProblem] : null
  const nameError = name.trim() === '' ? common.required : null
  const countryOk = /^[A-Za-z]{2}$/.test(country.trim())
  const countryError = foreign && !countryOk ? t.countryHint : null
  const risk = !foreign && checked && checked.bin === binDigits ? checked.risk : null

  const fillByBin = async () => {
    const id = ++lookup.current
    setBusy('lookup')
    setNotice(null)
    try {
      const answer = await lookupBin(org.id, binDigits)
      if (id !== lookup.current) return
      if (answer.found) {
        const c = answer.card
        setKind(c.kind)
        setName(c.name)
        setVat(c.isVatPayer === null ? '' : c.isVatPayer ? 'yes' : 'no')
        setAddress(c.address ?? '')
        setDirector(c.director ?? '')
        setChecked({ bin: c.bin, risk: c.kgdRisk })
        setNotice(c.existingId
          ? { tone: 'warn', text: t.existing, existingBin: c.bin }
          : { tone: 'ok', text: t.filled })
      } else if ('rateLimited' in answer) {
        setNotice({ tone: 'warn', text: t.rateLimited })
      } else {
        setNotice({ tone: 'warn', text: answer.unavailable ? t.unavailable : t.notFound })
      }
    } catch {
      if (id === lookup.current) setNotice({ tone: 'bad', text: t.lookupFailed })
    } finally {
      if (id === lookup.current) setBusy(null)
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (busy || nameError || countryError || (!foreign && binError)) return
    setBusy('save')
    setNotice(null)
    try {
      const created = await createCounterparty(org.id, {
        kind,
        name,
        binIin: foreign || binDigits === '' ? null : binDigits,
        country: foreign ? country.trim().toUpperCase() : 'KZ',
        foreignTaxId: foreign ? foreignTaxId.trim() || null : null,
        isResident: !foreign,
        vatPayer: vat === '' ? null : vat === 'yes',
        address: address.trim() || null,
        director: director.trim() || null,
        kgdRisk: risk,
      })
      onCreated(created)
    } catch (err) {
      const code = err instanceof CrmRpcError ? err.code : null
      setNotice({
        tone: 'bad',
        text: code === UNIQUE_VIOLATION ? t.duplicate : code === '42501' ? common.forbidden : common.saveFailed,
      })
      setBusy(null)
    }
  }

  return (
    <CrmDialog title={t.formTitle} closeLabel={common.close} onClose={onClose}>
      <form onSubmit={submit} noValidate className="crm-stack">
        <div className="crm-form-grid">
          <Field label={t.kind} className="crm-full">
            {(control) => (
              <select {...control} value={kind} onChange={(e) => setKind(e.target.value as CounterpartyKind)} className="crm-input">
                {KINDS.map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}
              </select>
            )}
          </Field>

          {!foreign && (
            <div className="crm-full">
              <Field
                label={t.bin}
                hint={t.binHint}
                error={submitted || binDigits.length >= 12 || binProblem === 'chars' ? binError : null}
              >
                {(control) => (
                  <div className="crm-inline">
                    <input
                      {...control}
                      value={bin}
                      onChange={(e) => {
                        setBin(e.target.value)
                        setNotice(null)
                        // Ответ по прежнему номеру больше не нужен
                        lookup.current++
                        setBusy((b) => (b === 'lookup' ? null : b))
                      }}
                      inputMode="numeric"
                      autoComplete="off"
                      spellCheck={false}
                      autoFocus
                      className="crm-input crm-mono"
                    />
                    <GhostButton onClick={fillByBin} disabled={busy !== null || binProblem !== null}>
                      {busy === 'lookup' ? t.filling : t.fillByBin}
                    </GhostButton>
                  </div>
                )}
              </Field>
            </div>
          )}

          <Field label={t.name} error={submitted ? nameError : null} className="crm-full">
            {(control) => (
              <input {...control} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" className="crm-input" />
            )}
          </Field>

          {foreign && (
            <>
              <Field label={t.country} hint={t.countryHint} error={submitted ? countryError : null}>
                {(control) => (
                  <input
                    {...control}
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                    maxLength={2}
                    autoCapitalize="characters"
                    autoComplete="off"
                    spellCheck={false}
                    className="crm-input crm-mono"
                  />
                )}
              </Field>
              <Field label={t.foreignTaxId}>
                {(control) => (
                  <input
                    {...control}
                    value={foreignTaxId}
                    onChange={(e) => setForeignTaxId(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    className="crm-input crm-mono"
                  />
                )}
              </Field>
            </>
          )}

          <Field label={t.vat}>
            {(control) => (
              <select {...control} value={vat} onChange={(e) => setVat(e.target.value as Vat)} className="crm-input">
                <option value="">{t.vatUnknown}</option>
                <option value="yes">{t.vatYes}</option>
                <option value="no">{t.vatNo}</option>
              </select>
            )}
          </Field>
          <Field label={t.director}>
            {(control) => (
              <input {...control} value={director} onChange={(e) => setDirector(e.target.value)} autoComplete="off" className="crm-input" />
            )}
          </Field>
          <Field label={t.address} className="crm-full">
            {(control) => (
              <input {...control} value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="off" className="crm-input" />
            )}
          </Field>
        </div>

        {risk && <div><KgdBadge risk={risk} lang={lang} /></div>}
        {notice && (
          <Notice
            tone={notice.tone}
            actions={notice.existingBin && (
              <QuietButton onClick={() => onShowExisting(notice.existingBin ?? '')}>{t.showExisting}</QuietButton>
            )}
          >
            {notice.text}
          </Notice>
        )}

        <div className="crm-actions">
          <PrimaryButton type="submit" disabled={busy !== null}>{busy === 'save' ? common.saving : common.save}</PrimaryButton>
          <GhostButton onClick={onClose}>{common.cancel}</GhostButton>
        </div>
      </form>
    </CrmDialog>
  )
}
