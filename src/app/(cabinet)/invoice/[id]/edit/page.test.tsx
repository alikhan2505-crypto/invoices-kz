// @vitest-environment happy-dom
// № 43 (qa 29.12.2026): код назначения платежа старого счёта можно исправить на «Редактировать счёт»,
// а сам по себе, без выбора человека, он в базе не меняется (решение основателя 28.12.2026).
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { KNP_CHOICES } from '@/lib/invoiceTax'

;(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true

const h = vi.hoisted(() => ({ invoice: {} as Record<string, unknown>, updates: [] as Record<string, unknown>[], push: vi.fn() }))

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: h.push }), useParams: () => ({ id: 'inv-1' }) }))
vi.mock('@/components/LanguageProvider', () => ({ useLanguage: () => ({ lang: 'ru' }) }))
vi.mock('framer-motion', async (orig) => ({ ...(await orig<typeof import('framer-motion')>()), useReducedMotion: () => true }))
vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } } }) },
    from: (table: string) => {
      const rows: Record<string, unknown> = {
        invoices: h.invoice, profiles: { company_name: 'ТОО', bin_iin: '1' }, clients: [], bank_accounts: null,
      }
      const q: any = {
        select: () => q, eq: () => q, order: () => q,
        single: async () => ({ data: rows[table] }),
        update: (payload: Record<string, unknown>) => { h.updates.push(payload); return q },
        then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows[table], error: null }).then(ok),
      }
      return q
    },
  },
}))

import EditInvoice from './page'

let root: Root
let host: HTMLDivElement

async function open(knp: string | null) {
  h.invoice = {
    id: 'inv-1', number: 'INV-0001', client_name: 'ТОО «Клиент»', client_bin: '123456789012', created_at: '2026-10-15T10:00:00',
    services: [{ name: 'Услуга', qty: 1, price: 100, unit: 'шт', type: 'service' }], knp,
  }
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
  await act(async () => { root.render(createElement(EditInvoice)) })
  await act(async () => { await new Promise(r => setTimeout(r, 0)) })
}
const select = () => host.querySelector<HTMLSelectElement>('#edit-knp')!
const hint = () => host.querySelector('#edit-knp-hint')?.textContent ?? ''
async function choose(code: string) {
  await act(async () => { select().value = code; select().dispatchEvent(new Event('change', { bubbles: true })) })
}
async function save() {
  const btn = [...host.querySelectorAll('button')].find(b => /Сохранить/.test(b.textContent ?? ''))!
  await act(async () => { btn.click() })
}

beforeEach(() => { h.updates.length = 0; h.push.mockClear() })
afterEach(async () => { await act(async () => { root.unmount() }); host.remove() })

describe('КНП на странице «Редактировать счёт»', () => {
  it('те же 14 кодов, что на /create, и подпись поля', async () => {
    await open('859')
    const codes = [...select().options].map(o => o.value)
    expect(codes).toEqual([...KNP_CHOICES])
    expect(select().value).toBe('859')
    expect(host.querySelector('label[for="edit-knp"]')?.textContent).toContain('КНП')
    expect(hint()).toBe('')
  })

  it('890 показывает ту же подсказку «Проверьте код»', async () => {
    await open('890')
    expect(hint()).toContain('Проверьте код')
  })

  it('старый 849: поле просит выбрать код, сохранение без выбора код не трогает', async () => {
    await open('849')
    expect(select().value).toBe('')
    expect(select().selectedOptions[0].textContent).toBe('Выберите код')
    expect(hint()).toContain('849')
    await save()
    expect(h.updates).toHaveLength(1)
    expect(h.updates[0]).not.toHaveProperty('knp')
  })

  it('кода нет: подсказка говорит, что печатается 849, сохранение без выбора код не трогает', async () => {
    await open(null)
    expect(select().value).toBe('')
    expect(hint()).toContain('не указан')
    expect(hint()).toContain('849')
    await save()
    expect(h.updates[0]).not.toHaveProperty('knp')
  })

  it('выбранный код уходит в счёт', async () => {
    await open('849')
    await choose('859')
    expect(hint()).toBe('')
    await save()
    expect(h.updates[0]).toMatchObject({ knp: '859', client_bin: '123456789012' })
  })
})
