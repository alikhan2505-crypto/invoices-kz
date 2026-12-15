// Цена услуги салона в виде строки («5 000 ₸», «от 5000», «5 000 – 8 000 тг») → число для
// подсказки суммы визита. Берётся первое число; диапазон и «от» дают нижнюю границу, а владелец
// сверяет сумму сам, прежде чем она уйдёт в учёт. Нечитаемая цена даёт null: сумму не выдумываем.

const NUMBER_RE = /\d{1,3}(?:[\s\u00a0\u202f]\d{3})+|\d+/

export function parsePriceKzt(price: unknown): number | null {
  if (typeof price !== 'string') return null
  const m = NUMBER_RE.exec(price)
  if (!m) return null
  const n = Number(m[0].replace(/[\s\u00a0\u202f]/g, ''))
  return Number.isSafeInteger(n) && n > 0 ? n : null
}

/** Название услуги без регистра и лишних пробелов: так сверяем запись с прайсом и номенклатурой. */
export function serviceKey(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Прайс салона: ключ названия → число (или null, если цена нечитаема). */
export function servicePriceMap(services: unknown): Record<string, number | null> {
  const out: Record<string, number | null> = {}
  if (!Array.isArray(services)) return out
  for (const s of services) {
    if (!s || typeof s !== 'object') continue
    const rec = s as Record<string, unknown>
    if (typeof rec.name !== 'string' || !rec.name.trim()) continue
    out[serviceKey(rec.name)] = parsePriceKzt(rec.price)
  }
  return out
}
