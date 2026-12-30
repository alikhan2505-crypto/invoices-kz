import { createClient } from '@supabase/supabase-js'
import { generateAiReply } from '@/lib/instagramAiReply'
import { buildCollectFieldsToExtract } from './promptContext'
import { buildAgentReplyContext } from './replyContext'
import { loadAgentCatalog } from './catalogContext'
import { pickProductPhoto } from './productPhoto'
import { buildInvoiceToolExecutor } from './invoiceSend'
import { buildBookingToolExecutor, loadBookingFacts } from './bookingSend'
import { modelDownReply } from './bookingReply'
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
import { findFlowTriggerMatch } from './flow'
import { startFlow, handleFlowButtonClick, insertFlowStepRow, FLOW_STALE_TEXT, type FlowStepSender } from './flowEngine'
import { sendIntoConversation } from './channelSend'
import { agentReplyState, storesInboundOnly } from './planGate'
import { handleInboundWithoutReply } from './lapsedInbound'
import { shouldQueueForReview } from './setupWizard'

// The website tenant pipeline -- a fourth twin of telegramWebhookHandler.ts/
// whatsappWebhookHandler.ts/webhookHandler.ts, driven by direct POSTs from
// the embed widget instead of a platform webhook. Genuinely simpler in one
// respect (no external send API to call -- "sending" a reply is just
// inserting the outbound row; the widget's own poll picks it up) and
// structurally different in one respect (a single POST endpoint carries
// BOTH ordinary messages and flow-button clicks, distinguished by
// isButtonClick, rather than a webhook route seeing a different payload
// shape per event type).

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export interface WebsiteTenantConnection {
  connectionId: string
  agentId: string
  widgetKey: string
}

export async function loadWebsiteConnection(widgetKey: string): Promise<WebsiteTenantConnection | null> {
  const { data } = await supabase
    .from('ai_agent_channel_connections')
    .select('id, agent_id, external_account_id')
    .eq('channel', 'website')
    .eq('external_account_id', widgetKey)
    .eq('status', 'active')
    .maybeSingle()
  if (!data) return null
  return { connectionId: data.id, agentId: data.agent_id, widgetKey: data.external_account_id }
}

// Website has no external send API -- "delivering" a flow step means
// writing the outbound row with its buttons attached (a nullable jsonb
// column only this channel ever populates); the widget's own poll renders
// them as real HTML buttons, with no platform button-count limit.
function makeWebsiteFlowSender(conversationId: string): FlowStepSender {
  return step => insertFlowStepRow(supabase, conversationId, step)
}

interface WebsiteIncomingParams {
  externalId: string
  visitorId: string
  text: string
  isButtonClick: boolean
}

