import { NextRequest, NextResponse } from 'next/server'
import crypto from 'crypto'
import { loadWhatsAppConnection, handleWhatsAppEcho, handleWhatsAppIncoming, handleWhatsAppFlowButtonClick } from '@/lib/aiAgent/whatsappWebhookHandler'
import { downloadWhatsAppMedia, sendWhatsAppMessage } from '@/lib/whatsapp'
import { transcribeAudio } from '@/lib/openaiWhisper'
import { isImageWithinLimits, isAudioWithinLimits, UNSUPPORTED_MEDIA_REPLY_TEXT } from '@/lib/aiAgent/mediaLimits'
import { createReplyStateLoader } from '@/lib/aiAgent/replyStateLoader'
import { lapsedPlaceholder } from '@/lib/aiAgent/lapsedInbound'
import { entryMatchesWabaId } from '@/lib/aiAgent/whatsappWabaMatch'
import { secretEquals } from '@/lib/secretEquals'
import { createClient } from '@supabase/supabase-js'
import { handleLoginMessage } from '@/lib/whatsappLogin/webhook'
import { alertSendFailure } from '@/lib/whatsappLogin/alerts'
import { LINK_REPLY_MARKER, LOGIN_LINK_MARKER } from '@/lib/whatsappLogin/helpers'
import { FOLLOWUP_MARKER } from '@/lib/whatsappLogin/followup'

// Вход через WhatsApp (whatsapp_login.sql): сообщения «Вход <код>» забираются до агента.
const loginDb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)

// Inbound WhatsApp Cloud API webhook for every connected customer number --
// mirrors src/app/api/instagram/webhook/route.ts's exact shape (GET verify
// challenge, POST HMAC-signed delivery), just against WhatsApp's payload
// shape instead of Instagram's.

// Meta's one-time verification handshake when the webhook URL is registered
// in the App dashboard -- echoes hub.challenge back once the verify token
// matches, proving we control this URL. Same handshake as the Instagram
// webhook, different verify-token env var (this callback URL is shared by
// every connected WhatsApp number, not per-tenant).
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get('hub.mode')
  const token = req.nextUrl.searchParams.get('hub.verify_token')
  const challenge = req.nextUrl.searchParams.get('hub.challenge')

  if (mode === 'subscribe' && secretEquals(token, process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN) && challenge) {
    return new NextResponse(challenge, { status: 200 })
  }
  return NextResponse.json({ error: 'Verification failed' }, { status: 403 })
}

// Copied from the Instagram webhook's verifySignature -- same timing-safe
// comparison pattern, just against WHATSAPP_APP_SECRET instead of
// INSTAGRAM_APP_SECRET (both are the same underlying Meta app secret, kept
// as separate env vars per-channel by convention, not a shared fallback).
function verifySignature(rawBody: string, signatureHeader: string | null): boolean {
  const appSecret = process.env.WHATSAPP_APP_SECRET
  if (!appSecret || !signatureHeader) return false
  const expected = 'sha256=' + crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')
  const expectedBuf = Buffer.from(expected)
  const actualBuf = Buffer.from(signatureHeader)
  if (expectedBuf.length !== actualBuf.length) return false
  return crypto.timingSafeEqual(expectedBuf, actualBuf)
}

// Genuine CONTENT message types this pipeline is meant to eventually handle
// or explicitly decline with the polite fallback. Deliberately NOT a true
// else/catch-all: WhatsApp Cloud API delivers several non-content platform
// event kinds inside the same messages[] array with a real `from`/`id`
// (reaction, system, request_welcome, order, button, interactive, its own
// `unsupported` type, etc.) -- most commonly a customer reacting 👍 to the
// bot's own reply. None of those are a message a human is waiting on an
// answer to, so they're silently ignored below rather than answered with
// "can't handle this", matching how Telegram/Instagram already ignore their
// own equivalent non-content event shapes.
const WHATSAPP_CONTENT_TYPES = ['video', 'document', 'sticker', 'location', 'contacts']

