import { describe, it, expect, vi, beforeEach } from 'vitest'

// Вход в планировщик по Telegram-QR (01.01.2027): /start только задаёт вопрос, вход
// подтверждает кнопка «Да, это я» от привязанного владельца.
type Row = Record<string, unknown>
type Button = { text: string; callback_data: string }
type Sent = { chat_id: number; message_id?: number; text: string; reply_markup?: { inline_keyboard: Button[][] } }
const h = vi.hoisted(() => ({
  tables: {} as Record<string, Array<Record<string, unknown>>>,
  fail: null as null | { table: string; op: string },
  calls: [] as Array<{ method: string; body: Sent }>,
}))

function builder(table: string) {
  const filters: Array<(r: Row) => boolean> = []
  let op = 'select'
  let patch: Row = {}
  const run = async () => {
    if (h.fail && h.fail.table === table && h.fail.op === op) return { data: null, error: { message: 'boom' } }
    const all = (h.tables[table] ??= [])
    const hit = all.filter((r) => filters.every((f) => f(r)))
    if (op === 'update') hit.forEach((r) => Object.assign(r, patch))
    if (op === 'delete') h.tables[table] = all.filter((r) => !hit.includes(r))
    return { data: hit.map((r) => ({ ...r })), error: null }
  }
  const api = {
    select() { return api },
    update(p: Row) { op = 'update'; patch = p; return api },
    delete() { op = 'delete'; return api },
    eq(c: string, v: unknown) { filters.push((r) => r[c] === v); return api },
    gt(c: string, v: unknown) { filters.push((r) => String(r[c]) > String(v)); return api },
    async maybeSingle() { const r = await run(); return { data: r.data?.[0] ?? null, error: r.error } },
    then(ok: (v: unknown) => unknown, bad: (e: unknown) => unknown) { return run().then(ok, bad) },
  }
  return api
}

vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ from: (t: string) => builder(t) }) }))

import { POST } from './route'
import { newLoginCode } from '@/lib/planner/telegramLogin'

const OWNER = 1001
const STRANGER = 2002
const SECRET = 'test-secret'
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'

const post = (update: unknown, secret = SECRET) =>
  POST(new Request('https://invoices.kz/api/telegram-notify-webhook', {
    method: 'POST', body: JSON.stringify(update), headers: { 'x-telegram-bot-api-secret-token': secret },
  }) as never)
const start = (code: string, from = OWNER, chat = from) => post({ message: { text: `/start planner_${code}`, chat: { id: chat }, from: { id: from } } })
const press = (data: string, from = OWNER, chat = from) => post({ callback_query: { id: 'cb1', from: { id: from }, data, message: { message_id: 7, chat: { id: chat } } } })

const sent = (method: string) => h.calls.filter((c) => c.method === method).map((c) => c.body)
const session = () => h.tables.planner_sessions[0]
/** Данные кнопок вопроса: [«Да, это я», «Нет»]. */
const buttons = (): Button[] => sent('sendMessage').at(-1)!.reply_markup!.inline_keyboard.flat()

let code = ''
beforeEach(() => {
  process.env.TELEGRAM_NOTIFY_WEBHOOK_SECRET = SECRET
  process.env.CUSTOMER_TELEGRAM_BOT_TOKEN = 'tok'
  code = newLoginCode(new Headers({ 'user-agent': CHROME, 'x-vercel-ip-city': 'Almaty' }))
  h.fail = null
  h.calls = []
  h.tables = {
    planner_sessions: [{
      id: 's1', code, site_id: 'site1', status: 'pending', owner_profile_id: null,
      created_at: '2027-01-01T09:32:10+00:00', expires_at: new Date(Date.now() + 60_000).toISOString(),
    }],
    salon_sites: [{ id: 'site1', slug: 'aida', owner_profile_id: 'p1', salon: { name: 'Салон Аида' } }],
    profiles: [{ id: 'p1', telegram_chat_id: String(OWNER) }],
  }
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: { body: string }) => {
    h.calls.push({ method: url.split('/').pop()!, body: JSON.parse(init.body) })
    return new Response('{"ok":true}')
  }))
})

