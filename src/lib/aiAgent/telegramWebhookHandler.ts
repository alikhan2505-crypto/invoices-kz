import { createClient } from '@supabase/supabase-js'
import { decryptAtRest } from '@/lib/kaspiPay/crypto'
import { getKey } from './connection'
import { generateAiReply } from '@/lib/instagramAiReply'
import { buildCollectFieldsToExtract } from './promptContext'
import { buildAgentReplyContext } from './replyContext'
import { loadAgentCatalog } from './catalogContext'
import { pickProductPhoto } from './productPhoto'
import { buildInvoiceToolExecutor, createDraft } from './invoiceSend'
import { validateDraftInput, canAutoSend } from './invoiceDrafts'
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
import { sendTelegramBotMessage, sendTelegramBotPhoto, TELEGRAM_CAPTION_MAX, sendTelegramFlowStep, answerTelegramCallbackQuery, TelegramApiError } from './telegram'
import { DIALOG_HISTORY_COLUMNS, resolveDialogHistory, type DialogHistory } from './dialogHistory'
import { UNSUPPORTED_MEDIA_REPLY_TEXT } from '@/lib/aiAgent/mediaLimits'
import { parseFlowDefinition, isTerminalStep, firstStep, findFlowTriggerMatch, resolveFlowButtonClick, type FlowStep } from './flow'
import { insertFlowStepRow } from './flowEngine'
import { agentCanReply, agentReplyState, storesInboundOnly } from './planGate'
import { handleInboundWithoutReply } from './lapsedInbound'

// The Telegram twin of webhookHandler.ts's Instagram tenant pipeline.
// Deliberately a PARALLEL handler rather than a channel parameter threaded
// through handleTenantIncoming: that function's send calls, channel
// literals, and source semantics are Instagram-shaped, and it is LIVE with
// a real connected account -- so the shared pieces are reused as functions
// (generateAiReply, buildBusinessContextLine, findTemplateMatch,
// pairConversationHistory, debitAiAgentWallet, the same
// ai_agent_conversations/ai_agent_messages tables) while the pipeline
// skeleton is mirrored here. If handleTenantIncoming's flow changes,
// mirror the change here too.

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export interface TelegramTenantConnection {
  connectionId: string
  agentId: string
  // The bot's own Telegram id (external_account_id on the connection row).
  botId: string
  botToken: string
  webhookSecret: string
}

// Same 401 -> token_expired convention as markTokenExpiredIfUnauthorized in
// webhookHandler.ts: Telegram answers 401 Unauthorized once a token is
// revoked via BotFather, which is this channel's equivalent of a dead Meta
// token -- surface it as a reconnect prompt on the settings page instead of
// retrying a token that will never work again.
async function markTelegramTokenExpiredIfUnauthorized(connectionId: string, err: unknown): Promise<void> {
  if (err instanceof TelegramApiError && err.status === 401) {
    await supabase.from('ai_agent_channel_connections').update({ status: 'token_expired' }).eq('id', connectionId)
  }
}

// Looked up once per webhook delivery by the ?secret= query param. The
// caller (webhook route) must ALSO timingSafeEqual the
// X-Telegram-Bot-Api-Secret-Token header against webhookSecret -- this
// lookup alone only proves the caller knows the URL.
export async function loadTelegramConnectionBySecret(secret: string): Promise<TelegramTenantConnection | null> {
  const { data } = await supabase
    .from('ai_agent_channel_connections')
    .select('id, agent_id, external_account_id, access_token_enc, webhook_secret')
    .eq('channel', 'telegram')
    .eq('webhook_secret', secret)
    .eq('status', 'active')
    .maybeSingle()
  if (!data) return null
  return {
    connectionId: data.id,
    agentId: data.agent_id,
    botId: data.external_account_id,
    botToken: decryptAtRest(data.access_token_enc, getKey()).toString('utf8'),
    webhookSecret: data.webhook_secret,
  }
}

interface TelegramIncomingParams {
  // telegramDedupKey(botId, update_id) -- Telegram's update_id is the
  // natural redelivery-dedup key, scoped by bot id (see telegram.ts).
  externalId: string
  chatId: string
  fromHandle: string
  incomingText: string
  // Present only for an image message -- template matching is skipped and
  // this goes straight to generateAiReply's `image` param instead.
  media?: { kind: 'image'; base64: string; mediaType: string }
}