interface WhatsAppValue {
  messaging_product?: string
  metadata?: { display_phone_number?: string; phone_number_id?: string }
  // Coexistence only: messages the OWNER sent from their WhatsApp Business
  // app, echoed to us so the thread stays whole. `to` is the customer, since
  // the owner is the sender here.
  message_echoes?: { id?: string; to?: string; timestamp?: string; type?: string; text?: { body?: string } }[]
  contacts?: { profile?: { name?: string }; wa_id?: string }[]
  messages?: {
    from?: string
    id?: string
    timestamp?: string
    type?: string
    text?: { body?: string }
    image?: { id?: string; mime_type?: string; caption?: string }
    audio?: { id?: string; mime_type?: string }
    interactive?: {
      type?: string
      button_reply?: { id?: string; title?: string }
      list_reply?: { id?: string; title?: string }
    }
    // Present only on the first message of a conversation that started
    // from a Click-to-WhatsApp ad -- ctwa_clid is the one field this
    // pipeline actually uses (see docs/superpowers/specs/2026-10-05-ctwa-
    // meta-capi-design.md).
    referral?: { source_id?: string; source_type?: string; source_url?: string; ctwa_clid?: string }
  }[]
  statuses?: unknown[]
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text()
  const signature = req.headers.get('x-hub-signature-256')
  if (!verifySignature(rawBody, signature)) {
    return NextResponse.json({ error: 'Invalid signature' }, { status: 401 })
  }

  let payload: { object?: string; entry?: { id: string; changes?: { field?: string; value?: WhatsAppValue }[] }[] }
  try {
    payload = JSON.parse(rawBody)
  } catch {
    return NextResponse.json({ ok: true })
  }

  // Состояние агента читается до скачивания медиа и до заготовки «не понимаю
  // такой формат» (A1): черновик/выключенный агент молчит совсем, агент с
  // кончившимся Про молчит, но входящее сохраняется (без скачивания и Whisper).
  const replyStateOf = createReplyStateLoader()

