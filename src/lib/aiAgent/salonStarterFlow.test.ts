import { describe, it, expect } from 'vitest'
import { parseFlowDefinition } from './flow'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FakeDb } from '@/lib/salonSelfServe/fakeDb.test-util'
import { triggerMatches } from '@/lib/triggerMatch'
import { SALON_STARTER_DEFINITION, ensureSalonStarterFlow, removeUntouchedSalonStarterFlow } from './salonStarterFlow'

describe('salon starter flow definition', () => {
  it('is a well-formed FlowDefinition per parseFlowDefinition\'s own runtime rules', () => {
    // Round-tripped through JSON the same way it actually travels once
    // read back out of the jsonb column -- the TS type alone doesn't
    // check parseFlowDefinition's runtime rules (no dangling nextStepId,
    // unique ids, non-empty text/label), only this does.
    const parsed = parseFlowDefinition(JSON.parse(JSON.stringify(SALON_STARTER_DEFINITION)))
    expect(parsed).not.toBeNull()
    expect(parsed?.steps.length).toBe(3)
    expect(parsed?.steps[0].id).toBe('greeting')
  })

  it('both non-greeting steps are terminal (buttons: []), so the customer\'s next free-text message falls through to the AI booking tool', () => {
    const nonGreeting = SALON_STARTER_DEFINITION.steps.filter((s) => s.id !== 'greeting')
    expect(nonGreeting.every((s) => s.buttons.length === 0)).toBe(true)
  })
})

describe('ensureSalonStarterFlow / removeUntouchedSalonStarterFlow', () => {
  // jsonb возвращает ключи в другом порядке: сравнение не должно на это смотреть.
  const reorder = (v: unknown): unknown => Array.isArray(v) ? v.map(reorder)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reorder(x)])) : v
  async function seeded() {
    const fake = new FakeDb()
    const db = fake as unknown as SupabaseClient
    await ensureSalonStarterFlow(db, 'a1')
    await ensureSalonStarterFlow(db, 'a1')
    return { fake, db, flow: fake.tables.ai_agent_flows[0] }
  }

  // Триггеры стоят раньше ИИ: фраза с услугой и временем должна дойти до create_booking_draft.
  it('живая фраза про запись доходит до ИИ, одно слово запускает сценарий', async () => {
    const { flow } = await seeded()
    const caught = (m: string) => (flow.trigger_words as string[]).some((w) => triggerMatches(m.toLowerCase(), w))
    for (const m of ['Хочу записаться на маникюр завтра в 15:00', 'Да, хочу записаться', 'можно запись на завтра?', 'Хочу забронировать время у Ларисы']) {
      expect([m, caught(m)]).toEqual([m, false])
    }
    for (const m of ['Запись', 'записаться!', 'бронь', 'Забронировать']) expect([m, caught(m)]).toEqual([m, true])
  })
  it('уже существующий сценарий со своими словами не переписывается', async () => {
    const fake = new FakeDb()
    const old = { id: 'f1', agent_id: 'a1', is_start: true, name: 'Запись на услугу', trigger_words: ['запись', 'записаться', 'бронь', 'забронировать'], definition: SALON_STARTER_DEFINITION }
    fake.tables.ai_agent_flows = [{ ...old }]
    await ensureSalonStarterFlow(fake as unknown as SupabaseClient, 'a1')
    expect(fake.tables.ai_agent_flows).toEqual([old])
  })
  it('сценарий создаётся один раз', async () => {
    const { fake } = await seeded()
    expect(fake.tables.ai_agent_flows).toHaveLength(1)
  })
  it('нетронутый сценарий убирается, чужие сценарии остаются', async () => {
    const { fake, db, flow } = await seeded()
    flow.definition = reorder(flow.definition)
    fake.tables.ai_agent_flows.push({ id: 'x', agent_id: 'a1', is_start: false, name: 'Свой', trigger_words: [], definition: {} })
    fake.tables.ai_agent_flows.push({ ...flow, id: 'y', agent_id: 'a2' })
    await removeUntouchedSalonStarterFlow(db, 'a1')
    expect(fake.tables.ai_agent_flows.map((f) => f.id)).toEqual(['x', 'y'])
  })
  it.each([
    ['название', { name: 'Моя запись' }],
    ['слова', { trigger_words: ['запись'] }],
    ['текст', { definition: { steps: [{ ...SALON_STARTER_DEFINITION.steps[0], text: 'Привет!' }, ...SALON_STARTER_DEFINITION.steps.slice(1)] } }],
  ])('сценарий с изменённым полем «%s» остаётся', async (_n, change) => {
    const { fake, db, flow } = await seeded()
    Object.assign(flow, change)
    await removeUntouchedSalonStarterFlow(db, 'a1')
    expect(fake.tables.ai_agent_flows).toHaveLength(1)
  })
})