describe('/start planner_<код>', () => {
  it('владелец получает вопрос, а вход ещё не подтверждён', async () => {
    await start(code)
    expect(session()).toMatchObject({ status: 'pending', owner_profile_id: null })
    const { text, chat_id } = sent('sendMessage')[0]
    expect(chat_id).toBe(OWNER)
    expect(text).toContain('Вы сейчас входите в планировщик салона «Салон Аида»?')
    expect(text).toContain('Chrome, компьютер, Almaty')
    expect(text).toContain('01.01.2027 в 14:32')
    expect(text).toContain('прислал')
    expect(buttons().map((b) => b.text)).toEqual(['Да, это я', 'Нет'])
    for (const b of buttons()) expect(Buffer.byteLength(b.callback_data)).toBeLessThanOrEqual(64)
  })

  it('старый код без описания экрана: вопрос без строки об экране', async () => {
    const old = 'ab'.repeat(24)
    session().code = old
    await start(old)
    expect(sent('sendMessage')[0].text).not.toContain('Экран:')
    await press(buttons()[0].callback_data)
    expect(session().status).toBe('confirmed')
  })

  it('чужой аккаунт и группа с владельцем кнопок не получают, код не портится', async () => {
    await start(code, STRANGER)
    h.tables.profiles[0].telegram_chat_id = '-500'
    await start(code, OWNER, -500)
    expect(sent('sendMessage')).toHaveLength(2)
    for (const m of sent('sendMessage')) expect(m.reply_markup).toBeUndefined()
    expect(session().status).toBe('pending')
  })

  it('истёкший и неизвестный код: вопроса нет', async () => {
    session().expires_at = new Date(Date.now() - 1000).toISOString()
    await start(code)
    await start('nope')
    for (const m of sent('sendMessage')) {
      expect(m.reply_markup).toBeUndefined()
      expect(m.text).toContain('недействителен')
    }
  })

  it('сбой базы не выдаётся за плохой код', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    h.fail = { table: 'planner_sessions', op: 'select' }
    expect((await start(code)).status).toBe(200)
    expect(sent('sendMessage')[0].text).toContain('ещё раз')
    spy.mockRestore()
  })
})

describe('кнопки вопроса', () => {
  it('«Да» от владельца подтверждает вход один раз, кнопки убираются', async () => {
    await start(code)
    const yes = buttons()[0].callback_data
    await press(yes)
    expect(session()).toMatchObject({ status: 'confirmed', owner_profile_id: 'p1' })
    expect(sent('editMessageText')[0]).toMatchObject({ chat_id: OWNER, message_id: 7 })
    expect(sent('editMessageText')[0].text).toContain('подтверждён')
    expect(sent('editMessageText')[0].reply_markup).toBeUndefined()
    await press(yes) // двойное нажатие не затирает «подтверждён»
    expect(sent('editMessageText')).toHaveLength(1)
    h.tables.planner_sessions = [] // экран забрал куку
    await press(yes)
    expect(sent('editMessageText')[1].text).toContain('уже не действует')
    expect(sent('answerCallbackQuery')).toHaveLength(3)
  })

  it('«Нет» сразу после «Да» останавливает вход, пока экран не забрал куку', async () => {
    await start(code)
    const [yes, no] = buttons().map((b) => b.callback_data)
    await press(yes)
    await press(no)
    expect(h.tables.planner_sessions).toHaveLength(0)
  })

  it('«Нет» гасит код, после этого «Да» уже не впускает', async () => {
    await start(code)
    const [yes, no] = buttons().map((b) => b.callback_data)
    await press(no)
    expect(h.tables.planner_sessions).toHaveLength(0)
    expect(sent('editMessageText')[0].text).toContain('отклонён')
    await press(yes)
    expect(h.tables.planner_sessions).toHaveLength(0)
    expect(sent('editMessageText')[1].text).toContain('уже не действует')
  })

  it('чужой человек и нажатие в группе ничего не меняют', async () => {
    await start(code)
    for (const { callback_data } of buttons()) {
      await press(callback_data, STRANGER)
      await press(callback_data, STRANGER, OWNER)
      await press(callback_data, OWNER, -500)
    }
    expect(session()).toMatchObject({ status: 'pending', owner_profile_id: null })
    expect(sent('editMessageText')).toHaveLength(0)
    expect(sent('answerCallbackQuery')).toHaveLength(6)
  })

  it('«Да» после срока не подтверждает', async () => {
    await start(code)
    session().expires_at = new Date(Date.now() - 1000).toISOString()
    await press(buttons()[0].callback_data)
    expect(session().status).toBe('pending')
    expect(sent('editMessageText')[0].text).toContain('уже не действует')
  })

  it('сбой записи: кнопки остаются, человека просят нажать ещё раз', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await start(code)
    for (const [i, op] of ['update', 'delete'].entries()) {
      h.fail = { table: 'planner_sessions', op }
      await press(buttons()[i].callback_data)
    }
    expect(session().status).toBe('pending')
    expect(sent('editMessageText')).toHaveLength(0)
    for (const a of sent('answerCallbackQuery')) expect(a.text).toContain('ещё раз')
    spy.mockRestore()
  })

  it('без секрета вебхука нажатие не принимается; Telegram недоступен: вход всё равно записан, ответ 200', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await start(code)
    const yes = buttons()[0].callback_data
    expect((await post({ callback_query: { id: 'x', from: { id: OWNER }, data: yes, message: { message_id: 7, chat: { id: OWNER } } } }, 'wrong')).status).toBe(401)
    expect(session().status).toBe('pending')
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('fetch failed') }))
    expect((await press(yes)).status).toBe(200)
    expect(session().status).toBe('confirmed')
    spy.mockRestore()
  })

  it('незнакомые данные кнопки: 200 без записи', async () => {
    for (const d of ['', 'x', 'py:', 'pq:abc', undefined]) expect((await press(d as string)).status).toBe(200)
    expect(session().status).toBe('pending')
  })
})
