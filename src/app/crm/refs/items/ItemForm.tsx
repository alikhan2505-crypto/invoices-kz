'use client'
// Новая позиция номенклатуры. Счёт учёта подставляется по виду, но его можно поменять.

import { useState } from 'react'
import { useLanguage } from '@/components/LanguageProvider'
import { CrmRpcError, createItem } from '@/lib/crm/client/data'
import type { CrmItem, CrmUnit } from '@/lib/crm/client/types'
import { useCrm } from '@/lib/crm/client/useCrm'
import type { ItemKind, StockAccountCode, VatRateCode } from '@/lib/crm/types'
import { CRM_TEXT } from '@/lib/i18n/crm'
import { CrmDialog, Field, GhostButton, Notice, PrimaryButton } from '../../ui'
import { accountName, unitName } from '../../names'

const KINDS: readonly ItemKind[] = ['goods', 'material', 'product', 'service']
const RATES: readonly VatRateCode[] = ['vat16', 'vat0', 'novat']
const STOCK_ACCOUNTS: readonly StockAccountCode[] = ['1310', '1320', '1330']

// У услуги остатка нет; колонка в базе обязательна, поэтому остаётся значение по умолчанию.
const ACCOUNT_BY_KIND: Record<ItemKind, StockAccountCode> = {
  goods: '1330',
  material: '1310',
  product: '1320',
  service: '1330',
}

export default function ItemForm({
  units,
  onClose,
  onCreated,
}: {
  units: readonly CrmUnit[]
  onClose: () => void
  onCreated: (item: CrmItem) => void
}) {
  const { lang } = useLanguage()
  const { org, accounts } = useCrm()
  const t = CRM_TEXT[lang].items
  const common = CRM_TEXT[lang].common

  const [name, setName] = useState('')
  const [kind, setKind] = useState<ItemKind>('goods')
  const [account, setAccount] = useState<StockAccountCode>(ACCOUNT_BY_KIND.goods)
  const [unitId, setUnitId] = useState(() => units.find((u) => u.code === 'pcs')?.id ?? '')
  const [vatRateCode, setVatRateCode] = useState<VatRateCode>(org.vatPayer ? 'vat16' : 'novat')
  const [sku, setSku] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const nameError = name.trim() === '' ? common.required : null
  const accountByCode = new Map(accounts.map((a) => [a.code, a]))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setSubmitted(true)
    if (busy || nameError) return
    setBusy(true)
    setError(null)
    try {
      onCreated(
        await createItem(org.id, {
          kind,
          name,
          sku: sku.trim() || null,
          unitId: unitId || null,
          stockAccountCode: account,
          vatRateCode,
        }),
      )
    } catch (err) {
      setError(err instanceof CrmRpcError && err.code === '42501' ? common.forbidden : common.saveFailed)
      setBusy(false)
    }
  }

  return (
    <CrmDialog title={t.formTitle} closeLabel={common.close} onClose={onClose}>
      <form onSubmit={submit} noValidate className="crm-stack">
        <div className="crm-form-grid">
          <Field label={t.name} error={submitted ? nameError : null} className="crm-full">
            {(control) => (
              <input {...control} value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" autoFocus className="crm-input" />
            )}
          </Field>
          <Field label={t.kind}>
            {(control) => (
              <select
                {...control}
                value={kind}
                onChange={(e) => {
                  const next = e.target.value as ItemKind
                  setKind(next)
                  setAccount(ACCOUNT_BY_KIND[next])
                }}
                className="crm-input"
              >
                {KINDS.map((k) => <option key={k} value={k}>{t.kinds[k]}</option>)}
              </select>
            )}
          </Field>
          <Field label={t.unit}>
            {(control) => (
              <select {...control} value={unitId} onChange={(e) => setUnitId(e.target.value)} className="crm-input">
                <option value="">{common.choose}</option>
                {units.map((u) => <option key={u.id} value={u.id}>{unitName(u, lang)}</option>)}
              </select>
            )}
          </Field>
          {kind !== 'service' && (
            <Field label={t.account} hint={t.accountHint}>
              {(control) => (
                <select {...control} value={account} onChange={(e) => setAccount(e.target.value as StockAccountCode)} className="crm-input">
                  {STOCK_ACCOUNTS.map((code) => {
                    const a = accountByCode.get(code)
                    return <option key={code} value={code}>{a ? `${code} ${accountName(a, lang)}` : code}</option>
                  })}
                </select>
              )}
            </Field>
          )}
          <Field label={t.vat}>
            {(control) => (
              <select {...control} value={vatRateCode} onChange={(e) => setVatRateCode(e.target.value as VatRateCode)} className="crm-input">
                {RATES.map((r) => <option key={r} value={r}>{t.rates[r]}</option>)}
              </select>
            )}
          </Field>
          <Field label={t.sku} className="crm-full">
            {(control) => (
              <input {...control} value={sku} onChange={(e) => setSku(e.target.value)} autoComplete="off" spellCheck={false} className="crm-input crm-mono" />
            )}
          </Field>
        </div>

        {kind === 'service' && <Notice>{t.serviceHint}</Notice>}
        {error && <Notice tone="bad">{error}</Notice>}

        <div className="crm-actions">
          <PrimaryButton type="submit" disabled={busy}>{busy ? common.saving : common.save}</PrimaryButton>
          <GhostButton onClick={onClose}>{common.cancel}</GhostButton>
        </div>
      </form>
    </CrmDialog>
  )
}
