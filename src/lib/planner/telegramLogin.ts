// Вход в планировщик по Telegram-QR: вопрос владельцу и кнопки «Да, это я» / «Нет» (01.01.2027).
//
// Раньше /start сразу подтверждал вход: посторонний брал код по адресу салона, присылал владельцу ссылку
// на бота, и одно нажатие Start открывало ему планировщик на 24 часа. Теперь /start только спрашивает, а
// подтверждает нажатие кнопки тем же человеком, чей Telegram привязан к владельцу салона.
import crypto from 'crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { describeDevice, type DeviceBrowser } from '@/lib/plannerDevices/device'

// ── Описание экрана внутри кода ─────────────────────────────────────────────
// Отдельной колонки под него нет, поэтому оно едет в самом коде: 32 случайных знака (24 байта), буква
// браузера, буква устройства, город. Подменить описание нельзя: код ищется в базе целиком. В start-параметре
// Telegram разрешает A-Z a-z 0-9 _ - и 64 знака вместе с «planner_», в данных кнопки те же 64 байта.
const RANDOM_LENGTH = 32
const CITY_MAX = 22

const BROWSERS: Record<DeviceBrowser, [letter: string, label: string]> = {
  chrome: ['c', 'Chrome'],
  safari: ['s', 'Safari'],
  edge: ['e', 'Edge'],
  firefox: ['f', 'Firefox'],
  yandex: ['y', 'Яндекс Браузер'],
  samsung: ['m', 'Samsung Internet'],
  other: ['o', 'неизвестный браузер'],
}
const DEVICES: Record<string, string> = { c: 'компьютер', t: 'планшет', p: 'телефон', m: 'Mac или iPad', u: 'устройство' }

// Город ставит Vercel (в браузере его не подделать), имя приходит в URL-кодировке.
function cityPart(raw: string | null): string {
  let city = ''
  try { city = decodeURIComponent(raw ?? '') } catch { /* битая кодировка: без города */ }
  return city.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9-]+/g, '_').replace(/^_+/, '')
    .slice(0, CITY_MAX).replace(/_+$/, '')
}

export function newLoginCode(headers: Headers): string {
  const ua = headers.get('user-agent')
  const { kind, browser } = describeDevice(ua, false)
  // iPad в обычном режиме называет себя Mac, по заголовку их не различить.
  const device = kind === 'computer' && /Macintosh/.test(ua ?? '') ? 'm' : kind[0]
  return crypto.randomBytes(24).toString('base64url') + BROWSERS[browser][0] + device + cityPart(headers.get('x-vercel-ip-city'))
}

/** «Chrome, компьютер, Almaty (город примерный)» или null у кода старого вида (48 шестнадцатеричных знаков). */
export function screenFromCode(code: string): string | null {
  if (/^[0-9a-f]{48}$/.test(code)) return null
  const browser = Object.values(BROWSERS).find(([letter]) => letter === code[RANDOM_LENGTH])
  const device = DEVICES[code[RANDOM_LENGTH + 1]]
  if (!browser || !device) return null
  const city = code.slice(RANDOM_LENGTH + 2).replace(/_/g, ' ')
  const screen = browser[0] === 'o' && device === DEVICES.u ? 'неизвестный браузер и устройство' : `${browser[1]}, ${device}`
  return city ? `${screen}, ${city} (город примерный)` : screen
}

