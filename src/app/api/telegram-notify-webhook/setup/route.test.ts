import { it, expect, vi } from 'vitest'
import { POST } from './route'

it('вебхук заявляет сообщения и нажатия кнопок: без callback_query вход в планировщик не подтвердить', async () => {
  process.env.TELEGRAM_NOTIFY_WEBHOOK_SECRET = 's'
  process.env.CUSTOMER_TELEGRAM_BOT_TOKEN = 'tok'
  const bodies: string[] = []
  vi.stubGlobal('fetch', async (_: string, init: { body: string }) => {
    bodies.push(init.body)
    return new Response('{"ok":true}')
  })
  const res = await POST(new Request('https://invoices.kz/x', { method: 'POST', headers: { 'x-internal-secret': 's' } }) as never)
  expect(res.status).toBe(200)
  expect(JSON.parse(bodies[0]).allowed_updates).toEqual(['message', 'callback_query'])
})
