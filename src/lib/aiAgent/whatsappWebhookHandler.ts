import { createClient } from '@supabase/supabase-js'
import { decryptAtRest } from '@/lib/kaspiPay/crypto'
import { getKey, getMetaCapiKey } from './connection'
import { sendLeadEvent } from './metaCapi'
import { generateAiReply } from '@/lib/instagramAiReply'
import { buildCollectFieldsToExtract } from './promptContext'
import { buildAgentReplyContext } from './replyContext'
import { loadAgentCatalog } from './catalogContext'
import { pickProductPhoto } from './productPhoto'
import { buildInvoiceToolExecutor } from './invoiceSend'
import { buildBookingToolExecutor, loadBookingFacts } from './bookingSend'
import { modelDownReply } from './bookingReply'
import { sendIntoConversation } from './channelSend'
import { debitAiAgentWallet, AI_AGENT_CREDITS_PER_AI_REPLY, hasAiAgentBudget, AI_AGENT_BUDGET_DEPLETED_REPLY } from './wallet'
import { isConversationRateLimited } from './rateLimit'
import { notifyOwnerTelegram } from '@/lib/notificationPrefsServer'
import { escapeHtml } from '@/lib/htmlEscape'
import { createNotification } from '@/lib/notifications'
import { AI_AGENT_DIALOGS_URL, AI_AGENT_REVIEW_URL } from './links'
import { exitTrainingIfDue } from './trainingExit'
import { scheduleBudgetDepletedAlert } from './budgetAlert'
import { findTemplateMatch, mergeCollectedData, findStopPhraseMatch, STOP_PHRASE_ACK_TEXT } from './webhookHandler'
import { DIALOG_HISTORY_COLUMNS, resolveDialogHistory, type DialogHistory } from './dialogHistory'
import { isGreetingOnly } from './greeting'
import { sendWhatsAppImage, sendWhatsAppMessage, sendWhatsAppFlowStep, WhatsAppApiError } from '@/lib/whatsapp'
import { PHOTO_PLACEHOLDER, UNSUPPORTED_MEDIA_REPLY_TEXT } from '@/lib/aiAgent/mediaLimits'
import { findFlowTriggerMatch, type FlowStep } from './flow'
import { startFlow, handleFlowButtonClick, insertFlowStepRow, FLOW_STALE_TEXT, type FlowStepSender } from './flowEngine'
import { agentCanReply, agentReplyState, storesInboundOnly } from './planGate'
import { handleInboundWithoutReply } from './lapsedInbound'

// The WhatsApp twin of telegramWebhookHandler.ts's Telegram tenant pipeline
// (itself the twin of webhookHandler.ts's Instagram pipeline) -- same
// deliberate PARALLEL-handler choice: WhatsApp is DM-only (no comment
// concept), so the pipeline here mirrors the Telegram one almost exactly
// (private-chat shape, source: 'dm', pairConversationHistory for history).
// If the Telegram pipeline's flow changes, mirror the change here too.

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export interface WhatsAppTenantConnection {
  connectionId: string
  agentId: string
  // The Cloud API phone_number_id (external_account_id on the connection
  // row) -- NOT the human-readable phone number itself.
  phoneNumberId: string
  wabaId: string
  accessToken: string
}

// Same 401 -> token_expired convention as the Instagram/Telegram tenant
// paths: a dead token surfaces as a reconnect banner on the settings page
// instead of retrying a send that will never succeed.
async function markWhatsAppTokenExpiredIfUnauthorized(connectionId: string, err: unknown): Promise<void> {
  if (err instanceof WhatsAppApiError && err.status === 401) {
    await supabase.from('ai_agent_channel_connections').update({ status: 'token_expired' }).eq('id', connectionId)
  }
}

