// Telegram Bot API helpers for the multi-tenant AI-агент channel --
// fills the same role src/lib/instagram.ts fills for the Instagram channel.
// Pure logic (update parsing, dedup key, history pairing) lives here with
// colocated tests (telegram.test.ts); the fetch wrappers are live network
// calls and stay untested per codebase convention (see the note atop
// instagramAiReply.ts).

import type { FlowStep } from './flow'

// Mirrors InstagramApiError in src/lib/instagram.ts -- a 401 on a send
// means the bot token is dead (revoked via BotFather), which the callers
// translate into the connection's token_expired status.
export class TelegramApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = 'TelegramApiError'
    this.status = status
  }
}

// Telegram guarantees update_id is unique PER BOT, not globally -- two
// different customers' bots can each see update_id 100000001, so the dedup
// key stored in ai_agent_messages.external_id (globally unique index) is
// scoped by the bot id.
export function telegramDedupKey(botId: string, updateId: number): string {
  return `tg:${botId}:${updateId}`
}

export type ParsedTelegramUpdate =
  | { kind: 'ignore' }
  | { kind: 'start'; chatId: string; fromHandle: string }
  | { kind: 'text'; chatId: string; text: string; fromHandle: string; updateId: number }
  | { kind: 'photo'; chatId: string; fromHandle: string; updateId: number; fileId: string; caption: string }
  | { kind: 'voice'; chatId: string; fromHandle: string; updateId: number; fileId: string }
  // A real message (has chat + non-bot from) that isn't text/photo/voice/
  // start -- video, document, sticker, location, contact, poll, or a
  // malformed photo/voice missing a usable file_id/update_id.
  | { kind: 'unsupported'; chatId: string }
  | { kind: 'callback_query'; chatId: string; fromHandle: string; data: string; callbackQueryId: string }

// Classifies a raw Telegram Update. callback_query (flow-builder button
// taps) is checked first and, when present, takes priority over any
// message field on the same update. Otherwise only fresh `message` updates
// count -- edited_message, channel_post etc. arrive under different keys
// and fall through to 'ignore', as do messages from other bots and
// slash-commands other than /start. Text, photo, and voice messages get
// their own kind; anything else with a real chat gets 'unsupported' (the
// webhook route replies with a polite static message instead of silence).
export function parseTelegramUpdate(update: unknown): ParsedTelegramUpdate {
  const u = update as {
    update_id?: unknown
    message?: {
      text?: unknown
      caption?: unknown
      from?: { is_bot?: boolean; username?: string; first_name?: string }
      chat?: { id?: unknown }
      photo?: { file_id?: unknown }[]
      voice?: { file_id?: unknown }
    } | null
    callback_query?: {
      id?: unknown
      data?: unknown
      from?: { id?: unknown; username?: string; first_name?: string }
      message?: { chat?: { id?: unknown } }
    } | null
  } | null

  const cq = u?.callback_query
  if (cq) {
    const callbackQueryId = typeof cq.id === 'string' ? cq.id : undefined
    const data = typeof cq.data === 'string' ? cq.data : undefined
    // Prefer the chat the button's own message lives in -- correct even in
    // a (currently unsupported, but not filtered-out) group chat, where
    // from.id is the tapping user, not the chat. Telegram omits `message`
    // for very old messages, so fall back to from.id (which IS correct for
    // this product's private-chat-only use case) when it's missing.
    const chatIdRaw = cq.message?.chat?.id ?? cq.from?.id
    if (!callbackQueryId || !data || (typeof chatIdRaw !== 'number' && typeof chatIdRaw !== 'string')) return { kind: 'ignore' }
    const fromHandle = cq.from?.username || cq.from?.first_name || 'unknown'
    return { kind: 'callback_query', chatId: String(chatIdRaw), fromHandle, data, callbackQueryId }
  }

  const msg = u?.message
  if (!msg) return { kind: 'ignore' }
  if (msg.from?.is_bot) return { kind: 'ignore' }
  const chatIdRaw = msg.chat?.id
  if (typeof chatIdRaw !== 'number' && typeof chatIdRaw !== 'string') return { kind: 'ignore' }
  const chatId = String(chatIdRaw)
  const fromHandle = msg.from?.username || msg.from?.first_name || 'unknown'
  const updateId = typeof u?.update_id === 'number' ? u.update_id : undefined

  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    // Telegram sends multiple resolutions of the same photo -- the last
    // entry is the largest.
    const largest = msg.photo[msg.photo.length - 1]
    const fileId = typeof largest?.file_id === 'string' ? largest.file_id : undefined
    if (!fileId || updateId === undefined) return { kind: 'unsupported', chatId }
    const caption = typeof msg.caption === 'string' ? msg.caption.trim() : ''
    return { kind: 'photo', chatId, fromHandle, updateId, fileId, caption }
  }
  if (msg.voice && typeof msg.voice.file_id === 'string') {
    if (updateId === undefined) return { kind: 'unsupported', chatId }
    return { kind: 'voice', chatId, fromHandle, updateId, fileId: msg.voice.file_id }
  }

  if (typeof msg.text !== 'string' || !msg.text.trim()) {
    // No text, no photo, no voice -- video/document/sticker/location/etc.
    return { kind: 'unsupported', chatId }
  }
  const text = msg.text.trim()
  // "/start", "/start ref123" (deep-link payload), "/start@MyBot" all greet.
  if (text === '/start' || text.startsWith('/start ') || text.startsWith('/start@')) {
    return { kind: 'start', chatId, fromHandle }
  }
  if (text.startsWith('/')) return { kind: 'ignore' }
  if (updateId === undefined) return { kind: 'ignore' }
  return { kind: 'text', chatId, text, fromHandle, updateId }
}

