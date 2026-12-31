// @vitest-environment happy-dom
import { describe, it, expect, vi } from 'vitest'

// Ветка, где ссылка на картинку приходит в документ как есть.
vi.mock('./imageResize', () => ({ resizeToFit: async (url: string) => url }))

import { generateInvoicePDF } from './generatePDF'
import { buildAVRHtml } from './generateAVR'
import { buildKPHtml } from './generateKP'
import { buildNakladnayaHtml } from './generateNakladnaya'
import { docShareScript } from './docFit'
import { buildAttestationHtml } from './signDocument'

// Документ открывается на домене invoices.kz, в том числе по публичной ссылке, поэтому текст продавца и клиента
// не должен добавлять в него ни тегов, ни атрибутов: разметка с любым значением поля та же, что с обычным словом.
const HOSTILE = [
  `</script><script>window.PWN=1</script>`,
  `'"><img src=x onerror=window.PWN=1>`,
  `</title></style></textarea><svg onload=window.PWN=1>`,
  `<!--<script>`,
]
// В поля подставляем две строки: первую отдельно, остальные вместе (разбор документа в тесте небыстрый).
const VALUES = [HOSTILE[0], HOSTILE.slice(1).join(' ')]

type Obj = Record<string, unknown>
type Build = (data: Obj, wm: boolean) => Promise<string>

const base = (): Obj => ({
  number: '42', date: '31.12.2026', validUntil: '31.01.2027', dueDate: '05.01.2027',
  clientName: 'ТОО «Ромашка»', clientBin: '123456789012', clientAddress: 'г. Астана', clientPhone: '+7 702 111 22 33',
  clientEmail: 'c@example.kz', contractNumber: 'Д-7', contractDate: '01.12.2026', note: 'Оплата 5 дней', knp: '859',
  kaspiPayLink: 'https://pay.kaspi.kz/pay/abc', viewUrl: 'https://invoices.kz/view/abc',
  services: [
    { name: 'Доставка', qty: 1, price: 100, unit: 'усл', code: 'A1', type: 'service' },
    { name: 'Бумага', qty: 2, price: 500, unit: 'пачка', code: 'B2', type: 'product' },
  ],
  total: 1100, vatType: 'no_vat',
  profile: {
    company_name: 'ИП Иванов', bin_iin: '900101300123', address: 'г. Алматы', phone: '+7 701 000 00 00',
    email: 'p@example.kz', director_name: 'Иванов И.И.',
    signature_url: 'https://cdn.example/s.png', stamp_url: 'https://cdn.example/t.png', logo_url: 'https://cdn.example/l.png',
  },
  bank: { bank_name: 'АО «Kaspi Bank»', iik: 'KZ00722S000000000000', bik: 'CASPKZKA', kbe: '19' },
})

const images = (d: Obj) => {
  const p = d.profile as Record<string, string>
  return { s: p.signature_url, t: p.stamp_url, l: p.logo_url }
}

const BUILDERS: Record<string, Build> = {
  'счёт': (d, wm) => generateInvoicePDF({ ...d, showWatermark: wm, autoPrint: false } as never),
  'счёт (без панели, для подписи)': (d, wm) => generateInvoicePDF({ ...d, showWatermark: wm, autoPrint: true } as never),
  'АВР': async (d, wm) => {
    const i = images(d)
    return buildAVRHtml({ ...d, showWatermark: wm } as never, { signature: i.s, stamp: i.t, logo: i.l })!
  },
  'КП': async (d, wm) => {
    const i = images(d)
    return buildKPHtml({ ...d, showWatermark: wm } as never, { signature: i.s, stamp: i.t, logo: i.l })
  },
  'КП (kk)': async (d, wm) => {
    const i = images(d)
    return buildKPHtml({ ...d, lang: 'kk', showWatermark: wm } as never, { signature: i.s, stamp: i.t, logo: i.l })
  },
  'накладная': async (d, wm) => {
    const i = images(d)
    return buildNakladnayaHtml({ ...d, showWatermark: wm } as never, { signatureBase64: i.s, stampBase64: i.t, logoBase64: i.l })!
  },
}

const TOP = ['number', 'date', 'validUntil', 'dueDate', 'clientName', 'clientBin', 'clientAddress', 'clientPhone', 'clientEmail',
  'contractNumber', 'contractDate', 'note', 'knp', 'kaspiPayLink', 'viewUrl', 'vatType', 'lang']
const FIELDS = [
  ...TOP,
  ...['company_name', 'bin_iin', 'address', 'phone', 'email', 'director_name', 'signature_url', 'stamp_url', 'logo_url'].map(k => 'profile.' + k),
  ...['bank_name', 'iik', 'bik', 'kbe'].map(k => 'bank.' + k),
  // Количество и цена типом закрыты, но в базе строки счёта лежат в JSON: текст возможен и там.
  ...['name', 'unit', 'code', 'qty', 'price'].map(k => 'services.' + k),
]
const URL_FIELDS = new Set(['profile.signature_url', 'profile.stamp_url', 'profile.logo_url', 'kaspiPayLink', 'viewUrl'])

