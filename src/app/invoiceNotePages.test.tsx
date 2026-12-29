// @vitest-environment happy-dom
// № 43 (qa 29.12.2026): своё «Примечание» у счёта со сроком сохранялось, но на странице счёта, в PDF и
// на публичной странице вместо него всегда печаталось «Принимается оплата до ...».
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act, type ComponentType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MotionGlobalConfig } from 'framer-motion'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
MotionGlobalConfig.skipAnimations = true

const h = vi.hoisted(() => ({ note: null as string | null, pdf: vi.fn(), kp: vi.fn(), inserts: [] as { table: string; row: Record<string, unknown> }[] }))
const invoice = () => ({
  id: 'inv-1', number: 'INV-0001', status: 'draft', amount: 100, client_name: 'ТОО «Клиент»', client_bin: '1',
  created_at: '2026-12-29T10:00:00', due_date: '2027-01-10', note: h.note, knp: '859', public_token: 'tok',
  services: [{ name: 'Услуга', qty: 1, price: 100, unit: 'шт', type: 'service' }],
})
const PROFILE = { id: 'u1', plan: 'pro', plan_expires_at: '2099-01-01T00:00:00', company_name: 'ТОО', bin_iin: '1' }
const BANK = { bank_name: 'Банк', iik: 'KZ1', bik: 'X', kbe: '19' }

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), back: vi.fn(), replace: vi.fn() }),
  useParams: () => ({ id: 'inv-1', token: 'tok' }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => '/',
}))
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))
vi.mock('@/components/SignatureSection', () => ({ default: () => null }))
vi.mock('framer-motion', async (orig) => ({ ...(await orig<typeof import('framer-motion')>()), useReducedMotion: () => true }))
vi.mock('@/lib/generatePDF', () => ({ generateInvoicePDF: h.pdf }))
vi.mock('@/lib/generateKP', () => ({ generateKP: h.kp }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1', email: 'a@b.kz' } } }),
      getSession: async () => ({ data: { session: { access_token: 't', user: { id: 'u1' } } } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
    rpc: async () => ({ data: 'N-2', error: null }),
    from: (table: string) => {
      const one: Record<string, unknown> = { profiles: PROFILE, invoices: invoice(), bank_accounts: BANK }
      const q: unknown = new Proxy({}, {
        get: (_t, key) => {
          if (key === 'then') return (ok: (v: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(ok)
          if (key === 'single' || key === 'maybeSingle') return async () => ({ data: one[table] ?? null, error: null })
          if (key === 'insert') return (row: Record<string, unknown>) => { h.inserts.push({ table, row }); return q }
          return () => q
        },
      })
      return q
    },
  },
}))

import InvoiceView from './(cabinet)/invoice/[id]/page'
import InvoiceEdit from './(cabinet)/invoice/[id]/edit/page'
import PublicInvoice from './view/[token]/page'

const DUE = 'Принимается оплата до 10 янв. 2027 г.'
const OWN = 'Без НДС.\nДоставка <b>бесплатно</b>'

let root: Root
let host: HTMLDivElement
const settle = async () => { for (let i = 0; i < 6; i++) await act(async () => { await new Promise(r => setTimeout(r, 0)) }) }
async function open(page: ComponentType, note: string | null) {
  h.note = note
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(page)) })
  await settle()
}
const plain = (s: string | null | undefined) => (s ?? '').replaceAll('\u00a0', ' ')
const count = (part: string) => plain(document.body.textContent).split(part).length - 1
const press = async (re: RegExp) => {
  const b = [...document.querySelectorAll('button')].find(x => re.test(x.textContent ?? ''))!
  await act(async () => { b.click() })
  await settle()
}

beforeEach(() => {
  h.pdf.mockReset()
  h.kp.mockReset()
  h.inserts.length = 0
  localStorage.clear()
  vi.stubGlobal('prompt', () => '30.01.2027')
  h.pdf.mockResolvedValue('<html></html>')
  window.open = vi.fn(() => ({ document: { write() {}, close() {} } })) as unknown as typeof window.open
  window.scrollTo = () => {}
  vi.stubGlobal('fetch', vi.fn(async (url: string) => String(url).includes('/api/public/invoice/')
    ? new Response(JSON.stringify({ invoice: invoice(), profile: PROFILE, bank: BANK, showWatermark: false }))
    : new Response('{}', { status: 404 })))
})
afterEach(async () => { await act(async () => { root.unmount() }); host.remove(); vi.unstubAllGlobals() })

describe.each([
  // На странице счёта примечание видно дважды: в карточке и на листе справа.
  ['страница счёта', InvoiceView, 2, [/^PDF$/, /С подписью и печатью/]],
  ['публичная страница', PublicInvoice, 1, [/PDF/]],
] as const)('%s', (_name, page, times, pdf) => {
  it('свой текст: и срок, и текст, на экране и в PDF', async () => {
    await open(page, OWN)
    expect(count(DUE)).toBe(times)
    expect(count('Доставка <b>бесплатно</b>')).toBe(times)
    for (const re of pdf) await press(re)
    expect(plain(h.pdf.mock.calls[0][0].note)).toBe(`${DUE}\n${OWN}`)
  })

  it('автоматическая фраза со старой датой: одна строка с актуальным сроком', async () => {
    await open(page, 'Принимается оплата до 20 авг. 2026 г.')
    expect(count('Принимается оплата')).toBe(times)
    expect(count(DUE)).toBe(times)
    for (const re of pdf) await press(re)
    expect(plain(h.pdf.mock.calls[0][0].note)).toBe(DUE)
  })
})

describe('«Дублировать»: у копии срока нет, старую дату она не печатает', () => {
  it.each([
    ['только наша фраза', 'Принимается оплата до 20 авг. 2026 г.', null],
    ['фраза и свой текст', `Принимается оплата до 20 авг. 2026 г.\n${OWN}`, OWN],
    ['только свой текст', OWN, OWN],
    ['пусто', null, null],
  ])('%s', async (_n, stored, copied) => {
    await open(InvoiceView, stored)
    await press(/Дублировать/)
    const row = h.inserts.find(i => i.table === 'invoices')!.row
    expect(row.note).toBe(copied)
    expect(row).not.toHaveProperty('due_date')
  })
})

describe('КП из счёта', () => {
  it.each([['ru', DUE], ['kk', 'Төлем 10 қаң. 2027 ж. дейін қабылданады'], ['en', 'Payment accepted until 10 Jan 2027']])(
    'документ на %s: актуальный срок на его языке и свой текст, в архиве то же', async (lang, due) => {
      localStorage.setItem('ikz-kp-doc-lang', lang)
      await open(InvoiceView, `Принимается оплата до 20 авг. 2026 г.\n${OWN}`)
      await press(/Коммерческое предложение|^КП/)
      await press(/С подписью и печатью/)
      expect(h.kp.mock.calls[0][0].lang).toBe(lang)
      expect(plain(h.kp.mock.calls[0][0].note)).toBe(`${due}\n${OWN}`)
      expect(plain(h.inserts.find(i => i.table === 'kp_documents')!.row.note as string)).toBe(`${due}\n${OWN}`)
    })
})

describe('правка счёта', () => {
  it('в поле свой текст как есть, на листе справа то же, что напечатается', async () => {
    await open(InvoiceEdit, OWN)
    expect([...host.querySelectorAll('textarea')].some(a => a.value === OWN)).toBe(true)
    expect(count(DUE)).toBe(1)
  })
})
