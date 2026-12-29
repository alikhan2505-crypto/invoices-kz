import { describe, expect, it } from 'vitest'
import { almatyDateKey, followOnAfterPlan, reminderStage, reminderWindowEnd } from './stage'

const d = (s: string) => new Date(s)
// Крон: 05:00 UTC = 10:00 Алматы.
const END = d('2027-01-14T07:56:00Z') // 14 января, 12:56 Алматы

describe('reminderStage', () => {
  it('за 3 дня, а при пропуске крона за 2 и за 1', () => {
    expect(reminderStage(END, d('2027-01-10T05:00:00Z'))).toBeNull()
    expect(reminderStage(END, d('2027-01-11T05:00:00Z'))).toBe('before')
    expect(reminderStage(END, d('2027-01-12T05:00:00Z'))).toBe('before')
    expect(reminderStage(END, d('2027-01-13T05:00:00Z'))).toBe('before')
  })
  it('в день окончания, но не после самого окончания', () => {
    expect(reminderStage(END, d('2027-01-14T05:00:00Z'))).toBe('today')
    expect(reminderStage(END, d('2027-01-14T07:56:00Z'))).toBeNull()
    expect(reminderStage(END, d('2027-01-15T05:00:00Z'))).toBeNull()
  })
  it('сутки считаются по Алматы, а не по UTC', () => {
    // 13 января 20:00 UTC = 14 января 01:00 Алматы.
    const end = d('2027-01-13T20:00:00Z')
    expect(almatyDateKey(end)).toBe('2027-01-14')
    expect(reminderStage(end, d('2027-01-10T05:00:00Z'))).toBeNull()
    expect(reminderStage(end, d('2027-01-11T05:00:00Z'))).toBe('before')
    expect(reminderStage(end, d('2027-01-12T05:00:00Z'))).toBe('before')
    expect(reminderStage(end, d('2027-01-13T05:00:00Z'))).toBe('eve')
    expect(reminderStage(end, d('2027-01-13T19:30:00Z'))).toBe('today')
  })
  it('кончится раньше, чем завтра отработает крон (до 11:00 Алматы): последнее напоминание накануне', () => {
    const eve = d('2027-01-13T05:00:00Z')
    expect(reminderStage(d('2027-01-13T19:00:00Z'), eve)).toBe('eve') // 14 января 00:00
    expect(reminderStage(d('2027-01-14T05:59:59Z'), eve)).toBe('eve')
    expect(reminderStage(d('2027-01-14T06:00:00Z'), eve)).toBe('before')
  })
  it('граница выборки совпадает с границей этапа', () => {
    const now = d('2027-01-11T05:00:00Z')
    const edge = reminderWindowEnd(now)
    expect(edge.toISOString()).toBe('2027-01-14T19:00:00.000Z')
    expect(reminderStage(new Date(edge.getTime() - 1), now)).toBe('before')
    expect(reminderStage(edge, now)).toBeNull()
  })
})

describe('followOnAfterPlan', () => {
  it('ничего не осталось', () => {
    expect(followOnAfterPlan({ plan: 'pro', plan_expires_at: '2027-01-14T07:56:00' }, END)).toBeNull()
    expect(followOnAfterPlan({ plan: 'pro', bonus_expires_at: '2027-01-12T07:00:00' }, END)).toBeNull()
  })
  it('бонус дольше тарифа', () => {
    expect(followOnAfterPlan({ plan: 'pro', plan_expires_at: '2027-01-14T07:56:00', bonus_expires_at: '2027-01-20T07:00:00' }, END))
      .toEqual({ kind: 'bonus', until: d('2027-01-20T07:00:00Z') })
  })
  it('пробный дольше тарифа', () => {
    expect(followOnAfterPlan({ plan: 'basic', plan_expires_at: '2027-01-14T07:56:00', trial_expires_at: '2027-01-16T07:00:00+00:00' }, END))
      .toEqual({ kind: 'trial', until: d('2027-01-16T07:00:00Z') })
  })
  it('бонус кончается в тот же день: обещать нечего', () => {
    expect(followOnAfterPlan({ plan: 'basic', plan_expires_at: '2027-01-14T07:56:00', bonus_expires_at: '2027-01-14T12:00:00' }, END)).toBeNull()
  })
})
