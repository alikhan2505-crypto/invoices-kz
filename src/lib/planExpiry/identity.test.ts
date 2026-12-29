import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authIdentityOrThrow } from './identity'

const getUserById = vi.fn()
const supabase = { auth: { admin: { getUserById } } } as unknown as SupabaseClient
const go = () => authIdentityOrThrow(supabase, 'u1', async () => {})
const fail = (status: number) => ({ data: { user: null }, error: { status, message: `http ${status}` } })
const user = (extra: object = {}) => ({ data: { user: { email: 'a@example.com', email_confirmed_at: '2026-01-01T00:00:00Z', ...extra } }, error: null })

beforeEach(() => { getUserById.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('authIdentityOrThrow', () => {
  it('подтверждённый и неподтверждённый адрес', async () => {
    getUserById.mockResolvedValueOnce(user()).mockResolvedValueOnce(user({ email_confirmed_at: null }))
    expect(await go()).toEqual({ confirmed: true, email: 'a@example.com' })
    expect(await go()).toEqual({ confirmed: false, email: 'a@example.com' })
  })
  it('временный сбой повторяется, дальше обычный ответ', async () => {
    getUserById.mockResolvedValueOnce(fail(500)).mockRejectedValueOnce(new Error('net')).mockResolvedValue(user())
    expect(await go()).toEqual({ confirmed: true, email: 'a@example.com' })
    expect(getUserById).toHaveBeenCalledTimes(3)
  })
  it('сбой все три раза: исключение, а не «адреса нет»', async () => {
    getUserById.mockResolvedValue(fail(429))
    await expect(go()).rejects.toThrow('http 429')
    expect(getUserById).toHaveBeenCalledTimes(3)
  })
  it('404: такого пользователя нет, это не сбой', async () => {
    getUserById.mockResolvedValue(fail(404))
    expect(await go()).toEqual({ confirmed: false, email: null })
    expect(getUserById).toHaveBeenCalledTimes(1)
  })
})