export async function handleWebsiteIncoming(conn: WebsiteTenantConnection, params: WebsiteIncomingParams): Promise<void> {
  const { data: existingMsg } = await supabase
    .from('ai_agent_messages')
    .select('id')
    .eq('external_id', params.externalId)
    .maybeSingle()
  if (existingMsg) return

  const { data: agent } = await supabase.from('ai_agents').select('*').eq('id', conn.agentId).single()
  if (!agent) return
  // Решение 3 (16.10.2026): и тариф владельца -- кончился Про, бот молчит и
  // не списывает, ничего не меняя в базе (см. planGate.ts). Но входящее
  // сохраняется, чтобы после продления владелец увидел этих посетителей (A2).
  const replyState = await agentReplyState(supabase, agent)
  if (replyState === 'paused') return
  if (storesInboundOnly(replyState)) {
    await handleInboundWithoutReply(supabase, replyState, agent, {
      agentId: conn.agentId, channel: 'website', externalThreadId: params.visitorId,
      customerHandle: 'посетитель сайта',
      text: params.isButtonClick ? `[кнопка] ${params.text}` : params.text,
      externalId: params.externalId,
    })
    return
  }

  // Срок обучения проверяется здесь, на входящем сообщении (см. trainingExit.ts):
  // вышедший по сроку агент отвечает клиенту сам уже на этом сообщении.
  if (await exitTrainingIfDue(supabase, agent)) agent.status = 'active'

  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .upsert({
      agent_id: conn.agentId,
      channel: 'website',
      external_thread_id: params.visitorId,
      customer_handle: 'посетитель сайта',
    }, { onConflict: 'agent_id,channel,external_thread_id', ignoreDuplicates: false })
    .select('id, paused_for_human')
    .single()
  if (!conversation) return

  const conversationRef = { id: conversation.id, agent_id: conn.agentId, channel: 'website', external_thread_id: params.visitorId }

  // Conditional claim, same idiom as paused_for_human below -- see
  // whatsappWebhookHandler.ts's identical comment for why a plain "count
  // prior messages" check isn't safe against two genuinely concurrent
  // first messages. Skipped entirely for a button click: that can only ever
  // happen once a flow is already active, which itself requires at least
  // one prior message to have started it.
  let isFirstMessage = false
  if (!params.isButtonClick) {
    const { data: startClaim } = await supabase.from('ai_agent_conversations')
      .update({ start_flow_triggered: true }).eq('id', conversation.id).eq('start_flow_triggered', false).select('id')
    isFirstMessage = !!(startClaim && startClaim.length > 0)
  }

  const { error: insertError } = await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'inbound',
    text: params.isButtonClick ? `[кнопка] ${params.text}` : params.text,
    external_id: params.externalId,
  })
  if (insertError) {
    if (insertError.code !== '23505') {
      console.error('ai-agent website widget: failed to log inbound message for', params.externalId, ':', insertError.message)
    }
    return
  }

  if (params.isButtonClick) {
    if (conversation.paused_for_human) return
    const result = await handleFlowButtonClick(supabase, conversationRef, params.text, makeWebsiteFlowSender(conversation.id))
    if (result.outcome === 'stale') {
      await sendIntoConversation(supabase, conversationRef, FLOW_STALE_TEXT)
    }
    return
  }

  // Диалог ведёт человек: бот молчит целиком, стартовый сценарий тоже. Проверка стоит до него: диалог
  // мог достаться человеку раньше, чем сценарий успел сработать (Про кончался, отвечал сам владелец).
  if (conversation.paused_for_human) return

  const runStartFlow = async (): Promise<boolean> => {
    const { data: startFlowRow } = await supabase
      .from('ai_agent_flows')
      .select('id, definition')
      .eq('agent_id', conn.agentId)
      .eq('is_start', true)
      .maybeSingle()
    if (!startFlowRow) return false
    await startFlow(supabase, conversationRef, startFlowRow, makeWebsiteFlowSender(conversation.id))
    return true
  }

  // Стартовый сценарий только на пустое приветствие: если клиент сразу спросил, сообщение идёт
  // обычным путём ниже и на него отвечает ИИ (greeting.ts).
  if (isFirstMessage && isGreetingOnly(params.text) && await runStartFlow()) return

  if (findStopPhraseMatch(params.text, Array.isArray(agent.stop_phrases) ? agent.stop_phrases : [])) {
    const { data: claimed } = await supabase.from('ai_agent_conversations')
      .update({ paused_for_human: true }).eq('id', conversation.id).eq('paused_for_human', false).select('id')
    if (!claimed || claimed.length === 0) return
    await sendIntoConversation(supabase, conversationRef, STOP_PHRASE_ACK_TEXT)
    await createNotification(agent.user_id, 'Клиент попросил оператора', params.text.slice(0, 120), '/ai-agent/dialogs')
    // Best-effort Telegram nudge to the OWNER's personal chat (same opt-in
    // this codebase already uses for the training-mode draft nudge below) --
    // a stop-phrase is time-sensitive (a real customer waiting for a human),
    // so it shouldn't rely on the owner happening to check the in-app bell.
    // По настройке события «Клиент попросил оператора» (notification_prefs);
    // текст клиента экранируется — parse_mode HTML.
    await notifyOwnerTelegram(supabase, agent.user_id, 'ai_operator_requested', `Клиент попросил оператора: «${escapeHtml(params.text.slice(0, 120))}» — ${escapeHtml(AI_AGENT_DIALOGS_URL)}`)
    return
  }

  const { data: templates } = await supabase
    .from('ai_agent_reply_templates')
    .select('id, trigger_words, reply_text')
    .eq('agent_id', conn.agentId)
    .or('channel.is.null,channel.eq.dm')
    .order('created_at', { ascending: true })
  const match = findTemplateMatch(params.text, templates || [])
  if (match) {
    await sendIntoConversation(supabase, conversationRef, match.reply_text)
    return
  }

  const { data: flows } = await supabase
    .from('ai_agent_flows')
    .select('id, trigger_words, definition')
    .eq('agent_id', conn.agentId)
    .order('created_at', { ascending: true })
  const matchedFlowId = findFlowTriggerMatch(params.text, flows || [])
  const matchedFlow = matchedFlowId ? (flows || []).find(f => f.id === matchedFlowId) : undefined
  if (matchedFlow) {
    await startFlow(supabase, conversationRef, matchedFlow, makeWebsiteFlowSender(conversation.id))
    return
  }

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

  let draftReply: string
  let urgent: boolean
  let extractedFields: Record<string, string> | undefined
  // Checked before the AI call (not just before the debit below) so a
  // depleted wallet also skips the real Anthropic cost of a reply that was
  // never going to be billed -- see hasAiAgentBudget's own comment.
  const budgetDepleted = !(await hasAiAgentBudget(agent.user_id))
  // ИИ сейчас не ответит (кошелёк пуст; в обучении чат для сайта отвечает сам): на первое сообщение
  // клиент получает стартовый сценарий. Вопрос останется в истории неотвеченным, ИИ его увидит.
  if (isFirstMessage && (shouldQueueForReview('website', agent.status) || budgetDepleted) && await runStartFlow()) return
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
    // Каталог, доставка, ссылки на магазин и блок салона -- общим сборщиком
    // (replyContext.ts), тем же, что у тестового чата. Агент салона получает
    // bookingTool ВМЕСТО invoiceTool, никогда оба (generateAiReply принимает
    // только один инструмент за вызов).
    const replyContext = await buildAgentReplyContext(supabase, agent, { channel: 'website', withSalon: true })
    catalog = replyContext.catalog
    const salonInfo = replyContext.salonInfo

    const result = await generateAiReply({
      incomingText: params.text,
      fromUsername: 'посетитель сайта',
      source: 'dm',
      ...history,
      historyGapHours,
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
    console.error('ai-agent website widget: AI reply generation failed for', params.externalId, ':', err.message)
    // Модель не ответила на первый же вопрос: лучше кнопки сценария, чем тишина. Вопрос остаётся
    // в истории неотвеченным, модель ответит на него со следующим сообщением.
    if (isFirstMessage && await runStartFlow()) return
    // Агент салона не оставляет клиента с просьбой о записи в тишине: сценария нет, говорим как есть.
    if (agent.salon_site_id) await sendIntoConversation(supabase, conversationRef, modelDownReply(params.text))
    return
  }

  if (extractedFields && Object.keys(extractedFields).length > 0) {
    await mergeCollectedData(conversation.id, extractedFields)
  }

  // Чат для сайта отвечает сразу и в режиме «Сначала показывать ответы мне»
  // (решение основателя 1, 16.10.2026): посетитель ждёт ответа прямо сейчас,
  // черновик, одобренный через час, уже никто не прочтёт. Ветка с очередью
  // остаётся на случай, если правило в shouldQueueForReview поменяют.
  if (shouldQueueForReview('website', agent.status)) {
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

    if (inserted) {
      await notifyOwnerTelegram(supabase, agent.user_id, 'ai_review_draft', `У вас новый черновик ответа на проверке в AI-агенте: ${escapeHtml(AI_AGENT_REVIEW_URL)}`)
    }
    return
  }

  await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'outbound',
    text: draftReply,
    is_ai_generated: !budgetDepleted,
    status: 'sent',
    urgent,
    // These two channels deliver by row rather than by API call, so the photo
    // travels as a column and the client renders it.
    image_url: pickProductPhoto(draftReply, catalog),
  })
  // The canned budget-depleted reply is never billed -- there is nothing to
  // debit for a message the AI never actually generated.
  if (!budgetDepleted) {
    try {
      await debitAiAgentWallet(agent.user_id, AI_AGENT_CREDITS_PER_AI_REPLY, 'ИИ-ответ: Сайт')
    } catch (walletErr: any) {
      console.error('ai-agent website widget: wallet debit failed for user', agent.user_id, ':', walletErr.message)
    }
  }
}