export async function handleTelegramIncoming(conn: TelegramTenantConnection, params: TelegramIncomingParams): Promise<void> {
  // Dedup first -- Telegram redelivers an update until it gets a 2xx, and
  // can redeliver even after one (timeouts). Same SELECT-then-insert-race
  // structure as the Instagram tenant path.
  const { data: existingMsg } = await supabase
    .from('ai_agent_messages')
    .select('id')
    .eq('external_id', params.externalId)
    .maybeSingle()
  if (existingMsg) return

  const { data: agent } = await supabase.from('ai_agents').select('*').eq('id', conn.agentId).single()
  if (!agent) return

  // Owner paused this agent (is_enabled toggle) -- drop the update
  // entirely: no conversation row, no logged message, no reply, no debit.
  // Решение 3 (16.10.2026): и тариф владельца -- кончился Про, бот молчит и
  // не списывает, ничего не меняя в базе (см. planGate.ts). Но входящее
  // сохраняется, чтобы после продления владелец увидел этих клиентов (A2):
  // без ответа, сценариев и списаний (lapsedInbound.ts).
  const replyState = await agentReplyState(supabase, agent)
  if (replyState === 'paused') return
  if (storesInboundOnly(replyState)) {
    await handleInboundWithoutReply(supabase, replyState, agent, {
      agentId: conn.agentId, channel: 'telegram', externalThreadId: params.chatId,
      customerHandle: params.fromHandle, text: params.incomingText, externalId: params.externalId,
    })
    return
  }

  // Срок обучения проверяется здесь, на входящем сообщении (см. trainingExit.ts):
  // вышедший по сроку агент отвечает клиенту сам уже на этом сообщении.
  if (await exitTrainingIfDue(supabase, agent)) agent.status = 'active'

  // Find or create the conversation thread for this chat. One Telegram
  // private chat == one thread, keyed by chat.id.
  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .upsert({
      agent_id: conn.agentId,
      channel: 'telegram',
      external_thread_id: params.chatId,
      customer_handle: params.fromHandle,
    }, { onConflict: 'agent_id,channel,external_thread_id', ignoreDuplicates: false })
    .select('id, active_flow_id, paused_for_human')
    .single()
  if (!conversation) return

  // Log the inbound message. If two concurrent deliveries of the same
  // update both pass the SELECT-based dedup above, the unique index on
  // external_id catches the race here -- a 23505 means another call already
  // claimed this update, so stop processing this duplicate.
  const { error: insertError } = await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'inbound',
    text: params.incomingText,
    external_id: params.externalId,
  })
  if (insertError) {
    if (insertError.code !== '23505') {
      console.error('ai-agent telegram webhook: failed to log inbound message for', params.externalId, ':', insertError.message)
    }
    return
  }

  // The customer was mid-flow but sent free text instead of tapping a
  // button -- exit the flow silently rather than nudge them back to it:
  // someone who prefers typing should get a real answer (template/AI
  // below), not be stuck in a menu. Runs only after the inbound insert
  // above succeeds, so a failed insert (for a non-dedup reason) never
  // clears the customer's flow state without the message being logged.
  if (conversation.active_flow_id) {
    await supabase.from('ai_agent_conversations').update({ active_flow_id: null, active_step_id: null }).eq('id', conversation.id)
  }

  // Operator-takeover gate: already-paused conversations get NOTHING
  // beyond the inbound log above -- no template, no flow, no AI, no
  // repeated acknowledgement. The owner is already handling it in
  // /ai-agent/dialogs.
  if (conversation.paused_for_human) return

  // Not yet paused -- check for a stop-phrase BEFORE template/flow
  // matching, so a customer asking for a human can't accidentally match
  // a template/flow trigger word first.
  if (findStopPhraseMatch(params.incomingText, Array.isArray(agent.stop_phrases) ? agent.stop_phrases : [])) {
    // Conditional claim (final-review finding): two near-simultaneous
    // messages both matching a stop-phrase must not both send the
    // acknowledgement + fire the owner notification. Only the request
    // that actually flips false->true proceeds; the loser just returns
    // (the winner's ack already covers the customer).
    const { data: claimed } = await supabase.from('ai_agent_conversations')
      .update({ paused_for_human: true }).eq('id', conversation.id).eq('paused_for_human', false).select('id')
    if (!claimed || claimed.length === 0) return
    const ackText = STOP_PHRASE_ACK_TEXT
    try {
      await sendTelegramBotMessage(conn.botToken, params.chatId, ackText)
      await supabase.from('ai_agent_messages').insert({
        conversation_id: conversation.id,
        direction: 'outbound',
        text: ackText,
        is_ai_generated: false,
        status: 'sent',
      })
    } catch (err: any) {
      console.error('ai-agent telegram webhook: stop-phrase ack send failed for', params.externalId, ':', err.message)
      await markTelegramTokenExpiredIfUnauthorized(conn.connectionId, err)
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

  // Template match first -- skipped entirely for a photo message, same
  // reasoning as the WhatsApp tenant path. Telegram messages are private-
  // chat messages, the same conversational shape as Instagram DMs -- so
  // dm-scoped (and unscoped) templates apply, comment-scoped ones don't.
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
      await sendTelegramBotMessage(conn.botToken, params.chatId, match.reply_text)
      await supabase.from('ai_agent_messages').insert({
        conversation_id: conversation.id,
        direction: 'outbound',
        text: match.reply_text,
        is_ai_generated: false,
        status: 'sent',
      })
    } catch (err: any) {
      console.error('ai-agent telegram webhook: template reply send failed for', params.externalId, ':', err.message)
      await markTelegramTokenExpiredIfUnauthorized(conn.connectionId, err)
    }
    return
  }

  // No template -- check whether a flow's trigger words match before
  // falling to paid AI. Flows are free, like templates -- this tier sits
  // between template matching and the AI fallback below.
  if (!params.media) {
    const { data: flows } = await supabase
      .from('ai_agent_flows')
      .select('id, trigger_words, definition')
      .eq('agent_id', conn.agentId)
      .order('created_at', { ascending: true })
    const matchedFlowId = findFlowTriggerMatch(params.incomingText, flows || [])
    const matchedFlow = matchedFlowId ? (flows || []).find(f => f.id === matchedFlowId) : undefined
    if (matchedFlow) {
      await startTelegramFlow(conn, conversation.id, params.chatId, matchedFlow)
      return
    }
  }

  // Prior exchanges with this chat, so the model doesn't re-greet someone
  // mid-conversation. Depth comes from the agent's history_pairs column
  // (default 5); rows are fetched newest-first with slack for unpaired
  // drafts/skips, then re-ascended for the pairing walk.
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

  // No template -- generate an AI reply. source: 'dm' because a Telegram
  // private chat has exactly the DM semantics generateAiReply's prompt
  // distinguishes (private, fuller answers allowed, history applies).
  let draftReply: string
  let urgent: boolean
  let extractedFields: Record<string, string> | undefined
  // Checked before the AI call (not just before the debit below) so a
  // depleted wallet also skips the real Anthropic cost of a reply that was
  // never going to be billed -- see hasAiAgentBudget's own comment.
  const budgetDepleted = !(await hasAiAgentBudget(agent.user_id))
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
    const replyContext = await buildAgentReplyContext(supabase, agent, { channel: 'telegram', withSalon: true })
    catalog = replyContext.catalog
    const salonInfo = replyContext.salonInfo

    const result = await generateAiReply({
      incomingText: params.incomingText,
      fromUsername: params.fromHandle,
      source: 'dm',
      ...history,
      historyGapHours,
      image: params.media?.kind === 'image' ? { base64: params.media.base64, mediaType: params.media.mediaType } : undefined,
      businessContextLine: replyContext.businessContextLine,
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
    console.error('ai-agent telegram webhook: AI reply generation failed for', params.externalId, ':', err.message)
    if (params.media) {
      // The inbound row is already claimed (dedup'd), so a platform
      // redelivery will never retry this -- without a fallback here, a
      // failed AI call on a photo would silently swallow the customer's
      // message forever, which is exactly the failure this feature exists
      // to eliminate. Plain text/voice messages keep the pre-existing
      // silent-return behavior; that's out of scope for this fix.
      await sendTelegramBotMessage(conn.botToken, params.chatId, UNSUPPORTED_MEDIA_REPLY_TEXT).catch(() => {})
    } else if (agent.salon_site_id && agent.status !== 'training') {
      // Агент салона не оставляет клиента с просьбой о записи в тишине. В обучении без владельца не пишем.
      await sendIntoConversation(supabase, { id: conversation.id, agent_id: conn.agentId, channel: 'telegram', external_thread_id: params.chatId }, modelDownReply(params.incomingText))
    }
    return
  }

  // Persist whatever the model could confidently read off this turn (and
  // prior turns) into collected_data -- unconditional on training vs active
  // mode below, same rule as the Instagram tenant path (webhookHandler.ts).
  // Best-effort: a merge failure must never block the reply handling below.
  if (extractedFields && Object.keys(extractedFields).length > 0) {
    await mergeCollectedData(conversation.id, extractedFields)
  }

  // Training mode mirrors the Instagram path exactly: the draft is queued
  // for review, NOT sent, and NOT debited -- the debit happens in the
  // review route's approve/send handler, once, when the owner sends it.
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
    // opt-in, entirely separate from the customer-facing bot) -- wrapped so
    // a failure can never block or abort the rest of this delivery.
    if (inserted) {
      await notifyOwnerTelegram(supabase, agent.user_id, 'ai_review_draft', `У вас новый черновик ответа на проверке в AI-агенте: ${escapeHtml(AI_AGENT_REVIEW_URL)}`)
    }
    return
  }

  // Agent is active -- send immediately, then log, then debit. Same
  // ordering as the Instagram path: the debit only happens after a
  // successful send (a failed send costs the customer nothing), and a
  // failed debit is logged but never un-sends the reply.
  try {
    // Telegram carries the text as the photo's caption, but its caption limit
    // is 1024 against 4096 for a message, so a long reply stays text-only
    // rather than being rejected for the sake of a picture.
    const photo = draftReply.length <= TELEGRAM_CAPTION_MAX ? pickProductPhoto(draftReply, catalog) : null
    if (photo) {
      try {
        await sendTelegramBotPhoto(conn.botToken, params.chatId, photo, draftReply)
      } catch (photoErr: any) {
        console.error('ai-agent telegram: product photo send failed, falling back to text:', photoErr?.message || photoErr)
        await sendTelegramBotMessage(conn.botToken, params.chatId, draftReply)
      }
    } else {
      await sendTelegramBotMessage(conn.botToken, params.chatId, draftReply)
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
        await debitAiAgentWallet(agent.user_id, AI_AGENT_CREDITS_PER_AI_REPLY, 'ИИ-ответ: Telegram')
      } catch (walletErr: any) {
        console.error('ai-agent telegram webhook: wallet debit failed for user', agent.user_id, ':', walletErr.message)
      }
    }
  } catch (err: any) {
    console.error('ai-agent telegram webhook: AI reply send failed for', params.externalId, ':', err.message)
    await markTelegramTokenExpiredIfUnauthorized(conn.connectionId, err)
  }
}