// Shared by every flow entry point below (start / trigger-match / button
// click) -- wraps this connection's own sendWhatsAppFlowStep with the same
// error-handling shape handleWhatsAppIncoming's other send call sites use.
function makeWhatsAppFlowSender(conn: WhatsAppTenantConnection, to: string, conversationId: string): FlowStepSender {
  return async (step: FlowStep) => {
    try {
      await sendWhatsAppFlowStep(conn.phoneNumberId, to, step, conn.accessToken)
    } catch (err: any) {
      console.error('ai-agent whatsapp webhook: flow step send failed:', err.message)
      await markWhatsAppTokenExpiredIfUnauthorized(conn.connectionId, err)
      return false
    }
    // Шаг уже у клиента: сбой записи доставку не отменяет.
    await insertFlowStepRow(supabase, conversationId, step, [])
    return true
  }
}

// Looked up once per webhook delivery by the Cloud API phone_number_id
// carried in value.metadata.phone_number_id -- every connected customer's
// WhatsApp number shares the same app-level webhook callback URL, so this
// is how an inbound message is routed to the right tenant.
export async function loadWhatsAppConnection(phoneNumberId: string): Promise<WhatsAppTenantConnection | null> {
  const { data } = await supabase
    .from('ai_agent_channel_connections')
    .select('id, agent_id, external_account_id, waba_id, access_token_enc')
    .eq('channel', 'whatsapp')
    .eq('external_account_id', phoneNumberId)
    .eq('status', 'active')
    .maybeSingle()
  if (!data) return null
  return {
    connectionId: data.id,
    agentId: data.agent_id,
    phoneNumberId: data.external_account_id,
    wabaId: data.waba_id || '',
    accessToken: decryptAtRest(data.access_token_enc, getKey()).toString('utf8'),
  }
}

// A message the OWNER sent from their own WhatsApp Business app on their
// phone, mirrored into the conversation so Переписка shows the whole thread
// rather than half of it.
//
// This is what Coexistence buys and what makes it safe: the number keeps
// working on the phone, and anything typed there still lands here. Without
// mirroring, an owner who answered a customer by hand would look — to us and
// to the agent's own conversation history — like someone who never replied,
// and the agent could answer the same question again minutes later.
export interface WhatsAppEchoParams {
  externalId: string
  // The CUSTOMER's number, which is the thread this belongs to — the owner is
  // the sender here, not the recipient of interest.
  to: string
  text: string
}

export async function handleWhatsAppEcho(conn: WhatsAppTenantConnection, params: WhatsAppEchoParams): Promise<void> {
  // Same dedup as an inbound message: Meta can redeliver an echo.
  const { data: existing } = await supabase
    .from('ai_agent_messages')
    .select('id')
    .eq('external_id', params.externalId)
    .maybeSingle()
  if (existing) return

  // Only into a thread that already exists. An echo is the owner replying,
  // and a reply implies a conversation; creating one from an echo alone would
  // invent a customer we have never heard from.
  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .select('id')
    .eq('agent_id', conn.agentId)
    .eq('channel', 'whatsapp')
    .eq('external_thread_id', params.to)
    .maybeSingle()
  if (!conversation) return

  const { error } = await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'outbound',
    text: params.text,
    // Not the agent's words and never billed: a human typed this on a phone.
    is_ai_generated: false,
    status: 'sent',
    external_id: params.externalId,
  })
  // 23505 means a concurrent delivery of the same echo won the race, which is
  // the dedup working rather than a failure.
  if (error && error.code !== '23505') {
    console.error('ai-agent whatsapp echo: insert failed:', error.message)
    return
  }

  // The owner answered by hand, so the agent must stop answering in this
  // thread — exactly the rule the stop-phrase path already applies. Otherwise
  // the customer gets a human reply and a bot reply to the same question.
  await supabase.from('ai_agent_conversations')
    .update({ paused_for_human: true })
    .eq('id', conversation.id)
    .eq('paused_for_human', false)
}

