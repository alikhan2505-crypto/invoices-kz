import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cardTesterEmails, isCardTester } from './testers'

function clientWith(user: { email?: string; email_confirmed_at?: string | null } | null, error: unknown = null) {
  return { auth: { admin: { getUserById: async () => ({ data: { user }, error }) } } } as unknown as SupabaseClient
}

describe('cardTesterEmails', () => {
  it('разбирает список через запятую, без пробелов и в нижнем регистре', () => {
    expect(cardTesterEmails(' Damir@Freedompay.kz , a@b.kz ,, ')).toEqual(['damir@freedompay.kz', 'a@b.kz'])
  })
  it('пусто и undefined дают пустой список', () => {
    expect(cardTesterEmails('')).toEqual([])
    expect(cardTesterEmails(undefined)).toEqual([])
  })
})

describe('isCardTester', () => {
  const env = 'damir@freedompay.kz'
  it('пускает подтверждённый адрес из списка в любом регистре', async () => {
    const c = clientWith({ email: 'Damir@FreedomPay.kz', email_confirmed_at: '2026-12-15T00:00:00Z' })
    expect(await isCardTester(c, 'u1', env)).toBe(true)
  })
  it('не пускает адрес вне списка', async () => {
    const c = clientWith({ email: 'other@x.kz', email_confirmed_at: '2026-12-15T00:00:00Z' })
    expect(await isCardTester(c, 'u1', env)).toBe(false)
  })
  it('не пускает неподтверждённую почту', async () => {
    const c = clientWith({ email: 'damir@freedompay.kz', email_confirmed_at: null })
    expect(await isCardTester(c, 'u1', env)).toBe(false)
  })
  it('пустой список закрыт и базу не трогает', async () => {
    const c = { auth: { admin: { getUserById: async () => { throw new Error('не должен вызываться') } } } } as unknown as SupabaseClient
    expect(await isCardTester(c, 'u1', '')).toBe(false)
  })
  it('ошибка базы закрывает доступ', async () => {
    expect(await isCardTester(clientWith(null, { message: 'boom' }), 'u1', env)).toBe(false)
    const throwing = { auth: { admin: { getUserById: async () => { throw new Error('boom') } } } } as unknown as SupabaseClient
    expect(await isCardTester(throwing, 'u1', env)).toBe(false)
  })
})