// Starts a flow for an ALREADY-loaded conversation -- used by
// handleTelegramIncoming's flow-trigger tier above. handleTelegramStart
// (below) is the /start-specific twin that creates/loads the conversation
// itself.
// Phase 3: an 'invoice' flow step, after its own text is delivered,
// creates an invoice draft from the step's fixed item + the
// conversation's collected name/phone -- same core (and same autonomy
// rule) as the AI tool. Missing name/phone -> a fixed ask; the step is
// terminal-shaped (buttons: []), so the existing isTerminalStep handling
// clears the flow state and the customer's reply flows through the
// normal pipeline, where the AI tool can finish the job.
async function maybeExecuteInvoiceStep(
  conn: TelegramTenantConnection,
  conversationId: string,
  chatId: string,
  step: FlowStep,
): Promise<void> {
  if (step.kind !== 'invoice' || !step.invoiceItem) return
  // Как sendIntoConversation у остальных каналов: отправили и записали, чтобы модель знала, о чём спросили.
  const say = async (text: string) => {
    await sendTelegramBotMessage(conn.botToken, chatId, text)
    await insertFlowStepRow(supabase, conversationId, { id: step.id, text, buttons: [] }, [])
  }
  try {
    const { data: conv } = await supabase.from('ai_agent_conversations')
      .select('collected_name, collected_phone')
      .eq('id', conversationId).single()
    const customerName = conv?.collected_name?.trim() || ''
    const customerPhone = conv?.collected_phone?.trim() || ''
    if (!customerName || !customerPhone) {
      await say('Чтобы выставить счёт, напишите, пожалуйста, ваше имя и номер телефона одним сообщением.')
      return
    }
    const validated = validateDraftInput([{ name: step.invoiceItem.name, qty: 1, unitPrice: step.invoiceItem.unitPrice }])
    if (!validated.ok) {
      console.error('ai-agent telegram webhook: invoice step has invalid item:', validated.error)
      return
    }
    const { data: agentRow } = await supabase.from('ai_agents').select('status').eq('id', conn.agentId).single()
    const { count } = await supabase.from('ai_agent_invoice_drafts')
      .select('id', { count: 'exact', head: true })
      .eq('agent_id', conn.agentId)
      .eq('status', 'approved_sent')
    const auto = canAutoSend(agentRow?.status || 'training', count || 0)
    const created = await createDraft(supabase, {
      agentId: conn.agentId,
      conversationId,
      customerName,
      customerPhone,
      items: validated.items,
      total: validated.total,
      source: 'flow_step',
      autoSend: auto,
    })
    if (!created.sent) {
      await say('Счёт готовится — как только владелец подтвердит, ссылка на оплату придёт сюда.')
    }
  } catch (err: any) {
    console.error('ai-agent telegram webhook: invoice step failed:', err?.message || err)
  }
}

