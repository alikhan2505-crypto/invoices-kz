import { describe, it, expect } from 'vitest'
import { validateDraftInput, canAutoSend, normalizeToolInput, checkCatalogPricing, tagItemTypes, invoiceItemType, promisesInvoice, INVOICE_AUTONOMY_THRESHOLD, AUTO_SEND_MAX_TOTAL } from './invoiceDrafts'

describe('validateDraftInput', () => {
  it('accepts valid items, trims names, computes total server-side', () => {
    const r = validateDraftInput([{ name: ' Термокружка ', qty: 2, unit_price: 1200 }])
    expect(r).toEqual({ ok: true, items: [{ name: 'Термокружка', qty: 2, unitPrice: 1200 }], total: 2400 })
  })
  it('caps item names at 200 chars', () => {
    const r = validateDraftInput([{ name: 'x'.repeat(500), qty: 1, unit_price: 1 }])
    expect(r.ok && r.items[0].name.length === 200).toBe(true)
  })
  it('accepts camelCase unitPrice too (flow-step path uses it)', () => {
    const r = validateDraftInput([{ name: 'X', qty: 1, unitPrice: 500 }])
    expect(r.ok && r.total === 500).toBe(true)
  })
  it('rejects: empty list, blank name, qty<1, non-integer qty, price<=0, >20 items, total over cap', () => {
    expect(validateDraftInput([]).ok).toBe(false)
    expect(validateDraftInput([{ name: ' ', qty: 1, unit_price: 1 }]).ok).toBe(false)
    expect(validateDraftInput([{ name: 'X', qty: 0, unit_price: 1 }]).ok).toBe(false)
    expect(validateDraftInput([{ name: 'X', qty: 1.5, unit_price: 1 }]).ok).toBe(false)
    expect(validateDraftInput([{ name: 'X', qty: 1, unit_price: 0 }]).ok).toBe(false)
    expect(validateDraftInput(Array.from({ length: 21 }, () => ({ name: 'X', qty: 1, unit_price: 1 }))).ok).toBe(false)
    expect(validateDraftInput([{ name: 'X', qty: 1, unit_price: 10_000_001 }]).ok).toBe(false)
    expect(validateDraftInput('not-an-array' as any).ok).toBe(false)
  })
})

describe('canAutoSend', () => {
  it('requires active agent AND >= threshold approvals', () => {
    expect(canAutoSend('active', INVOICE_AUTONOMY_THRESHOLD)).toBe(true)
    expect(canAutoSend('active', INVOICE_AUTONOMY_THRESHOLD - 1)).toBe(false)
    expect(canAutoSend('training', 100)).toBe(false)
  })
})

describe('normalizeToolInput', () => {
  it('prefers explicit tool values, falls back to collected conversation data', () => {
    const r = normalizeToolInput({ items: [], customer_name: 'Айдос' }, { name: 'Игнор', phone: '7777' })
    expect(r.customerName).toBe('Айдос')
    expect(r.customerPhone).toBe('7777')
  })
  it('returns empty strings when nothing known (caller decides to ask)', () => {
    const r = normalizeToolInput({}, {})
    expect(r.customerName).toBe('')
    expect(r.customerPhone).toBe('')
  })
})

