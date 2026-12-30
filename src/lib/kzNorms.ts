// Нормы РК по годам: МРП, МЗП, ставка ОПВР и закон о бюджете, который их задаёт.
// Один источник для калькуляторов /tools/nalogi и /tools/zarplata (задача № 34,
// 28.12.2026): по умолчанию расчёт берёт нормы года, в котором сейчас Алматы,
// человек может выбрать другой год из NORMS_YEARS (30.12.2026).
//
// Первоисточники:
//   2026: Закон РК от 08.12.2025 № 239-VIII «О республиканском бюджете на
//     2026-2028 годы», ст. 7 (пп. 1 МЗП 85 000 ₸, пп. 4 МРП 4 325 ₸); значения
//     совпадают с MRP_2026 и MZP_2026 из mrp.ts (тест следит). ОПВР 3,5%
//     (Соц.К. ст. 251 п. 1, ставка 2026 года).
//   2027: Закон РК от 30.11.2026 № 14-I о республиканском бюджете, ст. 8: с
//     01.01.2027 МЗП 110 000 ₸, МРП 4 693 ₸ (кроме пособий и социальных выплат
//     по ст. 11, там 4 325 ₸; в наших калькуляторах таких выплат нет). Текст
//     сверен 28.12.2026 по копии https://base.spinform.ru/show_doc.fwx?rgn=179614 :
//     adilet.zan.kz отдаёт роботам пустую страницу, ссылку на adilet ниже
//     (Z2600000014) собрали по шаблону номеров, её надо открыть в браузере.
//     ОПВР 4,5% с 01.01.2027: ЕНПФ, https://www.enpf.kz/ru/services/pension/ups/330/281181/
//     («с 1 января 2027 года – в размере 4,5 процента», 2028 – 5%), проверено 28.12.2026.
//
// Остальные ставки (ОПВ 10%, СО 5%, ВОСМС 2%, ООСМС 3%, СН 6%, ИПН 10/15%) на
// 2027 год не менялись по известным нам источникам; если поменяются, их место здесь.

export type NormsYear = 2026 | 2027

/** Годы, для которых нормы известны и сверены. По возрастанию. */
export const NORMS_YEARS: readonly NormsYear[] = [2026, 2027]

export interface KzNorms {
  year: NormsYear
  /** Месячный расчётный показатель, ₸. */
  mrp: number
  /** Минимальная заработная плата, ₸. */
  mzp: number
  /** Ставка ОПВР как целая дробь [числитель, знаменатель], без float. */
  opvrRate: readonly [number, number]
  /** Дата сверки с первоисточниками (ISO). */
  checked: string
  /** Закон о республиканском бюджете, который задаёт МРП и МЗП года. */
  budgetLaw: { number: string; article: number; url: string }
}

export const NORMS: Readonly<Record<NormsYear, KzNorms>> = {
  2026: {
    year: 2026,
    mrp: 4_325,
    mzp: 85_000,
    opvrRate: [35, 1000],
    checked: '2026-10-24',
    budgetLaw: { number: '239-VIII', article: 7, url: 'https://adilet.zan.kz/rus/docs/Z2500000239' },
  },
  2027: {
    year: 2027,
    mrp: 4_693,
    mzp: 110_000,
    opvrRate: [45, 1000],
    checked: '2026-12-28',
    budgetLaw: { number: '14-I', article: 8, url: 'https://adilet.zan.kz/rus/docs/Z2600000014' },
  },
}

/** Алматы (весь Казахстан с 01.03.2024) живёт по UTC+5 без перехода на летнее время. */
const ALMATY_OFFSET_MS = 5 * 3600_000

/**
 * Год норм на момент `date` по времени Алматы. Раньше первого известного года
 * даёт первый, позже последнего даёт последний (новый год без сверенных норм
 * считается по последним известным, а не падает).
 */
export function normsYearAt(date: Date): NormsYear {
  const y = new Date(date.getTime() + ALMATY_OFFSET_MS).getUTCFullYear()
  const first = NORMS_YEARS[0]
  const last = NORMS_YEARS[NORMS_YEARS.length - 1]
  if (y <= first) return first
  if (y >= last) return last
  return (NORMS_YEARS.find(k => k === y) ?? last)
}

/** Год норм из адреса (?year=2026). Всё, чего нет в реестре, даёт null. */
export function parseNormsYear(raw: string | null): NormsYear | null {
  return NORMS_YEARS.find(y => String(y) === raw) ?? null
}

/**
 * Прошлый год норм, про который стоит напомнить, когда выбран `year`: до 25 февраля
 * этого года включительно (по Алматы) ещё считают прошлый период, последний срок это
 * налог по форме 910 за второе полугодие. Нет норм прошлого года: null.
 */
export function previousYearHint(year: NormsYear, now: Date): NormsYear | null {
  const previous = NORMS_YEARS.find(y => y === year - 1)
  const from26Feb = Date.UTC(year, 1, 26) - ALMATY_OFFSET_MS
  return previous !== undefined && now.getTime() < from26Feb ? previous : null
}

export function normsFor(year: NormsYear): KzNorms {
  return NORMS[year]
}

/** Ставка ОПВР в процентах числом: 3.5, 4.5. */
export function opvrPercent(year: NormsYear): number {
  const [n, d] = NORMS[year].opvrRate
  return (n * 100) / d
}

/** ВОСМС ИП за себя в месяц: 5% от 1,4 МЗП (5 950 ₸ в 2026, 7 700 ₸ в 2027). */
export function ipVosmsMonthly(year: NormsYear): number {
  return Math.round(1.4 * NORMS[year].mzp * 0.05)
}

/** Предельный годовой доход для упрощённой декларации: 600 000 МРП (НК ст. 723 п. 1 пп. 1). */
export function simplifiedIncomeLimit(year: NormsYear): number {
  return 600_000 * NORMS[year].mrp
}

/** Порог оборота для постановки на учёт по НДС: 10 000 МРП (НК ст. 99 п. 4 пп. 2). */
export function vatRegistrationThreshold(year: NormsYear): number {
  return 10_000 * NORMS[year].mrp
}
