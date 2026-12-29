import { describe, it, expect } from 'vitest'
import { WATERMARK_CSS, watermarkBodyClass, watermarkCss } from './docWatermark'
import { generateInvoicePDF } from './generatePDF'
import { buildAVRHtml } from './generateAVR'
import { buildNakladnayaHtml } from './generateNakladnaya'
import { buildKPHtml } from './generateKP'

// № 49 (29.12.2026): SVG в фоне листа ломал «Скачать PDF» в Safari. html2canvas кладёт фон через createPattern,
// и после SVG-узора WebKit запрещает читать холст (SecurityError): файл не создаётся ни на iPhone, ни на Mac.
const backgrounds = (css: string) => [...css.matchAll(/url\(\s*["']?([^"')]+)/g)].map(m => m[1])

describe('бледный знак INVOICES.KZ', () => {
  it('фон знака PNG внутри документа, не SVG и не внешняя ссылка', () => {
    const urls = backgrounds(WATERMARK_CSS)
    expect(urls).toHaveLength(1)
    expect(urls[0]).toMatch(/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/)
    expect(WATERMARK_CSS).not.toMatch(/svg/i)
  })

  it('плитка прежнего размера 460x300, картинка втрое крупнее, вес не больше 12 КБ', () => {
    const [w, h] = WATERMARK_CSS.match(/background-size: (\d+)px (\d+)px/)!.slice(1).map(Number)
    expect([w, h]).toEqual([460, 300])
    const png = Buffer.from(backgrounds(WATERMARK_CSS)[0].split(',')[1], 'base64')
    expect(png.subarray(1, 4).toString()).toBe('PNG')
    expect(png.readUInt32BE(16)).toBe(w * 3)
    expect(png.readUInt32BE(20)).toBe(h * 3)
    expect(WATERMARK_CSS.length).toBeLessThan(12 * 1024)
  })

  it('без знака ни стилей, ни класса', () => {
    expect(watermarkCss(false)).toBe('')
    expect(watermarkCss(undefined)).toBe('')
    expect(watermarkBodyClass(false)).toBe('')
    expect(watermarkBodyClass(true)).toBe(' class="ikz-wm"')
  })

  it('ни в одном документе нет SVG в фоне: счёт, акт, накладная, КП', async () => {
    const base = {
      number: '1', date: '29.12.2026', clientName: 'ТОО «Дала»', clientBin: '180540018765', clientEmail: '', total: 1000, showWatermark: true,
      profile: { company_name: 'ТОО «Ромашка»', bin_iin: '050140008166', address: 'г. Астана', director_name: 'Иванов И.И.' },
    }
    const services = [{ name: 'Работа', qty: 1, price: 1000 }]
    const docs = [
      await generateInvoicePDF({ ...base, services }),
      buildAVRHtml({ ...base, services })!,
      buildNakladnayaHtml({ ...base, services: [{ ...services[0], type: 'product' as const }] })!,
      buildKPHtml({ ...base, services }),
    ]
    for (const html of docs) {
      const urls = backgrounds(html)
      expect(urls.some(u => u.startsWith('data:image/png'))).toBe(true)
      expect(urls.filter(u => /svg/i.test(u))).toEqual([])
    }
  })
})
