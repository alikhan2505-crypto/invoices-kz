import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { FakeDb } from './fakeDb.test-util'
import { computeJourney, loadJourneyFacts, plannerHint, NO_SALON_FACTS, type JourneyFacts } from './journey'

const facts = (p: Partial<JourneyFacts>): JourneyFacts => ({ ...NO_SALON_FACTS, hasSalon: true, ...p })
const states = (f: JourneyFacts) => Object.fromEntries(computeJourney(f).map((s) => [s.key, s.state]))

describe('computeJourney', () => {
  it('no salon yet: the planner is the next step, the rest todo or soon', () => {
    expect(states(NO_SALON_FACTS)).toEqual({
      planner: 'next', first_booking: 'todo', agent: 'todo',
      accounting: 'soon', kaspi_qr: 'soon', site: 'soon', reminders: 'soon',
    })
  })
  it('salon without bookings: first booking is next', () => {
    expect(states(facts({}))).toMatchObject({ planner: 'done', first_booking: 'next', agent: 'todo' })
  })
  it('bookings but no agent: the agent is next', () => {
    expect(states(facts({ bookingCount: 2 }))).toMatchObject({ first_booking: 'done', agent: 'next' })
  })
  it('agent connected: no next step among open ones, accounting stays soon', () => {
    const s = states(facts({ bookingCount: 5, hasAgent: true }))
    expect(s).toMatchObject({ agent: 'done', accounting: 'soon' })
    expect(Object.values(s)).not.toContain('next')
  })
  it('data-driven done even for soon steps (linked CRM, published site)', () => {
    expect(states(facts({ crmLinked: true, published: true }))).toMatchObject({ accounting: 'done', site: 'done' })
  })
  it('keeps the fixed order', () => {
    expect(computeJourney(NO_SALON_FACTS).map((s) => s.key)).toEqual(['planner', 'first_booking', 'agent', 'accounting', 'kaspi_qr', 'site', 'reminders'])
  })
})

describe('plannerHint', () => {
  it('suggests the agent from 3 bookings when there is no agent', () => {
    expect(plannerHint(facts({ bookingCount: 2 }))).toBeNull()
    expect(plannerHint(facts({ bookingCount: 3 }))).toEqual({ key: 'agent', count: 3 })
    expect(plannerHint(facts({ bookingCount: 9, hasAgent: true }))).toBeNull()
  })
})

describe('loadJourneyFacts', () => {
  it('counts the salon bookings and finds the owner agent linked to this salon', async () => {
    const fake = new FakeDb()
    fake.tables.salon_bookings = [{ site_id: 's1' }, { site_id: 's1' }, { site_id: 's2' }]
    fake.tables.ai_agents = [{ id: 'a1', user_id: 'u1', salon_site_id: 's1' }, { id: 'a2', user_id: 'u2', salon_site_id: 's1' }]
    const f = await loadJourneyFacts(fake as unknown as SupabaseClient, { id: 's1', crm_org_id: 'org1', status: 'draft' }, 'u1')
    expect(f).toEqual({ hasSalon: true, bookingCount: 2, hasAgent: true, crmLinked: true, published: false })
  })
  it('черновик мастера агентом не считается, запущенный и уже отвечающий считаются', async () => {
    const fake = new FakeDb()
    const hasAgent = async () => (await loadJourneyFacts(fake as unknown as SupabaseClient, { id: 's1', crm_org_id: null, status: 'draft' }, 'u1')).hasAgent
    const row = { id: 'a1', user_id: 'u1', salon_site_id: 's1', is_enabled: false, launched_at: null as string | null }
    fake.tables.ai_agents = [row]
    expect(await hasAgent()).toBe(false)
    // Второй агент того же салона запущен: порядок строк не важен.
    fake.tables.ai_agents = [row, { ...row, id: 'a2', launched_at: '2026-12-28T00:00:00Z' }]
    expect(await hasAgent()).toBe(true)
    // Старый агент без launched_at, но включён и с каналом: клиентам он отвечает.
    fake.tables.ai_agents = [{ ...row, is_enabled: true }]
    expect(await hasAgent()).toBe(false)
    fake.tables.ai_agent_channel_connections = [{ agent_id: 'a1', channel: 'whatsapp', status: 'active' }]
    expect(await hasAgent()).toBe(true)
  })
  it('agent of another owner does not count', async () => {
    const fake = new FakeDb()
    fake.tables.ai_agents = [{ id: 'a2', user_id: 'u2', salon_site_id: 's1' }]
    const f = await loadJourneyFacts(fake as unknown as SupabaseClient, { id: 's1', crm_org_id: null, status: 'published' }, 'u1')
    expect(f).toEqual({ hasSalon: true, bookingCount: 0, hasAgent: false, crmLinked: false, published: true })
  })
})
