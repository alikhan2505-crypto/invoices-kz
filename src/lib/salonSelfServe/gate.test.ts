import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isAllowlistedTester, salonSelfServeAvailableFor, salonTesterEmails } from './gate'

function fakeDb(opts: { isAdmin?: boolean; email?: string | null; confirmed?: boolean; profileError?: boolean }) {
  return {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: async () => opts.profileError
            ? { data: null, error: { message: 'boom' } }
            : { data: { is_admin: opts.isAdmin === true }, error: null },
        }),
      }),
    }),
    auth: {
      admin: {
        getUserById: async () => ({
          data: { user: opts.email ? { email: opts.email, email_confirmed_at: opts.confirmed === false ? null : '2026-12-01T00:00:00Z' } : null },
          error: null,
        }),
      },
    },
  } as unknown as SupabaseClient
}

describe('salonTesterEmails', () => {
  it('splits by comma, trims and lowercases', () => {
    expect(salonTesterEmails(' A@x.kz, b@Y.kz ,,')).toEqual(['a@x.kz', 'b@y.kz'])
    expect(salonTesterEmails(undefined)).toEqual([])
  })
})

describe('salonSelfServeAvailableFor', () => {
  it('open to everyone with SALON_SELF_SERVE_PUBLIC=1', async () => {
    expect(await salonSelfServeAvailableFor(fakeDb({}), 'u1', { SALON_SELF_SERVE_PUBLIC: '1' })).toBe(true)
  })
  it('admin passes', async () => {
    expect(await salonSelfServeAvailableFor(fakeDb({ isAdmin: true }), 'u1', {})).toBe(true)
  })
  it('tester with a confirmed e-mail from the list passes', async () => {
    expect(await salonSelfServeAvailableFor(fakeDb({ email: 'Test@X.kz' }), 'u1', { SALON_SELF_SERVE_ALLOW_EMAILS: 'test@x.kz' })).toBe(true)
  })
  it('unconfirmed e-mail, e-mail not in the list, empty list: closed', async () => {
    expect(await salonSelfServeAvailableFor(fakeDb({ email: 'test@x.kz', confirmed: false }), 'u1', { SALON_SELF_SERVE_ALLOW_EMAILS: 'test@x.kz' })).toBe(false)
    expect(await salonSelfServeAvailableFor(fakeDb({ email: 'other@x.kz' }), 'u1', { SALON_SELF_SERVE_ALLOW_EMAILS: 'test@x.kz' })).toBe(false)
    expect(await salonSelfServeAvailableFor(fakeDb({ email: 'test@x.kz' }), 'u1', {})).toBe(false)
  })
  it('profile read error is not an admin pass', async () => {
    expect(await salonSelfServeAvailableFor(fakeDb({ profileError: true }), 'u1', {})).toBe(false)
  })
})

describe('isAllowlistedTester', () => {
  const env = { SALON_SELF_SERVE_ALLOW_EMAILS: 'test@x.kz' }
  it('only a confirmed e-mail from the list', async () => {
    expect(await isAllowlistedTester(fakeDb({ email: 'Test@X.kz' }), 'u1', env)).toBe(true)
    expect(await isAllowlistedTester(fakeDb({ email: 'test@x.kz', confirmed: false }), 'u1', env)).toBe(false)
    expect(await isAllowlistedTester(fakeDb({ email: 'other@x.kz' }), 'u1', env)).toBe(false)
  })
  it('SALON_SELF_SERVE_PUBLIC does not make anyone a tester', async () => {
    expect(await isAllowlistedTester(fakeDb({ email: 'other@x.kz' }), 'u1', { ...env, SALON_SELF_SERVE_PUBLIC: '1' })).toBe(false)
  })
})
