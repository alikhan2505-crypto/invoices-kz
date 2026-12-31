// Что из ответа сервера считать новым для звука планировщика (просьба основателя 29.12): заявка ИИ-агента или
// запись, которой экран ещё не видел и которая создана после прошлого ответа, либо заявка, которая после ошибки
// снова ждёт ответа (31.12). Одного «не видел» мало: старая
// запись входит в окно выборки сама (окно двигается каждый день) или переносом.
import type { AgendaResponse, Booking, Draft } from './agenda'

// Запись могла попасть в базу одновременно с прошлым запросом и в его ответ не войти.
const OVERLAP_MS = 60_000
// Первый список: заявка моложе этого и ещё ждёт ответа, значит пришла, пока страницы не было (Safari выгружает
// вкладку, пока телефон спит). Старше: человек её уже видел или видит сейчас, при каждом открытии не звенеть.
const FRESH_DRAFT_MS = 5 * 60_000

type Slot = { service_name: string; starts_at: string; conversation_id?: string | null }
type List = { ids: Set<string>; readAt: number }

const slotKey = (s: Slot) => `${s.conversation_id ?? ''}|${new Date(s.starts_at).getTime()}|${s.service_name}`

export function trackArrivals() {
  let salonId: string | null = null
  // null: список ещё ни разу не прочитался. Первый прочитанный это точка отсчёта, звучат в нём только свежие заявки.
  let drafts: List | null = null
  let bookings: List | null = null
  // Заявки, которые в прошлом списке были с ошибкой.
  let failed = new Set<string>()
  // Записи, о которых экран уже знает: из виденных заявок и созданные здесь же.
  let expected: string[] = []

  // Строки, которых экран не видел и которые созданы после прошлого прочитанного списка.
  function unseen<T extends Draft | Booking>(list: List | null, rows: T[]): T[] {
    if (!list) return []
    return rows.filter(r => !list.ids.has(r.id) && Date.parse(r.created_at ?? '') > list.readAt - OVERLAP_MS)
  }

  function read(list: List | null, rows: (Draft | Booking)[], readAt: number): List {
    const ids = list?.ids ?? new Set<string>()
    for (const r of rows) ids.add(r.id)
    return { ids, readAt }
  }

  function takeExpected(b: Booking): boolean {
    const i = expected.indexOf(slotKey(b))
    if (i < 0) return false
    expected.splice(i, 1)
    return true
  }

  return {
    // Запись создана с этого экрана. Без id, если ответ сервера потерялся: узнаем её по услуге и времени.
    ownBooking({ id, ...slot }: Slot & { id?: string }) {
      if (id && bookings) bookings.ids.add(id)
      else expected.push(slotKey(slot))
    },

    // Вызывать на каждый ответ, попавший на экран.
    hasNew(data: AgendaResponse): boolean {
      const at = Date.parse(data.at ?? '')
      // Без времени и салона сравнивать не с чем. Разберёмся на следующем ответе.
      if (!data.salonId || Number.isNaN(at)) return false
      if (data.salonId !== salonId) {
        // Первый ответ, или в этом браузере вошли в другой салон.
        salonId = data.salonId
        drafts = bookings = null
        expected = []
      }
      const nextBookings = data.schedule?.bookings ?? null
      if (!data.drafts && !nextBookings) {
        // «Без изменений»: оба списка прочитаны и те же.
        if (drafts) drafts.readAt = at
        if (bookings) bookings.readAt = at
        return false
      }

      let isNew = false
      if (data.drafts) {
        // С ошибкой и снова ждёт ответа: клиент изменил заявку после сбоя.
        isNew = drafts
          ? unseen(drafts, data.drafts).length > 0 || data.drafts.some(d => d.status === 'pending_approval' && failed.has(d.id))
          : data.drafts.some(d => d.status === 'pending_approval' && at - Date.parse(d.created_at ?? '') < FRESH_DRAFT_MS)
        for (const d of data.drafts) if (!drafts?.ids.has(d.id)) expected.push(slotKey(d))
        drafts = read(drafts, data.drafts, at)
        failed = new Set(data.drafts.filter(d => d.status === 'error').map(d => d.id))
      }
      if (nextBookings) {
        for (const b of unseen(bookings, nextBookings)) {
          if (!takeExpected(b) && b.status === 'confirmed') isNew = true
        }
        bookings = read(bookings, nextBookings, at)
      }
      return isNew
    },
  }
}