// ── Telegram ────────────────────────────────────────────────────────────────
// Не бросает: сбой ответа человеку не должен отменять уже записанное решение и вызывать повтор обновления.
async function telegram(method: string, body: object): Promise<void> {
  try {
    const res = await fetch(`https://api.telegram.org/bot${process.env.CUSTOMER_TELEGRAM_BOT_TOKEN}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) console.error('planner telegram login:', method, 'rejected, status', res.status)
  } catch {
    console.error('planner telegram login:', method, 'failed')
  }
}

const RETRY = 'Не получилось проверить код. Попробуйте ещё раз.'
const STALE = 'Этот код уже не действует: им воспользовались или истёк срок. Чтобы войти, откройте планировщик и отсканируйте новый QR.'

type Login = { status: string; createdAt: string; live: boolean; slug: string; salonName: string; ownerId: string | null; ownerChat: string | null }

/** Код вместе с салоном и чатом владельца; null, если такого кода нет. Сбой базы бросает. */
async function loadLogin(db: SupabaseClient, code: string): Promise<Login | null> {
  const { data: session, error } = await db.from('planner_sessions')
    .select('site_id, status, created_at, expires_at').eq('code', code).maybeSingle()
  if (error) throw new Error(`session read: ${error.message}`)
  if (!session) return null
  const { data: site, error: siteError } = await db.from('salon_sites')
    .select('slug, salon, owner_profile_id').eq('id', session.site_id).maybeSingle()
  if (siteError) throw new Error(`site read: ${siteError.message}`)
  if (!site) return null
  let ownerChat: string | null = null
  if (site.owner_profile_id) {
    const { data: owner, error: ownerError } = await db.from('profiles')
      .select('telegram_chat_id').eq('id', site.owner_profile_id).maybeSingle()
    if (ownerError) throw new Error(`owner read: ${ownerError.message}`)
    ownerChat = owner?.telegram_chat_id ?? null
  }
  const name = (site.salon as { name?: unknown } | null)?.name
  return {
    status: session.status,
    createdAt: session.created_at,
    live: session.status === 'pending' && Date.parse(session.expires_at) > Date.now(),
    slug: site.slug,
    salonName: (typeof name === 'string' ? name.replace(/\s+/g, ' ').trim().slice(0, 80) : '') || site.slug,
    ownerId: site.owner_profile_id ?? null,
    ownerChat,
  }
}

// Только личный чат (в нём id чата равен id человека) и только чат, привязанный к владельцу.
const isOwner = (login: Login, chatId: number, fromId: unknown) => fromId === chatId && login.ownerChat === String(chatId)

/** Казахстан живёт по UTC+5 без перехода на летнее время. */
function almatyTime(iso: string): string {
  const d = new Date(Date.parse(iso) + 5 * 3600_000).toISOString()
  return `${d.slice(8, 10)}.${d.slice(5, 7)}.${d.slice(0, 4)} в ${d.slice(11, 16)}`
}

/** /start planner_<код>: вход не подтверждает, только спрашивает владельца. Чужой скан код не портит. */
export async function askPlannerLogin(db: SupabaseClient, code: string, chatId: number, fromId: unknown): Promise<void> {
  const say = (text: string, extra: object = {}) => telegram('sendMessage', { chat_id: chatId, text, ...extra })
  let login: Login | null
  try {
    login = await loadLogin(db, code)
  } catch (e) {
    console.error('planner telegram login:', e instanceof Error ? e.message : e)
    return say(RETRY)
  }
  if (!login?.live) return say('Код недействителен или истёк. Обновите QR на экране планировщика.')
  if (!isOwner(login, chatId, fromId)) {
    return say(`Этот QR предназначен для владельца салона. Страница салона: https://${login.slug}.invoices.kz`)
  }

  const screen = screenFromCode(code)
  await say([
    `Вы сейчас входите в планировщик салона «${login.salonName}»?`,
    '',
    ...(screen ? [`Экран: ${screen}`] : []),
    `QR показан: ${almatyTime(login.createdAt)} (время Алматы)`,
    '',
    'Если эту ссылку или QR вам кто-то прислал, нажмите «Нет»: иначе этот человек увидит записи и клиентов салона.',
  ].join('\n'), {
    reply_markup: { inline_keyboard: [[
      { text: 'Да, это я', callback_data: `py:${code}` },
      { text: 'Нет', callback_data: `pn:${code}` },
    ]] },
  })
}

type CallbackQuery = { id?: unknown; data?: unknown; from?: { id?: unknown }; message?: { message_id?: unknown; chat?: { id?: unknown } } }

/** Нажатие кнопки под вопросом. Подлинность запроса (секрет вебхука) уже проверил маршрут. */
export async function answerPlannerLogin(db: SupabaseClient, cb: CallbackQuery): Promise<void> {
  const answer = (text?: string) => telegram('answerCallbackQuery', { callback_query_id: cb.id, ...(text ? { text, show_alert: true } : {}) })
  const m = typeof cb.data === 'string' ? /^p([yn]):([A-Za-z0-9_-]{1,61})$/.exec(cb.data) : null
  const chatId = cb.message?.chat?.id
  if (!m || typeof chatId !== 'number') return answer()
  const [, choice, code] = m
  // Правка сообщения заодно убирает кнопки.
  const finish = async (text: string) => {
    await answer()
    await telegram('editMessageText', { chat_id: chatId, message_id: cb.message?.message_id, text })
  }

  try {
    const login = await loadLogin(db, code)
    if (login ? !isOwner(login, chatId, cb.from?.id) : cb.from?.id !== chatId) return answer('Эта кнопка только для владельца салона.')

    if (choice === 'n') {
      // Строка удаляется в любом статусе: «Нет» сразу после «Да» тоже останавливает вход, пока экран не забрал куку.
      const { data: gone, error } = await db.from('planner_sessions').delete().eq('code', code).select('id').maybeSingle()
      if (error) throw new Error(`reject: ${error.message}`)
      return finish(gone ? 'Вход отклонён, этот код больше не действует. Если ссылку вам прислали, больше её не открывайте.' : STALE)
    }

    if (login?.status === 'confirmed') return answer() // двойное нажатие «Да»
    if (!login) return finish(STALE)
    const { data: claimed, error } = await db.from('planner_sessions')
      .update({ status: 'confirmed', owner_profile_id: login.ownerId })
      .eq('code', code)
      .eq('status', 'pending')
      .gt('expires_at', new Date().toISOString())
      .select('id')
      .maybeSingle()
    if (error) throw new Error(`confirm: ${error.message}`)
    return finish(claimed ? '✅ Вход в планировщик подтверждён. Вернитесь к экрану, он откроется сам.' : STALE)
  } catch (e) {
    console.error('planner telegram login:', e instanceof Error ? e.message : e)
    return answer('Не получилось. Нажмите ещё раз.')
  }
}
