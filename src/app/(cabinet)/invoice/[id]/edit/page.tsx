'use client'
import { useState, useEffect } from 'react'
import { useRouter, useParams } from 'next/navigation'
import { motion, useReducedMotion } from 'framer-motion'
import { supabase } from '@/lib/supabase'
import { digitsOnly } from '@/lib/kzIdentifiers'
import { formatDate } from '@/lib/date'
import { invoiceNoteText } from '@/lib/invoiceNote'
import { resolveInvoiceVatType, resolveInvoiceKnp, isOfferedKnp } from '@/lib/invoiceTax'
import { UNIT_OPTIONS, unitLabel } from '@/lib/i18n/units'
import { useLanguage } from '@/components/LanguageProvider'
import { deleteLabel } from '@/lib/a11yLabels'
import { invoiceFlowDict } from '@/lib/i18n/invoiceFlow'
import InvoiceLivePreview from '@/components/InvoiceLivePreview'
import Skeleton from '@/components/Skeleton'
import { useAppDialog } from '@/components/AppDialog'
import PageHeader from '@/components/PageHeader'
import PageContainer from '@/components/PageContainer'
import DecimalField from '@/components/DecimalField'
import KnpField from '@/components/KnpField'


// Same easing curve used across the redesigned app (see src/app/dashboard/page.tsx) --
// kept identical rather than inventing a second "house" ease.
const EASE = [0.16, 1, 0.3, 1] as const

const CARD_HOVER = 'transition-all duration-200 ease-out hover:-translate-y-1 hover:shadow-[var(--nav-card-glow)]'

function XIcon({ size = 15 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 6 6 18M6 6l12 12" />
    </svg>
  )
}

const inputClass = 'w-full rounded-lg px-3 py-2.5 text-sm outline-none transition-colors border border-[color:var(--nav-border)] focus:border-[color:var(--nav-accent)] focus:ring-2 focus:ring-[color:var(--nav-accent-track)]'