// Pairs raw ai_agent_messages rows (ascending by created_at) into
// incoming/reply exchanges for generateAiReply's conversationHistory --
// the exact pairing rule the Instagram tenant path applies inline in
// webhookHandler.ts: an inbound row pairs with the next *sent* outbound
// row; a still-pending or skipped draft was never seen by the customer,
// so it doesn't count as "already said".
//
// is_ai_generated additionally gates which *sent* outbound row counts as a
// reply worth pairing (code audit finding, 2026-09-01, fixed 2026-09-17): an
// invoice-link message, a payment confirmation, a template/flow-engine send,
// or the canned budget-depleted text are all real, delivered text (status
// 'sent'), but none of them are something the MODEL composed -- they're
// templated or come from a different code path entirely. Pairing them in
// anyway told the model it had said that exact rigid text, which it never
// did. A manual founder reply through the same shared send path also has
// is_ai_generated: false, but that's not a loss here: sending one flips
// paused_for_human, so the AI pipeline stops running for that conversation
// until released -- there is no future call that would have needed to see
// it. Falsy/undefined treated as false, not true, so a caller that forgets
// to select the column degrades to "pair nothing" rather than silently
// reintroducing this bug.
//
// С 29.12.2026 историю собирает dialogHistory.ts (то же правило is_ai_generated плюс сообщения без
// ответа модели). Эта функция в работе не вызывается: осталась эталоном в тестах, что обычный диалог
// «вопрос, ответ» собирается ровно как раньше.
export function pairConversationHistory(
  rows: { direction: string; text: string; status: string; is_ai_generated?: boolean | null }[],
  maxPairs: number
): { incoming: string; reply: string }[] {
  const pairs: { incoming: string; reply: string }[] = []
  let pendingIncoming: string | null = null
  for (const row of rows) {
    if (row.direction === 'inbound') {
      pendingIncoming = row.text
    } else if (row.direction === 'outbound' && row.status === 'sent' && row.is_ai_generated && pendingIncoming) {
      pairs.push({ incoming: pendingIncoming, reply: row.text })
      pendingIncoming = null
    }
  }
  return pairs.slice(-maxPairs)
}

