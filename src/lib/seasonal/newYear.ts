// Новогоднее оформление главной и /tools (решение основателя 25.12.2026:
// «Главная + бесплатные /tools», «Лёгкий снег + строка», «Само 8 января»).
// Снег только на главной; на /tools одна строка, без снега: там рабочие формы.
//
// Включено только после просмотра основателем (правило «новое за гейтом»):
// до этого видно по ?ny=1 (или ?ny=before / ?ny=after, чтобы посмотреть обе
// надписи). Выключается само: границы по Алматы (UTC+5).

export type NewYearLang = 'ru' | 'kk' | 'en'
export type NewYearPhase = 'before' | 'after'

export const NEW_YEAR_ON = false

export const NEW_YEAR_PARAM = 'ny'

// 20.12.2026 00:00, 01.01.2027 00:00 и 08.01.2027 00:00 по Алматы.
export const NEW_YEAR_START = Date.UTC(2026, 11, 19, 19)
export const NEW_YEAR_EVE = Date.UTC(2026, 11, 31, 19)
export const NEW_YEAR_END = Date.UTC(2027, 0, 7, 19)

export function newYearPhase(now: Date): NewYearPhase | null {
  const t = now.getTime()
  if (t < NEW_YEAR_START || t >= NEW_YEAR_END) return null
  return t < NEW_YEAR_EVE ? 'before' : 'after'
}

/** Что показывать прямо сейчас: гейт, просмотр по ?ny=..., календарь. */
export function resolveNewYearPhase(now: Date, search: string, on: boolean = NEW_YEAR_ON): NewYearPhase | null {
  let preview: string | null = null
  try { preview = new URLSearchParams(search).get(NEW_YEAR_PARAM) } catch { preview = null }
  if (preview === 'before' || preview === 'after') return preview
  if (!on && preview !== '1') return null
  return newYearPhase(now)
}

/** Значение для серверной отрисовки (статичная страница собирается в сезон). */
export function serverNewYearPhase(now: Date, on: boolean = NEW_YEAR_ON): NewYearPhase | null {
  return on ? newYearPhase(now) : null
}

// kk: «Келе жатқан Жаңа жылыңызбен» и «Жаңа жылыңызбен» — устойчивые
// поздравления; перед включением вычитывает основатель (правило kk-текстов).
export const NEW_YEAR_COPY: Record<NewYearLang, Record<NewYearPhase, string>> = {
  ru: { before: 'С наступающим Новым 2027 годом!', after: 'С Новым 2027 годом!' },
  kk: { before: 'Келе жатқан Жаңа 2027 жылыңызбен!', after: 'Жаңа 2027 жылыңызбен!' },
  en: { before: 'Happy holidays and a happy 2027!', after: 'Happy New Year 2027!' },
}

/** Язык /tools по адресу: /tools/kk/... и /tools/en/..., остальное ru. */
export function toolsLangFromPath(pathname: string | null | undefined): NewYearLang {
  const seg = (pathname ?? '').split('/')[2]
  return seg === 'kk' || seg === 'en' ? seg : 'ru'
}