async function startTelegramFlow(
  conn: TelegramTenantConnection,
  conversationId: string,
  chatId: string,
  flow: { id: string; definition: unknown }
): Promise<void> {
  const definition = parseFlowDefinition(flow.definition)
  const entryStep = definition ? firstStep(definition) : undefined
  if (!definition || !entryStep) return // corrupted saved flow -- shouldn't happen, defensive no-op

  await supabase.from('ai_agent_conversations').update({ active_flow_id: flow.id, active_step_id: entryStep.id }).eq('id', conversationId)

  let stepDelivered = true
  try {
    await sendTelegramFlowStep(conn.botToken, chatId, entryStep)
  } catch (err: any) {
    stepDelivered = false
    console.error('ai-agent telegram webhook: flow trigger send failed:', err.message)
    await markTelegramTokenExpiredIfUnauthorized(conn.connectionId, err)
  }

  if (stepDelivered) await insertFlowStepRow(supabase, conversationId, entryStep, [])
  // Never issue an invoice whose introductory step text failed to reach
  // the customer -- a bare payment link with no context (finding M5).
  if (stepDelivered) await maybeExecuteInvoiceStep(conn, conversationId, chatId, entryStep)

  // A one-step flow with no buttons is immediately terminal -- don't leave
  // the conversation waiting for a click that will never come.
  if (isTerminalStep(entryStep)) {
    await supabase.from('ai_agent_conversations').update({ active_flow_id: null, active_step_id: null }).eq('id', conversationId)
  }
}