interface WhatsAppIncomingParams {
  // The WhatsApp message's own `id` (e.g. "wamid.XXXX") -- globally unique
  // across all WhatsApp numbers (unlike Telegram's per-bot update_id), so
  // it's used directly as ai_agent_messages.external_id with no extra
  // scoping prefix.
  externalId: string
  // Sender's WhatsApp phone number, e.g. "77771234567" -- doubles as the
  // conversation's external_thread_id and the send target.
  from: string
  customerHandle: string
  incomingText: string
  // Present only for an image message -- template matching is skipped and
  // this goes straight to generateAiReply's `image` param instead. Never
  // set for a transcribed voice message (that flows as plain incomingText).
  media?: { kind: 'image'; base64: string; mediaType: string }
  // Meta's Click-to-WhatsApp click id, present only on a conversation's
  // genuinely first message. Persisted on the conversation (below), never
  // re-derived from a later message.
  ctwaClid?: string
}

export async function handleWhatsAppIncoming(conn: WhatsAppTenantConnection, params: WhatsAppIncomingParams): Promise<void> {
  // Dedup first -- Meta can redeliver the same webhook event.
  const { data: existingMsg } = await supabase
    .from('ai_agent_messages')
    .select('id')
    .eq('external_id', params.externalId)
    .maybeSingle()
  if (existingMsg) return

  const { data: agent } = await supabase.from('ai_agents').select('*').eq('id', conn.agentId).single()
  if (!agent) return

  // Owner paused this agent (is_enabled toggle) -- drop the message
  // entirely: no conversation row, no logged message, no reply, no debit.
  // Решение 3 (16.10.2026): и тариф владельца -- кончился Про, бот молчит и
  // не списывает, ничего не меняя в базе (см. planGate.ts). Но входящее
  // сохраняется, чтобы после продления владелец увидел этих клиентов (A2):
  // без ответа, сценариев, CAPI и списаний (lapsedInbound.ts).
  const replyState = await agentReplyState(supabase, agent)
  if (replyState === 'paused') return
  if (storesInboundOnly(replyState)) {
    await handleInboundWithoutReply(supabase, replyState, agent, {
      agentId: conn.agentId, channel: 'whatsapp', externalThreadId: params.from,
      customerHandle: params.customerHandle, text: params.incomingText, externalId: params.externalId,
    })
    return
  }

  // Срок обучения проверяется здесь, на входящем сообщении (см. trainingExit.ts):
  // вышедший по сроку агент отвечает клиенту сам уже на этом сообщении.
  if (await exitTrainingIfDue(supabase, agent)) agent.status = 'active'

  // Find or create the conversation thread for this sender. One WhatsApp
  // phone number == one thread, keyed by the sender's wa_id.
  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .upsert({
      agent_id: conn.agentId,
      channel: 'whatsapp',
      external_thread_id: params.from,
      customer_handle: params.customerHandle,
    }, { onConflict: 'agent_id,channel,external_thread_id', ignoreDuplicates: false })
    .select('id, paused_for_human')
    .single()
  if (!conversation) return

  // WhatsApp has no /start-equivalent command -- a start-flow fires on the
  // customer's very first-ever message instead, mirroring how Telegram's
  // /start already replaces the static greeting. Conditional claim (same
  // idiom as the paused_for_human claim below): a plain "count prior
  // messages" check isn't atomic against two genuinely distinct messages
  // from a fast-typing new customer both landing before either one's own
  // insert completes, which could double-fire the start flow (and, for an
  // invoice-kind entry step, create two separate drafts). Only the request
  // that actually flips false->true proceeds.
  const { data: startClaim } = await supabase.from('ai_agent_conversations')
    .update({ start_flow_triggered: true }).eq('id', conversation.id).eq('start_flow_triggered', false).select('id')
  const isFirstMessage = !!(startClaim && startClaim.length > 0)

  // ctwa_clid only ever arrives on the first message of a CTWA-originated
  // conversation -- a separate, conditional update (not part of the
  // upsert above) so a later message with no referral object can never
  // null it back out.
  if (isFirstMessage && params.ctwaClid) {
    await supabase.from('ai_agent_conversations').update({ ctwa_clid: params.ctwaClid }).eq('id', conversation.id)

    // Best-effort, never allowed to affect the reply below -- same
    // tolerance already applied to the wallet debit and Telegram nudge
    // further down this file.
    if (agent.meta_pixel_id && agent.meta_capi_token_enc) {
      try {
        const token = decryptAtRest(agent.meta_capi_token_enc, getMetaCapiKey()).toString('utf8')
        await sendLeadEvent(agent.meta_pixel_id, token, params.ctwaClid)
      } catch (capiErr: any) {
        console.error('ai-agent whatsapp: Meta CAPI Lead event failed for', params.externalId, ':', capiErr.message)
      }
    }
  }

  // Log the inbound message. If two concurrent deliveries of the same
  // message both pass the SELECT-based dedup above, the unique index on
  // external_id catches the race here.
  const { error: insertError } = await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'inbound',
    text: params.incomingText,
    external_id: params.externalId,
  })
  if (insertError) {
    if (insertError.code !== '23505') {
      console.error('ai-agent whatsapp webhook: failed to log inbound message for', params.externalId, ':', insertError.message)
    }
    return
  }

  // Диалог ведёт человек: бот молчит целиком, стартовый сценарий тоже. Проверка стоит до него: диалог
  // мог достаться человеку раньше, чем сценарий успел сработать (Про кончался, отвечал сам владелец).
  // See telegramWebhookHandler.ts's identical block for rationale.
  if (conversation.paused_for_human) return

  const runStartFlow = async (): Promise<boolean> => {
    const { data: startFlowRow } = await supabase
      .from('ai_agent_flows')
      .select('id, definition')
      .eq('agent_id', conn.agentId)
      .eq('is_start', true)
      .maybeSingle()
    if (!startFlowRow) return false
    await startFlow(
      supabase,
      { id: conversation.id, agent_id: conn.agentId, channel: 'whatsapp', external_thread_id: params.from },
      startFlowRow,
      makeWhatsAppFlowSender(conn, params.from, conversation.id),
    )
    return true
  }

  // Стартовый сценарий только на пустое приветствие: если клиент сразу спросил, сообщение идёт
  // обычным путём ниже и на него отвечает ИИ (greeting.ts).
  // Голосовое приходит сюда расшифровкой и судится по тексту. Фото с подписью отдаём ИИ (вопрос в
  // подписи и на снимке), фото без подписи запускает сценарий, как и раньше.
  const nothingAsked = params.media ? params.incomingText === PHOTO_PLACEHOLDER : isGreetingOnly(params.incomingText)
  if (isFirstMessage && nothingAsked && await runStartFlow()) return

  if (findStopPhraseMatch(params.incomingText, Array.isArray(agent.stop_phrases) ? agent.stop_phrases : [])) {
    // Conditional claim -- see telegramWebhookHandler.ts's identical block for rationale.
    const { data: claimed } = await supabase.from('ai_agent_conversations')
      .update({ paused_for_human: true }).eq('id', conversation.id).eq('paused_for_human', false).select('id')
    if (!claimed || claimed.length === 0) return
    const ackText = STOP_PHRASE_ACK_TEXT
    try {
      await sendWhatsAppMessage(conn.phoneNumberId, params.from, ackText, { accessToken: conn.accessToken })
      await supabase.from('ai_agent_messages').insert({
        conversation_id: conversation.id,
        direction: 'outbound',
        text: ackText,
        is_ai_generated: false,
        status: 'sent',
      })
    } catch (err: any) {
      console.error('ai-agent whatsapp webhook: stop-phrase ack send failed for', params.externalId, ':', err.message)
      await markWhatsAppTokenExpiredIfUnauthorized(conn.connectionId, err)
    }
    await createNotification(agent.user_id, 'Клиент попросил оператора', params.incomingText.slice(0, 120), '/ai-agent/dialogs')
    // Best-effort Telegram nudge to the OWNER's personal chat (same opt-in
    // this codebase already uses for the training-mode draft nudge below) --
    // a stop-phrase is time-sensitive (a real customer waiting for a human),
    // so it shouldn't rely on the owner happening to check the in-app bell.
    // По настройке события «Клиент попросил оператора» (notification_prefs);
    // текст клиента экранируется — parse_mode HTML.
    await notifyOwnerTelegram(supabase, agent.user_id, 'ai_operator_requested', `Клиент попросил оператора: «${escapeHtml(params.incomingText.slice(0, 120))}» — ${escapeHtml(AI_AGENT_DIALOGS_URL)}`)
    return
  }

  // Template match first -- skipped entirely for a photo message, since
  // word-based matching has nothing meaningful to match against a caption
  // placeholder. WhatsApp has no "comment" concept -- every message is
  // DM-shaped, so dm-scoped (and unscoped) templates apply.
  let match: { id: string; reply_text: string } | null = null
  if (!params.media) {
    const { data: templates } = await supabase
      .from('ai_agent_reply_templates')
      .select('id, trigger_words, reply_text')
      .eq('agent_id', conn.agentId)
      .or('channel.is.null,channel.eq.dm')
      .order('created_at', { ascending: true })
    match = findTemplateMatch(params.incomingText, templates || [])
  }

  if (match) {
    try {
      await sendWhatsAppMessage(conn.phoneNumberId, params.from, match.reply_text, { accessToken: conn.accessToken })
      await supabase.from('ai_agent_messages').insert({
        conversation_id: conversation.id,
        direction: 'outbound',
        text: match.reply_text,
        is_ai_generated: false,
        status: 'sent',
      })
    } catch (err: any) {
      console.error('ai-agent whatsapp webhook: template reply send failed for', params.externalId, ':', err.message)
      await markWhatsAppTokenExpiredIfUnauthorized(conn.connectionId, err)
    }
    return
  }

  // No template -- check whether a flow's trigger words match before
  // falling to paid AI. Flows are free, like templates -- same tier
  // ordering as the Telegram tenant path.
  if (!params.media) {
    const { data: flows } = await supabase
      .from('ai_agent_flows')
      .select('id, trigger_words, definition')
      .eq('agent_id', conn.agentId)
      .order('created_at', { ascending: true })
    const matchedFlowId = findFlowTriggerMatch(params.incomingText, flows || [])
    const matchedFlow = matchedFlowId ? (flows || []).find(f => f.id === matchedFlowId) : undefined
    if (matchedFlow) {
      await startFlow(
        supabase,
        { id: conversation.id, agent_id: conn.agentId, channel: 'whatsapp', external_thread_id: params.from },
        matchedFlow,
        makeWhatsAppFlowSender(conn, params.from, conversation.id),
      )
      return
    }
  }

  // Prior exchanges with this number, so the model doesn't re-greet someone
  // mid-conversation -- same depth/pairing rule as the Telegram path.
  const historyPairs = typeof agent.history_pairs === 'number' && agent.history_pairs >= 0 ? agent.history_pairs : 5
  let history: DialogHistory = {}
  let historyGapHours: number | null = null
  if (historyPairs > 0) {
    const { data: historyRows } = await supabase
      .from('ai_agent_messages')
      .select(DIALOG_HISTORY_COLUMNS)
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .limit(Math.min(historyPairs * 4, 80))
    // historyRows[0] (descending order) is the most recent message BEFORE
    // this inbound one -- how long ago it landed decides whether a
    // "с возвращением" greeting reads as natural or repetitive (see
    // instagramAiReply.ts's REGREET_GAP_HOURS).
    if (historyRows && historyRows[0]) {
      historyGapHours = (Date.now() - new Date(historyRows[0].created_at).getTime()) / 3_600_000
    }
    history = await resolveDialogHistory(supabase, conn.agentId, (historyRows || []).slice().reverse(), { maxPairs: historyPairs, currentExternalId: params.externalId })
  }

  // Anti-abuse ceiling (security audit 2026-09-04): every reply below costs
  // the seller 5 ₸ plus a real model call, and nothing capped how fast one
  // thread could ask. A flooder is dropped silently; 30 AI replies in an
  // hour inside a single conversation is far past anything a real customer
  // does. See rateLimit.ts.
  if (await isConversationRateLimited(supabase, conversation.id)) {
    console.warn('ai-agent: conversation rate limit hit, dropping message for', conversation.id)
    return
  }

  // No template -- generate an AI reply. source: 'dm' because a WhatsApp
  // chat has exactly the DM semantics generateAiReply's prompt
  // distinguishes (private, fuller answers allowed, history applies).
  let draftReply: string
  let urgent: boolean
  let extractedFields: Record<string, string> | undefined
  // Checked before the AI call (not just before the debit below) so a
  // depleted wallet also skips the real Anthropic cost of a reply that was
  // never going to be billed -- see hasAiAgentBudget's own comment.
  const budgetDepleted = !(await hasAiAgentBudget(agent.user_id))
  // ИИ сейчас не ответит (обучение: черновик ждёт владельца, или кошелёк пуст): на первое сообщение
  // клиент получает стартовый сценарий. Вопрос останется в истории неотвеченным, ИИ его увидит.
  if (isFirstMessage && (agent.status === 'training' || budgetDepleted) && await runStartFlow()) return
  // Hoisted: the same catalogue prices the model is shown are matched against
  // its reply afterwards to decide whether a product photo goes with it.
  let catalog: Awaited<ReturnType<typeof loadAgentCatalog>> = []
  if (budgetDepleted) {
    draftReply = AI_AGENT_BUDGET_DEPLETED_REPLY
    urgent = false
    // Подмена ответа ИИ заготовкой больше не молчаливая: владелец получает
    // колокольчик и Telegram, не чаще раза в сутки на агента (budgetAlert.ts).
    scheduleBudgetDepletedAlert(supabase, agent)
  } else try {
    // Phase 3: real catalog prices in context + the invoice tool.
    // Каталог, доставка, ссылки на магазин и блок салона -- общим сборщиком
    // (replyContext.ts), тем же, что у тестового чата. Агент салона получает
    // bookingTool ВМЕСТО invoiceTool, никогда оба (generateAiReply принимает
    // только один инструмент за вызов).
    const replyContext = await buildAgentReplyContext(supabase, agent, { channel: 'whatsapp', withSalon: true })
    catalog = replyContext.catalog
    const salonInfo = replyContext.salonInfo
    // Live UX gap found 18.09.2026: params.from (the customer's own wa_id)
    // sits on every inbound WhatsApp message, yet the booking flow still
    // asked the customer to retype their number from scratch. Tell the
    // model it already has it -- offer it as the default contact instead
    // of a blind "какой у вас номер телефона", still leaving room for the
    // customer to give a different one. Only a prompt hint: the real
    // guarantee a booking can complete without re-asking is
    // buildBookingToolExecutor's own fallback (bookingSend.ts).
    const knownPhoneLine = salonInfo
      ? `\nКлиент пишет с номера WhatsApp +${params.from}. Когда понадобится контактный телефон для записи, сначала предложи использовать этот же номер (например: "Запишем этот же номер WhatsApp как контактный?"), а не спрашивай номер с нуля -- называй другой номер только если клиент сам его попросит.`
      : ''

    const result = await generateAiReply({
      incomingText: params.incomingText,
      fromUsername: params.customerHandle,
      source: 'dm',
      ...history,
      historyGapHours,
      image: params.media?.kind === 'image' ? { base64: params.media.base64, mediaType: params.media.mediaType } : undefined,
      businessContextLine: replyContext.businessContextLine + knownPhoneLine,
      collectFieldsToExtract: buildCollectFieldsToExtract(Array.isArray(agent.collect_fields) ? agent.collect_fields : undefined),
      ...(salonInfo
        ? { bookingTool: buildBookingToolExecutor(supabase, { id: agent.id }, conversation.id, salonInfo) }
        : { invoiceTool: buildInvoiceToolExecutor(supabase, { id: agent.id, status: agent.status }, conversation.id) }),
      ...(agent.salon_site_id && !salonInfo ? { noBookingPromises: true, bookingFacts: () => loadBookingFacts(supabase, conversation.id) } : {}),
    })
    draftReply = result.replyText
    urgent = result.urgent
    extractedFields = result.extractedFields
  } catch (err: any) {
    console.error('ai-agent whatsapp webhook: AI reply generation failed for', params.externalId, ':', err.message)
    if (params.media) {
      // The inbound row is already claimed (dedup'd), so a platform
      // redelivery will never retry this -- without a fallback here, a
      // failed AI call on a photo would silently swallow the customer's
      // message forever, which is exactly the failure this feature exists
      // to eliminate. Plain text/voice messages past the first one keep the
      // pre-existing silent-return behavior; that's out of scope for this fix.
      await sendWhatsAppMessage(conn.phoneNumberId, params.from, UNSUPPORTED_MEDIA_REPLY_TEXT, { accessToken: conn.accessToken }).catch(() => {})
      return
    }
    // Модель не ответила на первый же вопрос: лучше кнопки сценария, чем тишина. Вопрос остаётся
    // в истории неотвеченным, модель ответит на него со следующим сообщением.
    if (isFirstMessage && await runStartFlow()) return
    // Агент салона не оставляет клиента с просьбой о записи в тишине: сценария нет, говорим как есть.
    // В обучении без ведома владельца клиенту не уходит ничего.
    if (agent.salon_site_id && agent.status !== 'training') await sendIntoConversation(supabase, { id: conversation.id, agent_id: conn.agentId, channel: 'whatsapp', external_thread_id: params.from }, modelDownReply(params.incomingText))
    return
  }

  // Persist whatever the model could confidently read off this turn (and
  // prior turns) into collected_data -- unconditional on training vs active
  // mode below, same rule as the Instagram tenant path (webhookHandler.ts).
  // Best-effort: a merge failure must never block the reply handling below.
  if (extractedFields && Object.keys(extractedFields).length > 0) {
    await mergeCollectedData(conversation.id, extractedFields)
  }

  // Training mode mirrors the Telegram/Instagram paths exactly: the draft
  // is queued for review, NOT sent, and NOT debited -- the debit happens in
  // the review route's approve/send handler, once, when the owner sends it.
  if (agent.status === 'training') {
    const { data: inserted } = await supabase.from('ai_agent_messages').insert({
      conversation_id: conversation.id,
      direction: 'outbound',
      text: draftReply,
      is_ai_generated: !budgetDepleted,
      status: 'pending_review',
      urgent,
    }).select('id').single()

    if (inserted) {
      await createNotification(agent.user_id, 'Новый черновик ответа на проверке', draftReply.slice(0, 120), '/ai-agent/review')
    }

    // Best-effort Telegram nudge to the OWNER's personal chat (profiles
    // opt-in, entirely separate from the customer-facing WhatsApp number) --
    // wrapped so a failure can never block or abort the rest of this
    // delivery.
    if (inserted) {
      await notifyOwnerTelegram(supabase, agent.user_id, 'ai_review_draft', `У вас новый черновик ответа на проверке в AI-агенте: ${escapeHtml(AI_AGENT_REVIEW_URL)}`)
    }
    return
  }

  // Agent is active -- send immediately, then log, then debit. Same
  // ordering as the Instagram/Telegram paths: the debit only happens after
  // a successful send, and a failed debit is logged but never un-sends the
  // reply.
  try {
    // WhatsApp carries the text as the image's caption, so when a photo
    // applies it replaces the text message rather than following it.
    const photo = pickProductPhoto(draftReply, catalog)
    if (photo) {
      try {
        await sendWhatsAppImage(conn.phoneNumberId, params.from, photo, draftReply, { accessToken: conn.accessToken })
      } catch (photoErr: any) {
        // A rejected image must not cost the customer the answer.
        console.error('ai-agent whatsapp: product photo send failed, falling back to text:', photoErr?.message || photoErr)
        await sendWhatsAppMessage(conn.phoneNumberId, params.from, draftReply, { accessToken: conn.accessToken })
      }
    } else {
      await sendWhatsAppMessage(conn.phoneNumberId, params.from, draftReply, { accessToken: conn.accessToken })
    }
    await supabase.from('ai_agent_messages').insert({
      conversation_id: conversation.id,
      direction: 'outbound',
      text: draftReply,
      is_ai_generated: !budgetDepleted,
      status: 'sent',
      urgent,
    })
    // The canned budget-depleted reply is never billed -- there is nothing
    // to debit for a message the AI never actually generated.
    if (!budgetDepleted) {
      try {
        await debitAiAgentWallet(agent.user_id, AI_AGENT_CREDITS_PER_AI_REPLY, 'ИИ-ответ: WhatsApp')
      } catch (walletErr: any) {
        console.error('ai-agent whatsapp webhook: wallet debit failed for user', agent.user_id, ':', walletErr.message)
      }
    }
  } catch (err: any) {
    console.error('ai-agent whatsapp webhook: AI reply send failed for', params.externalId, ':', err.message)
    await markWhatsAppTokenExpiredIfUnauthorized(conn.connectionId, err)
  }
}

