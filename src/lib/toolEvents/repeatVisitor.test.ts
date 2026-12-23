import { describe, expect, it } from 'vitest'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'
import { isRepeatDocVisitor, repeatWindow } from './repeatVisitor'

// 23.12.2026 12:00 по Алматы = 07:00 UTC.
const NOW = Date.parse('2026-12-23T07:00:00Z')
const V = 'a1b2c3d4-e5f6-4a00-8000-000000000001'

function db(rows: Record<string, unknown>[]) {
  const f = new FakeDb()
  f.tables.tool_events = rows
  return f as never
}

describe('повторный гость: документ в другой день (Г1)', () => {
  it('окно: с начала дня по Алматы назад на 90 дней', () => {
    expect(repeatWindow(NOW)).toEqual({ since: '2026-09-23T19:00:00.000Z', before: '2026-12-22T19:00:00.000Z' })
  })

  it('документ вчера по Алматы: повторный', async () => {
    expect(await isRepeatDocVisitor(db([{ visitor: V, event: 'doc', tool: 'avr', created_at: '2026-12-22T18:59:00.000Z' }]), V, NOW)).toBe(true)
  })

  it('документ только сегодня (после полуночи по Алматы): не повторный', async () => {
    expect(await isRepeatDocVisitor(db([{ visitor: V, event: 'doc', tool: 'kp', created_at: '2026-12-22T19:30:00.000Z' }]), V, NOW)).toBe(false)
  })

  it('чужой браузер, не документ или проверка БИН не считаются', async () => {
    const rows = [
      { visitor: 'other-visitor-0001', event: 'doc', tool: 'avr', created_at: '2026-12-20T10:00:00.000Z' },
      { visitor: V, event: 'view', tool: 'avr', created_at: '2026-12-20T10:00:00.000Z' },
      { visitor: V, event: 'doc', tool: 'kontragent', created_at: '2026-12-20T10:00:00.000Z' },
    ]
    expect(await isRepeatDocVisitor(db(rows), V, NOW)).toBe(false)
  })

  it('старше 90 дней не считается', async () => {
    expect(await isRepeatDocVisitor(db([{ visitor: V, event: 'doc', tool: 'schet', created_at: '2026-09-01T10:00:00.000Z' }]), V, NOW)).toBe(false)
  })

  it('кривой id браузера: в базу не ходим, ответ «нет»', async () => {
    const throwing = { from: () => { throw new Error('no db') } } as never
    expect(await isRepeatDocVisitor(throwing, 'bad id!', NOW)).toBe(false)
  })

  it('ошибка базы: «нет», карточка остаётся прежней', async () => {
    const failing = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ gte: () => ({ lt: () => ({ limit: async () => ({ data: null, error: { message: 'x' } }) }) }) }) }) }) }) } as never
    expect(await isRepeatDocVisitor(failing, V, NOW)).toBe(false)
  })
})
