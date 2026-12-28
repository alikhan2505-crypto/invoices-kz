import { describe, it, expect } from 'vitest'
import { invoiceFlowDict } from './invoiceFlow'
import { profileContentDict } from './profileContent'

// № 43 (qa 29.12.2026): акты и накладные никуда не отправляются, они лежат в архиве кабинета.
describe('подпись под КП, актом и накладной', () => {
  it('ru: число и род согласованы', () => {
    const s = invoiceFlowDict.ru.savedToArchiveLabel
    expect(s(1)).toBe('1 документ сохранён в архиве')
    expect(s(2)).toBe('2 документа сохранены в архиве')
    expect(s(4)).toBe('4 документа сохранены в архиве')
    expect(s(5)).toBe('5 документов сохранены в архиве')
    expect(s(11)).toBe('11 документов сохранены в архиве')
    expect(s(21)).toBe('21 документ сохранён в архиве')
    expect(s(22)).toBe('22 документа сохранены в архиве')
  })

  it('en: число согласовано', () => {
    expect(invoiceFlowDict.en.savedToArchiveLabel(1)).toBe('1 document saved in the archive')
    expect(invoiceFlowDict.en.savedToArchiveLabel(3)).toBe('3 documents saved in the archive')
  })

  it('ни одна строка не обещает отправку в налоговую', () => {
    for (const l of ['ru', 'kk', 'en'] as const) {
      for (const s of [invoiceFlowDict[l].savedToArchiveLabel(1), profileContentDict[l].documentsLockedDesc]) {
        expect(s).not.toMatch(/налог|салық|\btax/i)
      }
    }
  })
})
