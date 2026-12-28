// Телефон, адрес и часы работы агента без отдельных колонок (28.12.2026): они
// лежат первыми строками ai_agents.business_description, ниже свободный текст.
//
//   Телефон: +77763555177
//   Адрес: Алматы, Абая 1
//   Часы работы: 10:00-20:00
//   Маникюр, педикюр…
//
// Метки всегда русские: это текст для модели, в кабинете подписи полей свои на
// каждом языке. Разбор обратим: описание без таких строк в начале (все агенты
// до мастера с шаблонами) целиком остаётся свободным текстом и собирается
// обратно байт в байт. Строки, которых разбор не узнал, тоже остаются в тексте.

export type BusinessProfile = { phone: string; address: string; hours: string; text: string }
export type ProfileField = 'phone' | 'address' | 'hours'

export const EMPTY_PROFILE: BusinessProfile = { phone: '', address: '', hours: '', text: '' }

// Порядок строк в описании: разбор принимает их только в этом порядке, каждую
// не больше одного раза, иначе собрать описание обратно таким же нельзя.
const FIELDS: ProfileField[] = ['phone', 'address', 'hours']
const LABELS: Record<ProfileField, string> = { phone: 'Телефон', address: 'Адрес', hours: 'Часы работы' }

// Предел длины поля (он же maxLength в форме). Строка длиннее это не поле, а
// описание одним абзацем, начатое с «Адрес: …»: она остаётся свободным текстом.
export const FIELD_LIMITS: Record<ProfileField, number> = { phone: 40, address: 100, hours: 100 }

// С какой длины свободный текст считается описанием бизнеса (setupWizard.ts).
export const MIN_BUSINESS_DESCRIPTION_CHARS = 80

// Телефоном считается один номер без слов: форма хранит только его, и
// «пишите в WhatsApp» или имя рядом с номером при сохранении пропали бы.
const PHONE_LINE = /^(?=.*\d)\+?[\d\s()-]+$/

const fits = (field: ProfileField, value: string) => value.length <= FIELD_LIMITS[field] && (field !== 'phone' || PHONE_LINE.test(value))

const isLongLine = (d: string) => !d.includes('\n') && d.length >= MIN_BUSINESS_DESCRIPTION_CHARS

const oneLine = (v: string) => v.replace(/\s+/g, ' ').trim()

export function composeDescription(p: BusinessProfile): string {
  const lines = FIELDS
    .map(f => ({ f, value: oneLine(p[f]) }))
    .filter(x => x.value)
    .map(x => `${LABELS[x.f]}: ${x.value}`)
  if (lines.length === 0) return p.text
  if (p.text) return `${lines.join('\n')}\n${p.text}`
  // Единственное длинное поле: перенос в конце отличает его от рассказа одной
  // строкой (parseDescription), иначе поле прочиталось бы свободным текстом.
  return lines.length === 1 && isLongLine(lines[0]) ? `${lines[0]}\n` : lines.join('\n')
}

export function parseDescription(description: string | null | undefined): BusinessProfile {
  const out: BusinessProfile = { ...EMPTY_PROFILE }
  let rest = description || ''
  let from = 0
  // Всё описание одной длинной строкой: это рассказ о бизнесе, начатый с
  // «Адрес: …», а не адрес. Полем он был бы «описанием пусто». Длинное поле
  // composeDescription всегда пишет с переносом, сюда оно не попадает.
  if (isLongLine(rest)) return { ...out, text: rest }
  while (from < FIELDS.length) {
    const end = rest.indexOf('\n')
    const line = end === -1 ? rest : rest.slice(0, end)
    const index = FIELDS.findIndex((f, i) => i >= from && line.startsWith(`${LABELS[f]}: `))
    if (index === -1) break
    const field = FIELDS[index]
    const value = line.slice(LABELS[field].length + 2)
    // Пустое значение или лишние пробелы: такую строку писал не мастер, она
    // остаётся в свободном тексте как есть.
    if (!value || value !== oneLine(value) || !fits(field, value)) break
    out[field] = value
    rest = end === -1 ? '' : rest.slice(end + 1)
    from = index + 1
  }
  out.text = rest
  return out
}

/** Описание без строки часов: у связанного салона часы ведёт планировщик. */
export function withoutHours(description: string | null | undefined): string {
  return composeDescription({ ...parseDescription(description), hours: '' })
}

/** Свободный текст описания: телефон и адрес знанием о бизнесе не считаются. */
export function freeText(description: string | null | undefined): string {
  return parseDescription(description).text
}

/** Поле уже названо где-то в свободном тексте: подставлять его второй раз не нужно. */
export function mentionsField(text: string, field: ProfileField): boolean {
  return text.toLowerCase().includes(`${LABELS[field].toLowerCase()}:`)
}