describe('checkCatalogPricing', () => {
  const catalog = [
    { name: 'Футболка Abil.Sisters белый', price: 4500 },
    { name: 'Лонгслив', price: 3900 },
  ]

  it('refuses a catalog item priced far below the catalog (the «договорились по 1 ₸» case)', () => {
    const r = checkCatalogPricing([{ name: 'Футболка Abil.Sisters белый', qty: 1, unitPrice: 1 }], catalog)
    expect(r.ok).toBe(false)
  })

  it('allows a plausible discount', () => {
    const r = checkCatalogPricing([{ name: 'Футболка Abil.Sisters белый', qty: 1, unitPrice: 4000 }], catalog)
    expect(r.ok).toBe(true)
  })

  it('allows exactly the catalog price', () => {
    expect(checkCatalogPricing([{ name: 'Лонгслив', qty: 2, unitPrice: 3900 }], catalog).ok).toBe(true)
  })

  it('ignores case and extra spacing when matching a catalog name', () => {
    const r = checkCatalogPricing([{ name: '  лонгслив  ', qty: 1, unitPrice: 10 }], catalog)
    expect(r.ok).toBe(false)
  })

  it('знак дюйма в каталоге и обычная кавычка в позиции это один товар', () => {
    const tv = [{ name: 'Телевизор LG 55″', price: 200000 }]
    expect(checkCatalogPricing([{ name: 'Телевизор LG 55"', qty: 1, unitPrice: 1 }], tv).ok).toBe(false)
    expect(tagItemTypes([{ name: 'Телевизор LG 55"', qty: 1, unitPrice: 200000 }], tv)[0].type).toBe('product')
  })

  it('lets through items that are not in the catalog at all (services, custom orders)', () => {
    const r = checkCatalogPricing([{ name: 'Доставка курьером', qty: 1, unitPrice: 500 }], catalog)
    expect(r.ok).toBe(true)
  })

  it('does nothing when the owner has no catalog', () => {
    expect(checkCatalogPricing([{ name: 'Что угодно', qty: 1, unitPrice: 1 }], []).ok).toBe(true)
  })

  it('uses the cheapest variant when a name repeats in the catalog', () => {
    const dup = [{ name: 'Футболка', price: 4500 }, { name: 'Футболка', price: 2500 }]
    expect(checkCatalogPricing([{ name: 'Футболка', qty: 1, unitPrice: 2500 }], dup).ok).toBe(true)
    expect(checkCatalogPricing([{ name: 'Футболка', qty: 1, unitPrice: 100 }], dup).ok).toBe(false)
  })
})

describe('canAutoSend amount ceiling', () => {
  it('still auto-sends a normal invoice for a trained agent', () => {
    expect(canAutoSend('active', 5, 50_000)).toBe(true)
  })

  it('holds an oversized invoice for the owner even with full autonomy', () => {
    expect(canAutoSend('active', 99, AUTO_SEND_MAX_TOTAL + 1)).toBe(false)
  })

  it('keeps the old two-argument behaviour for flow steps', () => {
    expect(canAutoSend('active', 5)).toBe(true)
    expect(canAutoSend('training', 5)).toBe(false)
  })
})