// The token only ever appears inside the request URL -- error messages
// carry Telegram's `description` field and the method name, never the URL,
// so a thrown TelegramApiError is safe to console.error.
async function callTelegram(botToken: string, method: string, payload: Record<string, unknown>): Promise<unknown> {
  const res = await fetch(`https://api.telegram.org/bot${botToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  const data: { ok?: boolean; result?: unknown; description?: string } | null = await res.json().catch(() => null)
  if (!res.ok || !data?.ok) {
    throw new TelegramApiError(res.status, data?.description || `Telegram ${method} failed (HTTP ${res.status})`)
  }
  return data.result
}

// Validates a pasted BotFather token and identifies the bot behind it.
export async function getTelegramMe(botToken: string): Promise<{ id: string; username: string }> {
  const me = await callTelegram(botToken, 'getMe', {}) as { id: number; username?: string }
  return { id: String(me.id), username: me.username || String(me.id) }
}

// База адреса вебхука: всегда apex. www.invoices.kz отвечает 308, а Telegram
// редирект не проходит и молча теряет обновления -- поэтому и пустой env
// (запасной адрес), и env, выставленный на www, дают https://invoices.kz.
// Любой другой хост (локальный туннель, превью) остаётся как есть.
export function telegramWebhookBase(appUrl: string | undefined): string {
  // Trim BEFORE the fallback: a blank env value (' ') must fall back to the
  // apex too, not produce an empty base and a relative webhook URL.
  const base = (appUrl?.trim() || 'https://invoices.kz').replace(/\/+$/, '')
  return base.replace(/^https?:\/\/www\.invoices\.kz$/i, 'https://invoices.kz')
}

// secret_token comes back on every delivery as the
// X-Telegram-Bot-Api-Secret-Token header; the same value also rides in the
// URL's ?secret= for the connection lookup. allowed_updates keeps Telegram
// from delivering update types the webhook ignores anyway.
export async function setTelegramWebhook(botToken: string, url: string, secret: string): Promise<void> {
  await callTelegram(botToken, 'setWebhook', {
    url,
    secret_token: secret,
    allowed_updates: ['message', 'callback_query'],
    drop_pending_updates: true,
  })
}

export async function deleteTelegramWebhook(botToken: string): Promise<void> {
  await callTelegram(botToken, 'deleteWebhook', { drop_pending_updates: true })
}

// Plain text, no parse_mode -- AI-generated replies routinely contain
// characters ('_', '*', '<') that would break Markdown/HTML entity parsing
// and get the whole sendMessage rejected.
export async function sendTelegramBotMessage(botToken: string, chatId: string, text: string): Promise<void> {
  await callTelegram(botToken, 'sendMessage', { chat_id: chatId, text })
}

// Telegram carries the text as the photo's caption, so one message does both.
// Its caption limit is 1024 characters against 4096 for a plain message; a
// longer reply would be rejected outright, so it falls back to text-only
// rather than losing the answer for the sake of a picture.
export const TELEGRAM_CAPTION_MAX = 1024

export async function sendTelegramBotPhoto(botToken: string, chatId: string, imageUrl: string, caption: string): Promise<void> {
  await callTelegram(botToken, 'sendPhoto', { chat_id: chatId, photo: imageUrl, caption })
}

// Downloads a Telegram file (photo or voice note) for the AI-агент
// photo/voice pipeline. Telegram's getFile doesn't return a mime type --
// callers already know it from which ParsedTelegramUpdate kind they're
// handling (photo is always re-encoded JPEG by Telegram; voice is always
// ogg/opus), so this returns bytes only.
export async function downloadTelegramMedia(fileId: string, botToken: string): Promise<Buffer> {
  const file = await callTelegram(botToken, 'getFile', { file_id: fileId }) as { file_path?: string }
  if (!file?.file_path) {
    throw new TelegramApiError(502, 'getFile returned no file_path')
  }
  const res = await fetch(`https://api.telegram.org/file/bot${botToken}/${file.file_path}`)
  if (!res.ok) {
    throw new TelegramApiError(res.status, 'file download failed')
  }
  const arrayBuffer = await res.arrayBuffer()
  return Buffer.from(arrayBuffer)
}

// Sends a flow step's message with its buttons as a Telegram inline
// keyboard -- one row per button (simplest layout for v1). callback_data
// encodes the step id too, not just the button index -- Telegram never
// removes old inline keyboards from chat history, so a customer scrolling
// up and tapping a PREVIOUS step's button must be detectable as stale
// rather than silently resolved against whatever button currently sits at
// that array index on the CURRENT step. A UUID step id (36 chars) plus this
// prefix/suffix stays well under Telegram's 64-byte callback_data limit.
export async function sendTelegramFlowStep(botToken: string, chatId: string, step: FlowStep): Promise<void> {
  const inline_keyboard = step.buttons.map((b, i) => [{ text: b.label, callback_data: `btn:${step.id}:${i}` }])
  await callTelegram(botToken, 'sendMessage', {
    chat_id: chatId,
    text: step.text,
    ...(inline_keyboard.length > 0 ? { reply_markup: { inline_keyboard } } : {}),
  })
}

// Must be called for every callback_query update, even a stale/invalid one
// -- otherwise the customer's tapped button shows a loading spinner until
// Telegram's own client-side timeout. `text`, if given, shows as a small
// toast over the chat (not a new message) -- used for "this scenario is no
// longer active" on a stale click.
export async function answerTelegramCallbackQuery(botToken: string, callbackQueryId: string, text?: string): Promise<void> {
  await callTelegram(botToken, 'answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    ...(text ? { text } : {}),
  })
}
