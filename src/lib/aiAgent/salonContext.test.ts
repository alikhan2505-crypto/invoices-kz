import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { formatWithWeekday, buildSalonBlock, loadAgentSalonInfo } from './salonContext'

// Cross-checked against Intl's own independent weekday calculation (a
// completely separate code path from this file's WEEKDAY_RU table) rather
// than hardcoding "18.09.2026 is a Friday" from memory -- the live bug
// this test guards against (18.09.2026: the model was asked to book
// "пятница" and answered with a date that wasn't a Friday at all) was
// exactly a case of trusting arithmetic/memory instead of a real
// calendar.
function intlWeekdayRu(d: Date): string {
  return new Intl.DateTimeFormat('ru-RU', { weekday: 'long', timeZone: 'UTC' }).format(d)
}

describe('formatWithWeekday', () => {
  it('agrees with Intl\'s own weekday calculation across a full week', () => {
    const start = Date.UTC(2026, 8, 14) // arbitrary anchor, a Monday per the calendar -- verified below against Intl, not assumed
    for (let i = 0; i < 7; i++) {
      const d = new Date(start + i * 24 * 60 * 60 * 1000)
      const [, ours] = formatWithWeekday(d).match(/\((.+)\)/)!
      expect(ours).toBe(intlWeekdayRu(d))
    }
  })

  it('formats as YYYY-MM-DD (weekday)', () => {
    const d = new Date(Date.UTC(2026, 8, 18))
    expect(formatWithWeekday(d)).toBe(`2026-09-18 (${intlWeekdayRu(d)})`)
  })
})

describe('buildSalonBlock', () => {
  it('includes the current time (not just a bare date) and a 14-day date/weekday lookup table', () => {
    const block = buildSalonBlock({
      siteId: 'x', name: 'Тест', services: [], masters: [], masterCategories: [], upcomingBookings: [],
    })
    expect(block).toContain('Сейчас:')
    // HH:MM right after the weekday parens -- live incident 18.09.2026:
    // a bare date with no time let the model confirm a same-day slot
    // that had already passed hours earlier.
    expect(block).toMatch(/Сейчас: \d{4}-\d{2}-\d{2} \([а-яё]+\), \d{2}:\d{2}/)
    expect(block).toContain('Даты на ближайшие две недели')
    // 14 entries, each carrying a weekday in parens -- a coarse but honest
    // check that the lookup table actually has 14 rows, not e.g. 1.
    expect(block.match(/\([а-яё]+\)/g)?.length).toBe(15) // 14 table rows + 1 for "Сейчас:"
  })
})

// Черновик могли заполнить до планировщика: часы в описании и часы салона расходятся.
describe('buildSalonBlock hours', () => {
  const hours = (workingHours?: string) => buildSalonBlock({ siteId: 'x', name: 'Тест', services: [], masters: [], masterCategories: [], upcomingBookings: [], workingHours })
  it('says the planner hours win over the description', () => {
    expect(hours('09:00-21:00')).toContain('Часы работы: 09:00-21:00. Если в описании указаны другие часы, верны эти.')
  })
  it('without planner hours adds nothing', () => {
    expect(hours()).not.toContain('верны эти')
  })
})

// Находка основателя 28.12: агент видел только начала занятых слотов, без длительности, и мог
// предложить время внутри чужой записи. Теперь у слота есть конец (минуты записи или услуги).
describe('buildSalonBlock busy slots', () => {
  it('a busy slot shows its start and end, so the model sees the whole interval', () => {
    const block = buildSalonBlock({
      siteId: 'x', name: 'Тест', services: [], masters: ['Лариса'], masterCategories: [],
      upcomingBookings: [{ startsAt: '2026-12-30T10:00:00.000Z', endsAt: '2026-12-30T11:30:00.000Z', masterName: 'Лариса' }],
    })
    expect(block).toMatch(/30\.12\.2026, 15:00–16:30 \(Лариса\)/)
    expect(block).toContain('не предлагай время, которое пересекается')
  })
})

// Кнопка сценария «Сначала узнать цены» обещает цену и длительность, а в промпте были только
// названия услуг. Названия остаются отдельной строкой: по ним запись сверяется со списком салона.
describe('buildSalonBlock service prices', () => {
  const block = async (services: unknown) => {
    const site = { select: () => site, eq: () => site, maybeSingle: async () => ({ data: { salon: { name: 'Тест', services, masters: [] } } }) }
    const bookings = { select: () => bookings, eq: () => bookings, neq: () => bookings, gte: () => bookings, lte: () => bookings, order: () => bookings, limit: async () => ({ data: [] }) }
    const db = { from: (t: string) => (t === 'salon_sites' ? site : bookings) }
    const info = await loadAgentSalonInfo(db as unknown as SupabaseClient, 's1')
    return buildSalonBlock(info!)
  }

  it('gives price and minutes only for the services where they are filled in', async () => {
    const text = await block([
      { name: 'Маникюр', price: '6000', duration: '60' },
      { name: 'Стрижка', price: 'от 5 000 ₸', duration: '90 мин' },
      { name: 'Укладка', price: 7000 },
      { name: 'Брови', price: '', duration: 30 },
      { name: 'Макияж', price: '0', duration: '' },
    ])
    expect(text).toContain('Услуги: Маникюр, Стрижка, Укладка, Брови, Макияж.')
    expect(text).toContain('Цены и длительность услуг: Маникюр: 6 000 ₸, 1 час; Стрижка: от 5 000 ₸, 90 мин; Укладка: 7 000 ₸; Брови: 30 минут.')
    expect(text).toContain('не выдумывай')
    // Старые цены в описании и правило каталога Kaspi «ТОЛЬКО эти цены» не должны перебивать.
    expect(text).toContain('Если в описании указаны другие цены или длительность услуг, верны эти.')
    expect(text).toContain('Правило про цены только из каталога относится к товарам, а не к услугам.')
  })

  it('a salon without prices and minutes gets no extra line', async () => {
    const text = await block([{ name: 'Маникюр' }, { name: 'Стрижка', price: ' ', duration: '0' }])
    expect(text).toContain('Услуги: Маникюр, Стрижка.')
    expect(text).not.toContain('Цены и длительность')
    expect(text).not.toMatch(/верны эти|каталог/)
  })
})