interface WhatsAppFlowClickParams {
  externalId: string
  from: string
  clickedPayload: string
}

// Handles an interactive reply/list-reply message -- the WhatsApp twin of
// telegramWebhookHandler.ts's handleTelegramFlowCallback, minus the
// spinner-clear step Telegram has and WhatsApp doesn't. A stale click gets
// FLOW_STALE_TEXT as a normal reply (there's no toast mechanism here).
export async function handleWhatsAppFlowButtonClick(conn: WhatsAppTenantConnection, params: WhatsAppFlowClickParams): Promise<void> {
  const { data: existingMsg } = await supabase
    .from('ai_agent_messages')
    .select('id')
    .eq('external_id', params.externalId)
    .maybeSingle()
  if (existingMsg) return

  const { data: agent } = await supabase.from('ai_agents').select('is_enabled, user_id').eq('id', conn.agentId).single()
  if (!(await agentCanReply(supabase, agent))) return

  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .select('id, paused_for_human')
    .eq('agent_id', conn.agentId)
    .eq('channel', 'whatsapp')
    .eq('external_thread_id', params.from)
    .maybeSingle()
  if (!conversation) return

  // Logged as an inbound message like any other turn, same dedup/history
  // shape -- a button tap is still a real turn in the conversation.
  const { error: insertError } = await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'inbound',
    text: `[кнопка] ${params.clickedPayload}`,
    external_id: params.externalId,
  })
  if (insertError && insertError.code !== '23505') {
    console.error('ai-agent whatsapp webhook: failed to log flow button click for', params.externalId, ':', insertError.message)
  }

  if (conversation.paused_for_human) return

  const conversationRef = { id: conversation.id, agent_id: conn.agentId, channel: 'whatsapp', external_thread_id: params.from }
  const result = await handleFlowButtonClick(supabase, conversationRef, params.clickedPayload, makeWhatsAppFlowSender(conn, params.from, conversation.id))
  if (result.outcome === 'stale') {
    await sendWhatsAppMessage(conn.phoneNumberId, params.from, FLOW_STALE_TEXT, { accessToken: conn.accessToken }).catch((err: any) => {
      console.error('ai-agent whatsapp webhook: stale-click reply failed:', err.message)
    })
  }
}
