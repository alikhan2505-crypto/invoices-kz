import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Resend } from 'resend'
import { sendPlanExpiryMail } from './email'

const send = vi.fn()
const resend = { emails: { send } } as unknown as Resend
const mail = { to: 'a@example.com', subject: 's', html: '<p>x</p>', idempotencyKey: 'k1' }
const go = () => sendPlanExpiryMail(resend, mail, { sleep: async () => {}, timeoutMs: 20 })
const fail = (statusCode: number | null) => ({ data: null, error: { name: 'x', message: 'x', statusCode } })
const ok = { data: { id: '1' }, error: null }

beforeEach(() => { send.mockReset(); vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('sendPlanExpiryMail', () => {
  it('успех с ключом идемпотентности', async () => {
    send.mockResolvedValue(ok)
    expect(await go()).toBe('sent')
    expect(send.mock.calls[0][1]).toEqual({ idempotencyKey: 'k1' })
  })
  it('понятный отказ: rejected без повторов', async () => {
    send.mockResolvedValue(fail(422))
    expect(await go()).toBe('rejected')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('429 повторяется с тем же ключом', async () => {
    send.mockResolvedValueOnce(fail(429)).mockResolvedValue(ok)
    expect(await go()).toBe('sent')
    expect(send.mock.calls[1]).toEqual(send.mock.calls[0])
  })
  it('429 все три раза: точно не ушло', async () => {
    send.mockResolvedValue(fail(429))
    expect(await go()).toBe('rejected')
    expect(send).toHaveBeenCalledTimes(3)
  })
  it('обрыв сети, исключение и 500: неизвестно, ушло ли', async () => {
    send.mockResolvedValueOnce(fail(null)).mockRejectedValueOnce(new Error('net')).mockResolvedValue(fail(500))
    expect(await go()).toBe('unknown')
  })
  it('после неясной попытки отказ уже не значит «точно не ушло»', async () => {
    send.mockResolvedValueOnce(fail(null)).mockResolvedValue(fail(422))
    expect(await go()).toBe('unknown')
  })
  it('409: письмо с этим ключом уже принято', async () => {
    send.mockResolvedValue(fail(409))
    expect(await go()).toBe('unknown')
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('зависший запрос не держит прогон', async () => {
    send.mockReturnValue(new Promise(() => {}))
    expect(await go()).toBe('unknown')
  })
})