// Called by the webhook route for a /start update, BEFORE any of the usual
// dedup/conversation/billing machinery in handleTelegramIncoming -- mirrors
// the route's existing treatment of /start as a handshake, not a billable
// turn. If the agent has a flow marked is_start, that flow's first step
// replaces the old static greeting; otherwise the greeting is unchanged.
export async function handleTelegramStart(conn: TelegramTenantConnection, params: { chatId: string; fromHandle: string }): Promise<void> {
  const { data: agent } = await supabase.from('ai_agents').select('is_enabled, user_id').eq('id', conn.agentId).single()
  if (!(await agentCanReply(supabase, agent))) return // owner paused the agent -- stay silent, matching handleTelegramIncoming's own pause behavior

  const { data: startFlow } = await supabase
    .from('ai_agent_flows')
    .select('id, definition')
    .eq('agent_id', conn.agentId)
    .eq('is_start', true)
    .maybeSingle()

  if (!startFlow) {
    await sendTelegramBotMessage(conn.botToken, params.chatId, 'Здравствуйте! Напишите ваш вопрос — я на связи.')
    return
  }

  const definition = parseFlowDefinition(startFlow.definition)
  const entryStep = definition ? firstStep(definition) : undefined
  if (!definition || !entryStep) {
    // A saved-but-corrupted flow (shouldn't happen -- the save route
    // validates before writing) -- fall back to the static greeting rather
    // than send nothing.
    await sendTelegramBotMessage(conn.botToken, params.chatId, 'Здравствуйте! Напишите ваш вопрос — я на связи.')
    return
  }

  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .upsert({
      agent_id: conn.agentId,
      channel: 'telegram',
      external_thread_id: params.chatId,
      customer_handle: params.fromHandle,
      active_flow_id: startFlow.id,
      active_step_id: entryStep.id,
    }, { onConflict: 'agent_id,channel,external_thread_id', ignoreDuplicates: false })
    .select('id')
    .single()
  if (!conversation) return

  let stepDelivered = true
  try {
    await sendTelegramFlowStep(conn.botToken, params.chatId, entryStep)
  } catch (err: any) {
    stepDelivered = false
    console.error('ai-agent telegram webhook: flow start send failed:', err.message)
    await markTelegramTokenExpiredIfUnauthorized(conn.connectionId, err)
  }

  if (stepDelivered) await insertFlowStepRow(supabase, conversation.id, entryStep, [])
  if (stepDelivered) await maybeExecuteInvoiceStep(conn, conversation.id, params.chatId, entryStep)

  if (isTerminalStep(entryStep)) {
    await supabase.from('ai_agent_conversations').update({ active_flow_id: null, active_step_id: null }).eq('id', conversation.id)
  }
}

