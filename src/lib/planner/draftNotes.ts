// Заметка заявки ИИ-агента по частям, только для показа (№ 71, 01.01.2027). Пишет её clientWords
// (src/lib/aiAgent/bookingMaster.ts): «заметка; Агент предлагал: X; Клиент писал: «a / b»».
// Прячем лишь строки, где одно имя или телефон этой же заявки: они уже стоят строкой выше.
export interface DraftNotes {
  note: string | null
  offered: string | null
  said: string[]
}

const SHAPE = /^(?:([^]+?); )??(?:Агент предлагал: ([^;]+); )?Клиент писал: «([^]+)»$/
const PHONE = /\+?\d[\d\s()-]{8,}\d/
const clean = (s: string) => s.toLowerCase().replace(/^[\s.,!]+|[\s.,!]+$/g, '')
const lastDigits = (s: string | null) => (s ?? '').replace(/\D/g, '').slice(-10)

/** null: строка другого вида, показываем её как есть. */
export function draftNotes(notes: string | null, name: string | null, phone: string | null): DraftNotes | null {
  const parts = notes?.match(SHAPE)
  if (!parts) return null
  const ownName = clean(name ?? '')
  const ownPhone = lastDigits(phone)
  const known = (line: string) => {
    const rest = line.replace(PHONE, m => (ownPhone.length === 10 && lastDigits(m) === ownPhone ? '' : m))
    const left = clean(rest)
    return left ? left === ownName : rest !== line
  }
  const said = parts[3]
    // «…» сервер ставит на месте вырезанного: кусок после него другая реплика или её хвост.
    .replace(/(^| )… \/ /g, '$1…')
    .split(/ \/ |\n| (?=…)/)
    .map(line => line.trim())
    .filter(line => line && line !== '/' && !known(line))
  return { note: parts[1] ?? null, offered: parts[2] ?? null, said }
}