export default function EditInvoice() {
  const router = useRouter()
  const { id } = useParams()
  const { lang } = useLanguage()
  const t = invoiceFlowDict[lang]
  // Shadows window.alert for this component -- see src/components/AppDialog.tsx.
  const { alert, dialogElement } = useAppDialog()
  const reduceMotionRaw = useReducedMotion()
  const reduceMotion = !!reduceMotionRaw
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [profile, setProfile] = useState<any>(null)
  const [bank, setBank] = useState<any>(null)
  const [clients, setClients] = useState<any[]>([])

  const [clientName, setClientName] = useState('')
  const [clientBin, setClientBin] = useState('')
  const [clientEmail, setClientEmail] = useState('')
  const [clientAddress, setClientAddress] = useState('')
  const [clientPhone, setClientPhone] = useState('')
  const [contractNumber, setContractNumber] = useState('')
  const [contractDate, setContractDate] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [note, setNote] = useState('')
  const [services, setServices] = useState<any[]>([{ name: '', qty: 1, price: 0, unit: 'шт', code: '', type: 'service' }])
  const [invoiceNumber, setInvoiceNumber] = useState('')
  const [invoiceDate, setInvoiceDate] = useState('')
  // Режим НДС, записанный в самом счёте (у старых счетов пусто — тогда по профилю).
  // При сохранении не перезаписывается: правка не меняет налоговые значения выпущенного счёта.
  const [invoiceVatType, setInvoiceVatType] = useState<string | null>(null)
  // КНП, как он записан в счёте, и код, выбранный в поле. У старых счетов записан 849 или ничего:
  // поле тогда пустое и просит выбрать, а в базу код уходит, только когда человек его выбрал и
  // сохранил (решение основателя 28.12.2026: старые счета сами не меняются).
  const [storedKnp, setStoredKnp] = useState<string | null>(null)
  const [knp, setKnp] = useState('')

  // До тиына: 10.1 * 3 в JS даёт 30.299999999999997, и такая сумма уходила в счёт, запрос Kaspi и сверку с выпиской.
  const total = Math.round(services.reduce((s, i) => s + i.qty * i.price, 0) * 100) / 100
  const vatType = resolveInvoiceVatType({ vat_type: invoiceVatType }, profile)
  const vatAmount = vatType === 'vat_16' ? Math.round(total - total / 1.16) : 0
  const totalWithoutVat = vatType === 'vat_16' ? Math.round(total / 1.16) : total

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) { router.push('/login'); return }

      const [{ data: inv }, { data: p }, { data: c }] = await Promise.all([
        supabase.from('invoices').select('*').eq('id', id).single(),
        supabase.from('profiles').select('*').eq('id', user.id).single(),
        supabase.from('clients').select('*').eq('user_id', user.id).order('name'),
      ])

      if (!inv) { router.push('/history'); return }

      setClientName(inv.client_name || '')
      setClientBin(digitsOnly(inv.client_bin).slice(0, 12))
      setClientEmail(inv.client_email || '')
      setClientAddress(inv.client_address || '')
      setClientPhone(inv.client_phone || '')
      setContractNumber(inv.contract_number || '')
      setContractDate(inv.contract_date || '')
      setDueDate(inv.due_date || '')
      setNote(inv.note || '')
      setInvoiceNumber(inv.number || '')
      setInvoiceDate(inv.created_at || '')
      setInvoiceVatType(inv.vat_type || null)
      setStoredKnp(inv.knp || null)
      setKnp(isOfferedKnp(inv.knp) ? inv.knp : '')

      if (inv.services && inv.services.length > 0) {
        setServices(inv.services.map((s: any) => ({ ...s, type: s.type || 'service' })))
      }

      setProfile(p)
      setClients(c || [])

      if (inv.bank_id) {
        const { data: b } = await supabase.from('bank_accounts').select('*').eq('id', inv.bank_id).single()
        setBank(b)
      } else {
        const { data: b } = await supabase.from('bank_accounts').select('*').eq('user_id', user.id).eq('is_main', true).single()
        setBank(b)
      }

      setLoading(false)
    }
    load()
  }, [])

  function addService() {
    setServices([{ name: '', qty: 1, price: 0, unit: 'шт', code: '', type: 'service' }, ...services])
  }
  function removeService(idx: number) { setServices(services.filter((_, i) => i !== idx)) }
  function updateService(idx: number, field: string, value: any) {
    const updated = [...services]
    updated[idx] = { ...updated[idx], [field]: value }
    setServices(updated)
  }

  // Автозаполнение из справочника клиентов
  function handleBinChange(bin: string) {
    setClientBin(bin)
    if (bin.length === 12) {
      const found = clients.find(c => c.bin_iin === bin)
      if (found) {
        setClientName(found.name)
        setClientEmail(found.email || '')
        setClientAddress(found.address || '')
      }
    }
  }

  async function save() {
    if (!clientName) { alert(t.enterClientNameAlert); return }
    if (!clientBin) { alert(t.enterBinIinAlert); return }
    // БИН/ИИН - ровно 12 цифр, как при создании счёта (на «1» и «12345» раньше не возражали).
    if (!/^\d{12}$/.test(clientBin)) { alert(t.clientBinMalformedAlert); return }
    if (services.some(s => !s.name || s.price === 0)) {
      alert(t.fillAllServicesAlert); return
    }

    setSaving(true)
    const { error } = await supabase.from('invoices').update({
      client_name: clientName,
      client_bin: clientBin,
      client_email: clientEmail,
      client_address: clientAddress,
      client_phone: clientPhone,
      contract_number: contractNumber || null,
      contract_date: contractDate || null,
      due_date: dueDate || null,
      services,
      amount: total,
      note: note || null,
      ...(isOfferedKnp(knp) ? { knp } : {}),
    }).eq('id', id)

    if (error) { alert(t.errorPrefix(error.message)); setSaving(false); return }
    setSaving(false)
    router.push('/invoice/' + id)
  }

  if (loading) return (
    <>
      <PageContainer variant="wide" className="space-y-4">
      <PageHeader title={<Skeleton className="h-6 w-32" />} backHref={'/invoice/' + id} animate={false} />
        <Skeleton className="h-48 rounded-2xl" />
        <Skeleton className="h-32 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </PageContainer>
    </>
  )

  return (
    <>
      <PageContainer variant="wide">
      <PageHeader title={t.editInvoiceHeaderTitle} backHref={'/invoice/' + id} animate={false} />
      <div className="lg:flex lg:gap-6 lg:items-start">
      <div className="lg:flex-1 lg:min-w-0 space-y-4 xl:space-y-0 xl:grid xl:grid-cols-2 xl:gap-4 xl:items-stretch">

        {/* Client */}
        <motion.div
          className={`nav-glass nav-card-accent rounded-2xl p-5 ${CARD_HOVER}`}
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.36, ease: EASE }}
        >
          <h3 className="font-medium mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.clientDataHeader}</h3>
          <div className="space-y-3">
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.companyNameLabel}</label>
              <input className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
                placeholder={t.companyNamePlaceholder} value={clientName}
                onChange={e => setClientName(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.binIinLabel}</label>
                <input className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
                  placeholder={t.binIinPlaceholder} value={clientBin}
                  inputMode="numeric" pattern="[0-9]*" autoComplete="off" autoCorrect="off" spellCheck={false}
                  onChange={e => handleBinChange(e.target.value.replace(/\D/g, '').slice(0, 12))} />
              </div>
              <div>
                <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.emailLabel}</label>
                <input className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
                  placeholder={t.emailPlaceholder} value={clientEmail}
                  type="email" inputMode="email" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false}
                  onChange={e => setClientEmail(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.addressLabelEdit}</label>
              <input className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
                placeholder={t.addressPlaceholder} value={clientAddress}
                onChange={e => setClientAddress(e.target.value)} />
            </div>
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.buyerPhoneLabel}</label>
              <input className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
                placeholder={t.buyerPhonePlaceholderEdit} value={clientPhone}
                type="tel" inputMode="tel" autoComplete="off"
                onChange={e => setClientPhone(e.target.value)} />
            </div>
          </div>
        </motion.div>

        {/* Contract */}
        <motion.div
          className={`nav-glass nav-card-accent rounded-2xl p-5 ${CARD_HOVER}`}
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.36, ease: EASE, delay: reduceMotion ? 0 : 0.05 }}
        >
          <h3 className="font-medium mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.contractHeader}</h3>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.contractNumberLabelEdit}</label>
              <input className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
                placeholder={t.contractNumberPlaceholderEdit} value={contractNumber}
                onChange={e => setContractNumber(e.target.value)} />
            </div>
            <div>
              <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.contractDateLabel}</label>
              <input className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
                placeholder={t.contractDatePlaceholder} value={contractDate}
                onChange={e => setContractDate(e.target.value)} />
            </div>
          </div>
          <div className="mt-3">
            <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-secondary)' }}>{t.dueDateLabel}</label>
            <input type="date" className={inputClass} style={{ color: 'var(--nav-text-primary)' }}
              value={dueDate} onChange={e => setDueDate(e.target.value)} />
          </div>
          <div className="mt-3">
            <KnpField id="edit-knp" value={knp} onChange={setKnp}
              emptyHint={storedKnp ? t.knpHintStoredUnlisted(storedKnp) : t.knpHintStoredMissing(resolveInvoiceKnp(null))} />
          </div>
        </motion.div>

        {/* Services */}
        <motion.div
          className={`nav-glass nav-card-accent rounded-2xl p-5 xl:col-span-2 ${CARD_HOVER}`}
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.36, ease: EASE, delay: reduceMotion ? 0 : 0.1 }}
        >
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-medium" style={{ color: 'var(--nav-text-primary)' }}>{t.servicesHeader}</h3>
            <button onClick={addService}
              className="text-xs font-semibold rounded-lg px-3 py-1" style={{ background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' }}>
              {t.addButton}
            </button>
          </div>
          <div className="space-y-4" id="services-list">
            {services.map((svc, idx) => (
              <div key={idx} className="rounded-xl p-3 space-y-2 border border-[color:var(--nav-border-soft)]">
                {/* Переключатель */}
                <div className="flex gap-2">
                  <button type="button" onClick={() => updateService(idx, 'type', 'product')}
                    className="flex-1 px-3 py-1.5 text-xs rounded-lg font-medium transition"
                    style={svc.type === 'product' ? { background: 'var(--nav-success-solid)', color: 'var(--nav-success-ink)' } : { background: 'var(--nav-surface-glass)', color: 'var(--nav-text-secondary)' }}>
                    {t.productToggleLabel}
                  </button>
                  <button type="button" onClick={() => updateService(idx, 'type', 'service')}
                    className="flex-1 px-3 py-1.5 text-xs rounded-lg font-medium transition"
                    style={(svc.type || 'service') === 'service' ? { background: 'var(--nav-accent)', color: 'var(--nav-accent-ink)' } : { background: 'var(--nav-surface-glass)', color: 'var(--nav-text-secondary)' }}>
                    {t.serviceToggleLabel}
                  </button>
                </div>
                <div className="flex gap-2 items-start">
                  <input
                    className={`flex-1 ${inputClass}`}
                    style={{ color: 'var(--nav-text-primary)' }}
                    placeholder={t.serviceNamePlaceholder}
                    value={svc.name}
                    onChange={e => updateService(idx, 'name', e.target.value)}
                  />
                  {services.length > 1 && (
                    <button onClick={() => removeService(idx)} className="mt-1.5 transition-colors" style={{ color: 'var(--nav-text-muted)' }} aria-label={deleteLabel(lang)}><XIcon /></button>
                  )}
                </div>
                {/* До 640px: количество и единица в первом ряду, цена и код на всю ширину (иначе цене ~50px). */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="col-span-2 sm:col-span-1 order-4 sm:order-1 min-w-0">
                    <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-muted)' }}>{t.codeLabel}</label>
                    <input className={inputClass.replace('px-3', 'px-2')} style={{ color: 'var(--nav-text-primary)' }}
                      placeholder={t.codePlaceholder} value={svc.code || ''}
                      onChange={e => updateService(idx, 'code', e.target.value)} />
                  </div>
                  <div className="order-1 sm:order-2 min-w-0">
                    <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-muted)' }}>{t.qtyLabel}</label>
                    <DecimalField className={inputClass.replace('px-3', 'px-2')} style={{ color: 'var(--nav-text-primary)' }}
                      placeholder={t.qtyPlaceholder} value={svc.qty}
                      onValue={n => updateService(idx, 'qty', n)} />
                  </div>
                  <div className="order-2 sm:order-3 min-w-0">
                    <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-muted)' }}>{t.unitLabel}</label>
                    <select className={`${inputClass.replace('px-3', 'px-2')} bg-transparent`} style={{ color: 'var(--nav-text-primary)' }}
                      value={svc.unit || 'шт'}
                      onChange={e => updateService(idx, 'unit', e.target.value)}>
                      {UNIT_OPTIONS.map(u => <option key={u} value={u}>{unitLabel(u, lang)}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2 sm:col-span-1 order-3 sm:order-4 min-w-0">
                    <label className="text-xs mb-1 block" style={{ color: 'var(--nav-text-muted)' }}>{t.priceLabel}</label>
                    <DecimalField className={inputClass.replace('px-3', 'px-2')} style={{ color: 'var(--nav-text-primary)' }}
                      placeholder={t.pricePlaceholder} value={svc.price}
                      onValue={n => updateService(idx, 'price', n)} />
                  </div>
                </div>
                {svc.name && svc.price > 0 && (
                  <div className="text-xs text-right tabular-nums" style={{ color: 'var(--nav-text-muted)' }}>
                    {t.perLineTotal((svc.qty * svc.price).toLocaleString('ru-KZ'))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </motion.div>

        {/* Note */}
        <motion.div
          className={`nav-glass nav-card-accent rounded-2xl p-5 ${CARD_HOVER}`}
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.36, ease: EASE, delay: reduceMotion ? 0 : 0.15 }}
        >
          <h3 className="font-medium mb-3" style={{ color: 'var(--nav-text-primary)' }}>{t.noteHeader}</h3>
          <textarea
            className={`${inputClass} resize-none`}
            style={{ color: 'var(--nav-text-primary)' }}
            placeholder={t.notePlaceholder}
            rows={3}
            value={note}
            onChange={e => setNote(e.target.value)}
          />
        </motion.div>

        {/* Total */}
        <motion.div
          className="rounded-2xl p-5 xl:flex xl:flex-col xl:justify-center"
          style={{ background: 'var(--nav-accent)' }}
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.36, ease: EASE, delay: reduceMotion ? 0 : 0.2 }}
        >
          {vatType === 'vat_16' ? (
            <>
              <div className="flex justify-between text-sm text-white/70 mb-2 tabular-nums">
                <span>{t.amountWithoutVatLabel}</span><span>{totalWithoutVat.toLocaleString('ru-KZ')} ₸</span>
              </div>
              <div className="flex justify-between text-sm text-white/70 mb-3 tabular-nums">
                <span>{t.vat16Label}</span><span>{vatAmount.toLocaleString('ru-KZ')} ₸</span>
              </div>
            </>
          ) : null}
          <div className="flex justify-between font-medium text-white border-t border-white/20 pt-3">
            <span>{t.amountDueLabel}</span>
            <span className="text-lg tabular-nums">{total.toLocaleString('ru-KZ')} ₸</span>
          </div>
        </motion.div>

        <motion.button onClick={save} disabled={saving}
          initial={reduceMotion ? false : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.36, ease: EASE, delay: reduceMotion ? 0 : 0.25 }}
          className="w-full xl:col-span-2 rounded-xl py-4 font-medium text-sm transition-transform duration-150 hover:-translate-y-0.5 active:translate-y-0 disabled:hover:translate-y-0"
          style={{
            background: saving ? 'var(--nav-text-muted)' : 'var(--nav-success-solid)',
            color: saving ? '#fff' : 'var(--nav-success-ink)',
            boxShadow: saving ? 'none' : '0 10px 24px -10px var(--nav-success)',
          }}>
          {saving ? t.savingButtonLabel : t.saveChangesButton}
        </motion.button>
      </div>

      <motion.div
        initial={reduceMotion ? false : { opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ease: EASE, duration: reduceMotion ? 0 : 0.4 }}
        className="hidden lg:block lg:w-[380px] xl:w-[460px] 2xl:w-[520px] lg:sticky lg:top-[121px]"
      >
        <InvoiceLivePreview
          invoiceNumber={invoiceNumber}
          date={invoiceDate ? formatDate(invoiceDate, lang) : ''}
          dueDate={dueDate ? formatDate(dueDate, lang) : undefined}
          companyName={profile?.company_name || ''}
          companyBin={profile?.bin_iin || ''}
          clientName={clientName}
          clientBin={clientBin}
          services={services}
          note={invoiceNoteText({ note, due_date: dueDate }, lang)}
          vatType={vatType}
          total={total}
        />
      </motion.div>
      </div>
      </PageContainer>

      {dialogElement}
    </>
  )
}