// Handles a callback_query update (an inline-keyboard button tap) for a
// customer currently inside a flow. Resolves the click's outcome FIRST,
// then answers the callback query exactly once with outcome-appropriate
// text -- Telegram allows only one answerCallbackQuery call per callback
// query id, so answering eagerly (before knowing the outcome) would
// foreclose ever attaching a toast message to a stale/invalid click.
export async function handleTelegramFlowCallback(
  conn: TelegramTenantConnection,
  params: { chatId: string; data: string; callbackQueryId: string }
): Promise<void> {
  const { data: agent } = await supabase.from('ai_agents').select('is_enabled, user_id').eq('id', conn.agentId).single()
  if (!(await agentCanReply(supabase, agent))) {
    // Owner paused the agent -- still clear the customer's spinner, but
    // otherwise stay silent, matching handleTelegramIncoming's own pause behavior.
    await answerTelegramCallbackQuery(conn.botToken, params.callbackQueryId).catch((err: any) => {
      console.error('ai-agent telegram webhook: answerCallbackQuery failed:', err.message)
    })
    return
  }

  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .select('id, active_flow_id, active_step_id')
    .eq('agent_id', conn.agentId)
    .eq('channel', 'telegram')
    .eq('external_thread_id', params.chatId)
    .maybeSingle()

  // callback_data is "btn:<stepId>:<index>" -- the step id lets a click on
  // an OLD step's still-visible inline keyboard (Telegram never removes
  // old keyboards from chat history) be detected as stale instead of
  // silently resolved against whatever button currently sits at that
  // array index on the CURRENT step.
  const match = params.data.match(/^btn:([^:]+):(\d+)$/)
  const clickedStepId = match ? match[1] : undefined
  const buttonIndex = match ? Number(match[2]) : NaN

  const STALE_TOAST = 'Этот сценарий уже неактуален'
  let toastText: string | undefined
  let clearState = false
  let nextStepToSend: FlowStep | undefined

  if (!conversation?.active_flow_id || !conversation.active_step_id || clickedStepId !== conversation.active_step_id) {
    toastText = STALE_TOAST
  } else {
    const { data: flow } = await supabase.from('ai_agent_flows').select('id, definition').eq('id', conversation.active_flow_id).maybeSingle()
    const definition = flow ? parseFlowDefinition(flow.definition) : null
    const resolution = definition ? resolveFlowButtonClick(definition, conversation.active_step_id, buttonIndex) : { outcome: 'stale' as const }

    if (resolution.outcome === 'stale') {
      toastText = STALE_TOAST
      clearState = true
    } else if (resolution.outcome === 'ended') {
      // "Конец сценария" -- ends immediately, no further message (the
      // button's own label was the final word).
      clearState = true
    } else {
      nextStepToSend = resolution.nextStep
    }
  }

  try {
    await answerTelegramCallbackQuery(conn.botToken, params.callbackQueryId, toastText)
  } catch (err: any) {
    console.error('ai-agent telegram webhook: answerCallbackQuery failed:', err.message)
  }

  if (!conversation) return

  if (clearState) {
    await supabase.from('ai_agent_conversations').update({ active_flow_id: null, active_step_id: null }).eq('id', conversation.id)
    return
  }

  if (nextStepToSend) {
    await supabase.from('ai_agent_conversations').update({ active_step_id: nextStepToSend.id }).eq('id', conversation.id)
    let stepDelivered = true
    try {
      await sendTelegramFlowStep(conn.botToken, params.chatId, nextStepToSend)
    } catch (err: any) {
      stepDelivered = false
      console.error('ai-agent telegram webhook: flow step send failed:', err.message)
      await markTelegramTokenExpiredIfUnauthorized(conn.connectionId, err)
    }
    if (stepDelivered) await insertFlowStepRow(supabase, conversation.id, nextStepToSend, [])
    if (stepDelivered) await maybeExecuteInvoiceStep(conn, conversation.id, params.chatId, nextStepToSend)
    if (isTerminalStep(nextStepToSend)) {
      await supabase.from('ai_agent_conversations').update({ active_flow_id: null, active_step_id: null }).eq('id', conversation.id)
    }
  }
}