  for (const entry of payload.entry || []) {
    for (const change of entry.changes || []) {
      // Coexistence: the owner answered a customer from their own WhatsApp
      // Business app on their phone. Mirrored into the thread so Переписка
      // shows the whole conversation and the agent stops replying over a
      // human who is already handling it.
      if (change.field === 'smb_message_echoes') {
        const value = change.value
        const phoneNumberId = value?.metadata?.phone_number_id
        if (!phoneNumberId) continue
        const conn = await loadWhatsAppConnection(phoneNumberId)
        if (!conn) continue
        if (!entryMatchesWabaId(entry.id, conn.wabaId)) {
          console.error('whatsapp webhook: entry.id does not match stored waba_id for phone_number_id', phoneNumberId)
          continue
        }
        for (const msg of value?.message_echoes || []) {
          const text = msg?.text?.body
          // Text only for now. A photo the owner sent from the phone has no
          // place to live yet, and inventing an empty message for it would
          // make the thread read as if they sent nothing.
          if (!msg?.id || !msg?.to || typeof text !== 'string' || !text) continue
          // Наш автоответ со ссылкой входа: не переписка клиента, диалога и паузы агента из него не делаем.
          if (text.includes(LOGIN_LINK_MARKER) || text.includes(LINK_REPLY_MARKER) || text.includes(FOLLOWUP_MARKER)) continue
          await handleWhatsAppEcho(conn, { externalId: msg.id, to: String(msg.to), text })
        }
        continue
      }
      if (change.field !== 'messages') continue
      const value = change.value
      // No messages array -- a statuses-only delivery (sent/delivered/read
      // receipts) or some other metadata-only change. Silently skip, same
      // defensive-no-op spirit as every other webhook handler here.
      if (!value?.messages?.length) continue
      const phoneNumberId = value.metadata?.phone_number_id
      if (!phoneNumberId) continue

      const conn = await loadWhatsAppConnection(phoneNumberId)
      if (!conn) {
        console.error('whatsapp webhook: no tenant connection found for phone_number_id', phoneNumberId)
        continue // unknown number -- shouldn't happen, defensive skip
      }
      // entry.id -- WABA доставки; не сходится с сохранённым waba_id -- номер
      // не из этого аккаунта, не отвечаем (см. whatsappWabaMatch.ts).
      if (!entryMatchesWabaId(entry.id, conn.wabaId)) {
        console.error('whatsapp webhook: entry.id does not match stored waba_id for phone_number_id', phoneNumberId)
        continue
      }

      for (const msg of value.messages) {
        // Can't reply without knowing who to reply to -- defensive skip,
        // same as before this change.
        if (!msg.from || !msg.id) continue

        // Вход через WhatsApp: «Вход <код>» на номер входа забирает вход, агент его не видит (даже на паузе).
        if (msg.type === 'text' && msg.text?.body) {
          const text = msg.text.body
          const from = msg.from
          const handled = await handleLoginMessage({
            db: loginDb,
            phoneNumberId: conn.phoneNumberId,
            from,
            text,
            send: (reply) => sendWhatsAppMessage(conn.phoneNumberId, from, reply, { accessToken: conn.accessToken }),
            onSendFailure: (info) => alertSendFailure(loginDb, info),
          })
          if (handled) continue
        }

        const contact = value.contacts?.find(c => c.wa_id === msg.from)
        const customerHandle = contact?.profile?.name || msg.from

        const replyState = await replyStateOf(conn.agentId)
        if (replyState === 'paused') continue
        // Агент живой, но отвечать нельзя (Про кончился / профиль не прочитан):
        // обработчик только сохранит входящее. Медиа не скачиваем.
        const silent = replyState !== 'reply'

        try {
          if (msg.type === 'interactive') {
            const clickedPayload = msg.interactive?.button_reply?.id || msg.interactive?.list_reply?.id
            if (clickedPayload) {
              await handleWhatsAppFlowButtonClick(conn, { externalId: msg.id, from: msg.from, clickedPayload })
            }
            continue
          }

          if (msg.type === 'text' && msg.text?.body) {
            await handleWhatsAppIncoming(conn, {
              externalId: msg.id,
              from: msg.from,
              customerHandle,
              incomingText: msg.text.body,
              ctwaClid: msg.referral?.ctwa_clid,
            })
            continue
          }

          // Текст и кнопки идут обычным путём ниже: обработчик сам сохранит
          // их без ответа. Медиа и прочие форматы -- подписью, без скачивания.
          if (silent && msg.type && msg.type !== 'interactive' && msg.type !== 'text') {
            const isContent = msg.type === 'image' || msg.type === 'audio' || WHATSAPP_CONTENT_TYPES.includes(msg.type)
            if (isContent) {
              await handleWhatsAppIncoming(conn, {
                externalId: msg.id,
                from: msg.from,
                customerHandle,
                incomingText: (msg.type === 'image' && msg.image?.caption?.trim()) || lapsedPlaceholder(msg.type),
              })
            }
            continue
          }

          if (msg.type === 'image' && msg.image?.id) {
            const { buffer, mimeType } = await downloadWhatsAppMedia(msg.image.id, conn.accessToken)
            if (!isImageWithinLimits(buffer.byteLength, mimeType)) {
              await sendWhatsAppMessage(conn.phoneNumberId, msg.from, UNSUPPORTED_MEDIA_REPLY_TEXT, { accessToken: conn.accessToken })
              continue
            }
            await handleWhatsAppIncoming(conn, {
              externalId: msg.id,
              from: msg.from,
              customerHandle,
              incomingText: msg.image.caption?.trim() || '[Фото]',
              media: { kind: 'image', base64: buffer.toString('base64'), mediaType: mimeType.split(';')[0].trim().toLowerCase() },
            })
            continue
          }

          if (msg.type === 'audio' && msg.audio?.id) {
            const { buffer, mimeType } = await downloadWhatsAppMedia(msg.audio.id, conn.accessToken)
            if (!isAudioWithinLimits(buffer.byteLength)) {
              await sendWhatsAppMessage(conn.phoneNumberId, msg.from, UNSUPPORTED_MEDIA_REPLY_TEXT, { accessToken: conn.accessToken })
              continue
            }
            const transcribedText = await transcribeAudio(buffer, mimeType)
            await handleWhatsAppIncoming(conn, {
              externalId: msg.id,
              from: msg.from,
              customerHandle,
              incomingText: transcribedText,
              voice: true,
            })
            continue
          }

          // A genuine content type this pipeline doesn't handle yet (video,
          // document, sticker, location, contacts) -- reply with the polite
          // fallback. Anything else (reaction, system, order, button,
          // interactive, unsupported, a text/image/audio message missing
          // the field it needs, or any other event WhatsApp adds later) is
          // either a non-content platform event or too malformed to safely
          // classify -- silently ignored, see WHATSAPP_CONTENT_TYPES above.
          if (msg.type && WHATSAPP_CONTENT_TYPES.includes(msg.type)) {
            await sendWhatsAppMessage(conn.phoneNumberId, msg.from, UNSUPPORTED_MEDIA_REPLY_TEXT, { accessToken: conn.accessToken })
          }
        } catch (err: any) {
          // A thrown error anywhere above (download, transcription, AI
          // reply, send) must not abort the rest of this webhook delivery's
          // batch (other messages in the same payload) -- log it and try to
          // leave the customer with the same polite fallback rather than
          // silence. The fallback send itself is best-effort: if it also
          // fails (e.g. a dead token), swallow it rather than throw.
          console.error('whatsapp webhook: processing failed for', msg.id, ':', err.message)
          if (silent) continue
          await sendWhatsAppMessage(conn.phoneNumberId, msg.from, UNSUPPORTED_MEDIA_REPLY_TEXT, { accessToken: conn.accessToken }).catch(() => {})
        }
      }
    }
  }

  return NextResponse.json({ ok: true })
}