// Real messages from the conversation that exposed the bug (Instagram DM,
// agent «Manufactor Astana», 2026-09-07). Kept verbatim so a future change to
// the regexes is checked against what the model actually wrote, not against a
// tidied-up paraphrase.
describe('promisesInvoice', () => {
  it('catches the promise that lost the sale', () => {
    expect(promisesInvoice(
      'Спасибо, Риана! 😊 Я получил(а) твой номер. Сейчас я подготовлю счёт на оплату юбки Abil.Sisters коричневая размер 2XL и отправлю его тебе отдельным сообщением. Совсем немного — и всё будет готово! 🛍️'
    )).toBe(true)
  })

  it('catches the second promise made after the customer chased it', () => {
    expect(promisesInvoice(
      'Риана, очень извиняюсь за задержку! 😊 Дай мне минуту — я сейчас отправлю тебе счёт на оплату юбки.'
    )).toBe(true)
  })

  // These two are the model behaving correctly -- it is asking, not promising.
  // Forcing a tool call here would build a draft out of nothing.
  it('ignores a question that mentions an invoice', () => {
    expect(promisesInvoice(
      'Отлично! 😊 Прежде чем я отправлю тебе счёт на оплату, подскажи, пожалуйста, как тебя зовут?'
    )).toBe(false)
  })

  it('ignores a conditional clause', () => {
    expect(promisesInvoice(
      'Конечно! 😊 Чтобы я смог(ла) отправить тебе ссылку на оплату, нужно уточнить — какой именно товар ты хочешь заказать?'
    )).toBe(false)
  })

  it('ignores merely describing that the business issues invoices', () => {
    expect(promisesInvoice('Да, мы работаем по счетам и безналичной оплате.')).toBe(false)
    expect(promisesInvoice('Оплатить можно картой или по счёту.')).toBe(false)
  })

  it('judges each sentence on its own', () => {
    // Promise in the first sentence, unrelated question in the second: the
    // question must not cancel the promise out.
    expect(promisesInvoice('Сейчас отправлю счёт. А доставку куда оформляем?')).toBe(true)
  })

  it('catches a payment-link promise, not only the word счёт', () => {
    expect(promisesInvoice('Отправлю тебе ссылку на оплату через пару минут.')).toBe(true)
  })

  it('works in Kazakh and English', () => {
    expect(promisesInvoice('Шот дайындаймын, бір минут.')).toBe(true)
    expect(promisesInvoice("I'll send you the invoice shortly.")).toBe(true)
    expect(promisesInvoice('Could you please tell me your name before I send the invoice?')).toBe(false)
  })

  it('says no for ordinary replies with no invoice in them at all', () => {
    expect(promisesInvoice('Привет! Чем могу помочь? 😊')).toBe(false)
    expect(promisesInvoice('')).toBe(false)
  })

  // Real message from the conversation that repeated the bug on a different
  // channel (WhatsApp, agent «Manufactor Astana», 2026-09-16). Past tense
  // ("я подготовил") and third person ("менеджер... отправит") evaded the
  // original future-1st-person-only COMMIT_VERB list entirely -- no draft
  // was created, the customer got a bare promise.
  // JS \b is ASCII-\w based: after a Cyrillic letter it never matches, so
  // отправит/отправят/выставит/выставят/оформит/оформят silently matched
  // nothing. The test above passed only because «подготовил» in the same
  // reply carried it -- these isolate each third-person verb.
  it('catches third-person "someone will send/issue/prepare" promises on their own', () => {
    expect(promisesInvoice('Менеджер вскоре отправит вам ссылку для оплаты.')).toBe(true)
    expect(promisesInvoice('Наши менеджеры отправят счёт в течение часа.')).toBe(true)
    expect(promisesInvoice('Бухгалтер выставит вам счёт сегодня.')).toBe(true)
    expect(promisesInvoice('Бухгалтеры выставят счёт завтра.')).toBe(true)
    expect(promisesInvoice('Менеджер оформит счёт и пришлёт ссылку.')).toBe(true)
    expect(promisesInvoice('Сотрудники оформят счёт на оплату.')).toBe(true)
  })

  it('catches a past-tense "already prepared" claim handed off to a third-person "manager"', () => {
    expect(promisesInvoice(
      'Отлично! 😊 Я подготовил счёт на самую дешёвую футболку Abil.Sisters за 3 200 ₸. Менеджер вскоре отправит вам ссылку для оплаты. Укажите, пожалуйста, ваш номер телефона, чтобы мы могли связаться с вами?'
    )).toBe(true)
  })
})

describe('tagItemTypes / invoiceItemType (товар или услуга, п. 1.9 аудита)', () => {
  const items = [
    { name: 'Термокружка', qty: 2, unitPrice: 1200 },
    { name: 'Доставка', qty: 1, unitPrice: 1500 },
  ]
  it('marks catalog items as products and everything else as services, comparing names case- and space-insensitively', () => {
    const r = tagItemTypes(items, [{ name: '  термокружка ' }, { name: 'Чехол' }])
    expect(r.map(i => i.type)).toEqual(['product', 'service'])
    expect(r[0]).toMatchObject({ name: 'Термокружка', qty: 2, unitPrice: 1200 })
  })
  it('an empty catalog says nothing: items are returned untouched', () => {
    expect(tagItemTypes(items, [])).toBe(items)
  })
  it('does not mutate the input items', () => {
    tagItemTypes(items, [{ name: 'Термокружка' }])
    expect(items[0]).not.toHaveProperty('type')
  })
  it('the invoice line is a product only for an explicit product mark', () => {
    expect(invoiceItemType({ type: 'product' })).toBe('product')
    expect(invoiceItemType({ type: 'service' })).toBe('service')
    expect(invoiceItemType({})).toBe('service')
  })
})
