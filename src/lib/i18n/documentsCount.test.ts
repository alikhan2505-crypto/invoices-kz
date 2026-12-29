import { expect, it } from 'vitest'
import { profileContentDict } from './profileContent'

it('«Итого» на /profile/documents: слово согласовано с числом', () => {
  const line = (lang: 'ru' | 'kk' | 'en') => [1, 2, 5, 11, 21, 112].map(n => profileContentDict[lang].totalDocumentsLabel(n))
  expect(line('ru')).toEqual([
    'Итого: 1 документ', 'Итого: 2 документа', 'Итого: 5 документов', 'Итого: 11 документов', 'Итого: 21 документ', 'Итого: 112 документов',
  ])
  expect(line('en').slice(0, 2)).toEqual(['Total: 1 document', 'Total: 2 documents'])
  // В казахском после числа форма одна.
  expect(line('kk').slice(0, 2)).toEqual(['Барлығы: 1 құжат', 'Барлығы: 2 құжат'])
})