function withField(field: string, value: string): Obj {
  const d = base()
  const v = URL_FIELDS.has(field) ? 'https://cdn.example/' + value : value
  const [group, key] = field.split('.')
  if (!key) d[group] = v
  else if (group === 'services') (d.services as Obj[]).forEach(s => { s[key] = v })
  else (d[group] as Obj)[key] = v
  return d
}

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

// Скелет разметки: теги по порядку и имена атрибутов; у обработчиков, ссылок и адресов скриптов ещё и значения.
function skeleton(doc: Document): string[] {
  return Array.from(doc.querySelectorAll('*')).map(el => {
    const attrs = Array.from(el.attributes).map(a =>
      a.name.startsWith('on') || a.name === 'href' || (a.name === 'src' && el.tagName === 'SCRIPT') ? `${a.name}=${a.value}` : a.name)
    return `${el.tagName.toLowerCase()}[${attrs.sort().join(',')}]`
  })
}

const shareName = (html: string): string => JSON.parse(html.match(/var FILE = (.*);\n/)![1])

describe.each(Object.entries(BUILDERS))('документ «%s»: текст полей не меняет разметку', (_name, build) => {
  describe.each([true, false])('бесплатный знак: %s', wm => {
    it.each(FIELDS)('поле %s', async field => {
      const plainHtml = await build(withField(field, 'Тест'), wm)
      const expected = skeleton(parse(plainHtml))
      for (const bad of VALUES) {
        const html = await build(withField(field, bad), wm)
        if (html === plainHtml) continue // поле в этот документ не попадает
        const doc = parse(html)
        expect(skeleton(doc), bad).toEqual(expected)
        // Наши скрипты остались целыми: каждый разбирается как код.
        for (const s of Array.from(doc.querySelectorAll('script'))) {
          if (!s.getAttribute('src')) expect(() => new Function(s.textContent || ''), bad).not.toThrow()
        }
      }
    })
  })
})

describe('имя файла в «Отправить»', () => {
  const PREFIX: Record<string, string> = { 'счёт': 'Счёт-', 'АВР': 'АВР-', 'КП': 'КП-', 'КП (kk)': 'КҰ-', 'накладная': 'Накладная-' }
  const NUMBERS = ['42', 'СЧ-42', '№ 12/2026 "А&Б" \'x\'', 'A\\B', ...HOSTILE]

  it.each(Object.keys(PREFIX))('%s: номер доходит до имени файла без изменений', async name => {
    for (const number of NUMBERS) {
      expect(shareName(await BUILDERS[name]({ ...base(), number }, true))).toBe(`${PREFIX[name]}${number}.pdf`)
    }
  })

  it('обычный номер вставляется теми же символами, что раньше', () => {
    const filename = 'Счёт-№ 12/2026 "А&Б" \'x\'.pdf'
    expect(docShareScript(true, { filename, orientation: 'portrait', text: 'Счёт: https://invoices.kz/?a=1&b=2' }))
      .toContain(`var FILE = ${JSON.stringify(filename)};\n  var ORIENT = "portrait";\n  var TEXT = "Счёт: https://invoices.kz/?a=1&b=2";\n`)
  })

  it('все три значения экранированы, разделители строк U+2028 и U+2029 тоже', () => {
    const s = HOSTILE[0] + '\u2028\u2029'
    const html = docShareScript(true, { filename: s, orientation: s as never, text: s })
    expect(html.match(/<\/?script/g)).toEqual(['<script', '</script'])
    expect(html).not.toMatch(/[\u2028\u2029]/)
    for (const v of ['FILE', 'ORIENT', 'TEXT']) expect(JSON.parse(html.match(new RegExp(`var ${v} = (.*);`))![1])).toBe(s)
  })
})

describe('блок подписи ЭЦП: текст полей не меняет разметку', () => {
  const params = {
    title: 'Подписано', signerName: 'Иванов И.И.', signerIin: '900101300123', dateLabel: 'Дата', date: '31.12.2026',
    onBehalfOfText: 'ТОО', iinText: 'ИИН 900101300123', sigexDocumentId: 'abc', verifyCodeLabel: 'Код',
  }
  it.each(Object.keys(params))('поле %s', async key => {
    const expected = skeleton(parse(await buildAttestationHtml(params)))
    for (const bad of HOSTILE) expect(skeleton(parse(await buildAttestationHtml({ ...params, [key]: bad }))), bad).toEqual(expected)
  })
})
