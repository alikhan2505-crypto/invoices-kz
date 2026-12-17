import { describe, it, expect } from 'vitest'
import { TOOL_SESSION_PROFILE_COLUMNS, toolAccessFromProfile } from './useToolSession'

// Доступ вошедшего в инструментах /tools считается по строке профиля, которую база
// отдаёт ТОЛЬКО в запрошенных колонках. Без trial_docs в списке пробный «с документами»
// видел предложение пакета за 990 ₸ на КП/АВР/накладные, которые у него уже есть.
const pick = (row: Record<string, unknown>, cols: string) =>
  Object.fromEntries(cols.split(',').map(c => c.trim()).filter(c => c in row).map(c => [c, row[c]]))

const future = new Date(Date.now() + 3 * 86_400_000).toISOString()
const base = { is_admin: false, plan: 'free', plan_expires_at: null, bonus_expires_at: null, trial_expires_at: null, trial_docs: false }
const access = (row: Record<string, unknown>) => toolAccessFromProfile(pick(row, TOOL_SESSION_PROFILE_COLUMNS))

describe('useToolSession access', () => {
  it('a trial with trial_docs has the documents (no 990 upsell), but not Kaspi Bot', () => {
    expect(access({ ...base, trial_expires_at: future, trial_docs: true })).toEqual({ kaspi: false, docs: true })
  })

  it('a plain trial without trial_docs does not have the documents', () => {
    expect(access({ ...base, trial_expires_at: future })).toEqual({ kaspi: false, docs: false })
  })

  it('Pro has both', () => {
    expect(access({ ...base, plan: 'pro' })).toEqual({ kaspi: true, docs: true })
  })

  it('admin without Pro has both', () => {
    expect(access({ ...base, is_admin: true })).toEqual({ kaspi: true, docs: true })
  })

  it('free has neither; no row means no access', () => {
    expect(access(base)).toEqual({ kaspi: false, docs: false })
    expect(toolAccessFromProfile(null)).toEqual({ kaspi: false, docs: false })
  })
})
