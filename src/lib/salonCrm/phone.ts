// Телефон клиента салона → цифры формата 7XXXXXXXXXX: так клиент однозначно находится в
// контрагентах CRM, как бы ни записали номер («+7 701 123-45-67», «8701…», «701…»).
// Нечитаемый номер даёт null: контрагента по нему не ищем и не создаём.
export function normalizePhone(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 11 && (digits.startsWith('7') || digits.startsWith('8'))) return `7${digits.slice(1)}`
  if (digits.length === 10) return `7${digits}`
  if (digits.length >= 11 && digits.length <= 15) return digits
  return null
}
