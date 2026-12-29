import { createClient } from '@supabase/supabase-js'
import { decryptAtRest } from '@/lib/kaspiPay/crypto'
import { getKey } from './connection'
import { replyToComment, sendDirectMessage, sendDirectImage, sendInstagramFlowStep, sendInstagramButtonTemplate, sendPrivateReply, InstagramApiError } from '@/lib/instagram'
import { parseTemplateReplyText, type ButtonTemplate } from '@/lib/instagramButtonTemplate'
import { fetchInstagramUserHandle } from '@/lib/instagramProfile'
import { sendTemplateReply } from './templateButtonReply'
import { pickProductPhoto } from './productPhoto'
import { generateAiReply } from '@/lib/instagramAiReply'
import { buildCollectFieldsToExtract } from './promptContext'
import { DIALOG_HISTORY_COLUMNS, resolveDialogHistory, type DialogHistory } from './dialogHistory'
import { isGreetingOnly } from './greeting'
import { buildAgentReplyContext } from './replyContext'
import { loadAgentCatalog } from './catalogContext'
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
import { findStopPhraseMatch, STOP_PHRASE_ACK_TEXT } from './stopPhrases'
import { triggerMatches } from '@/lib/triggerMatch'
import { PHOTO_PLACEHOLDER, UNSUPPORTED_MEDIA_REPLY_TEXT } from '@/lib/aiAgent/mediaLimits'
import { findFlowTriggerMatch, type FlowStep } from './flow'
import { startFlow, handleFlowButtonClick, insertFlowStepRow, FLOW_STALE_TEXT, type FlowStepSender } from './flowEngine'
import { agentCanReply, agentReplyState, storesInboundOnly } from './planGate'
import { handleInboundWithoutReply } from './lapsedInbound'
import {
  planCommentReply, runCommentCodeword, findCommentDefaultText, findSpecialTemplate, attachmentRuleFromRows,
  commentDefaultAllowed, COMMENT_DEFAULT_PER_AUTHOR_MS,
  SPECIAL_TRIGGERS, type TemplateRow, type AttachmentRule,
} from './instagramSpecialTemplates'
import { ownerHasCommentsScope } from './instagramScopes'
import { reminderConfigFromRows, replyHasTrackedLink, reminderToolOf, withTokenInReply, prepareReminderTracking, confirmReminderLinkSent } from './dmReminder'

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
)

export interface TenantConnection {
  connectionId: string
  agentId: string
  externalAccountId: string
  accessToken: string
}

// A 401 from Meta on an actual send means the stored token is dead
// (revoked, expired) -- per the design spec's "Обработка ошибок" section,
// this mirrors Kaspi Shop's own sessionExpired/markSessionExpired pattern:
// mark it in the DB so the settings page (Task 6) can show a reconnect
// banner, instead of silently retrying a token that will never work again.
// Any other error (network blip, malformed request, Meta outage) is left
// alone -- only a confirmed 401 means the token itself is the problem.
export async function markTokenExpiredIfUnauthorized(connectionId: string, err: unknown): Promise<void> {
  if (err instanceof InstagramApiError && err.status === 401) {
    await supabase.from('ai_agent_channel_connections').update({ status: 'token_expired' }).eq('id', connectionId)
  }
}

// Shared by every flow entry point below -- wraps this connection's own
// sendInstagramFlowStep with the same error-handling shape this file's
// other send call sites use.
function makeInstagramFlowSender(conn: TenantConnection, recipientId: string, conversationId: string): FlowStepSender {
  return async (step: FlowStep) => {
    try {
      await sendInstagramFlowStep(recipientId, step, { igUserId: conn.externalAccountId, accessToken: conn.accessToken })
    } catch (err: any) {
      console.error('ai-agent webhook: flow step send failed:', err.message)
      await markTokenExpiredIfUnauthorized(conn.connectionId, err)
      return false
    }
    // Шаг уже у клиента: сбой записи доставку не отменяет.
    await insertFlowStepRow(supabase, conversationId, step, [])
    return true
  }
}

// Looked up once per webhook entry (Task 8's POST handler calls this before
// its changes/messaging loop) -- null means this Instagram account isn't
// connected to any agent, which shouldn't happen for a real event but is
// handled as a defensive no-op rather than a crash.
export async function loadTenantConnection(externalAccountId: string): Promise<TenantConnection | null> {
  const { data } = await supabase
    .from('ai_agent_channel_connections')
    .select('id, agent_id, external_account_id, access_token_enc')
    .eq('channel', 'instagram')
    .eq('external_account_id', externalAccountId)
    .eq('status', 'active')
    .maybeSingle()
  if (!data) return null
  return {
    connectionId: data.id,
    agentId: data.agent_id,
    externalAccountId: data.external_account_id,
    accessToken: decryptAtRest(data.access_token_enc, getKey()).toString('utf8'),
  }
}

// Подключение Instagram по id агента -- для админ-маршрута «готовых вопросов»
// (там известен агент, а не id аккаунта из вебхука).
export async function loadTenantConnectionByAgentId(agentId: string): Promise<TenantConnection | null> {
  const { data } = await supabase
    .from('ai_agent_channel_connections')
    .select('id, agent_id, external_account_id, access_token_enc')
    .eq('channel', 'instagram')
    .eq('agent_id', agentId)
    .eq('status', 'active')
    .maybeSingle()
  if (!data) return null
  return {
    connectionId: data.id,
    agentId: data.agent_id,
    externalAccountId: data.external_account_id,
    accessToken: decryptAtRest(data.access_token_enc, getKey()).toString('utf8'),
  }
}

// Настройка агента «меню на вложение без текста» (особая строка @attachment,
// см. instagramSpecialTemplates.ts). Вызывается маршрутом вебхука только для
// сообщения с вложением и без текста. Ошибка чтения = «не настроено»: тогда
// маршрут ведёт себя ровно как раньше.
export async function loadAttachmentRule(agentId: string): Promise<AttachmentRule> {
  const { data, error } = await supabase
    .from('ai_agent_reply_templates')
    .select('id, trigger_words, reply_text, channel')
    .eq('agent_id', agentId)
    .or('channel.is.null,channel.eq.dm')
    .order('created_at', { ascending: true })
  if (error || !data) return { enabled: false, images: false, text: null }
  return attachmentRuleFromRows(data as TemplateRow[])
}

// Нажатие «готового вопроса» Instagram может прийти и как postback, и как
// обычное сообщение (в документации Meta в списке событий messages упомянут
// выбор Icebreaker). Строки журнала от postback имеют external_id «pb:...».
// Окно 20 секунд; без нажатий «готовых вопросов» таких строк нет и защита
// ничего не меняет.
const ICE_ECHO_WINDOW_MS = 20_000
async function isIceBreakerEcho(conversationId: string, params: { fromPostback?: boolean; loggedText?: string; incomingText: string }): Promise<boolean> {
  const since = new Date(Date.now() - ICE_ECHO_WINDOW_MS).toISOString()
  if (params.fromPostback) {
    const texts = Array.from(new Set([params.loggedText, params.incomingText].filter((t): t is string => !!t)))
    const { data } = await supabase.from('ai_agent_messages').select('id')
      .eq('conversation_id', conversationId).eq('direction', 'inbound')
      .in('text', texts).not('external_id', 'like', 'pb:%').gte('created_at', since).limit(1)
    return !!(data && data.length > 0)
  }
  const { data } = await supabase.from('ai_agent_messages').select('id')
    .eq('conversation_id', conversationId).eq('direction', 'inbound')
    .eq('text', params.incomingText).like('external_id', 'pb:%').gte('created_at', since).limit(1)
  return !!(data && data.length > 0)
}

// Можно ли сейчас публично ответить меню @comment_default: не ответ в ветке,
// есть буквы/цифры, нет недавнего такого же ответа этому автору и не выбран
// часовой лимит аккаунта. Ошибка чтения журнала = «нельзя» (лучше промолчать,
// чем повторять одинаковый публичный текст).
async function commentDefaultAllowedNow(agentId: string, defaultText: string, params: { isReply?: boolean; incomingText: string; fromUsername: string }): Promise<boolean> {
  if (params.isReply) return false
  const since = new Date(Date.now() - COMMENT_DEFAULT_PER_AUTHOR_MS).toISOString()
  const { data, error } = await supabase
    .from('ai_agent_messages')
    .select('created_at, ai_agent_conversations!inner(agent_id, customer_handle)')
    .eq('direction', 'outbound')
    .eq('text', defaultText)
    .eq('ai_agent_conversations.agent_id', agentId)
    .gte('created_at', since)
    .limit(100)
  if (error) return false
  const recent = (data || []).map((r: any) => ({
    handle: (Array.isArray(r.ai_agent_conversations) ? r.ai_agent_conversations[0] : r.ai_agent_conversations)?.customer_handle ?? null,
    createdAt: r.created_at as string,
  }))
  return commentDefaultAllowed({ isReply: false, text: params.incomingText, handle: params.fromUsername, recent })
}

// В вебхуке личного сообщения вместо имени приходит числовой id отправителя: в «Диалогах» клиент был
// числом (аудит 02.11.2026). Узнаём username через Graph API один раз на диалог: уже узнанное имя в
// строке диалога не перезатирается, а при сбое остаётся id, как и раньше. Только для личных сообщений.
async function resolveDmHandle(conn: TenantConnection, params: { source: string; fromUsername: string; replyTarget: string }): Promise<string> {
  if (params.source !== 'dm' || params.fromUsername !== params.replyTarget) return params.fromUsername
  try {
    const { data: existing } = await supabase
      .from('ai_agent_conversations')
      .select('customer_handle')
      .eq('agent_id', conn.agentId)
      .eq('channel', 'instagram')
      .eq('external_thread_id', params.replyTarget)
      .maybeSingle()
    const current = existing?.customer_handle
    if (typeof current === 'string' && current && current !== params.replyTarget) return current
    return (await fetchInstagramUserHandle(params.replyTarget, conn.accessToken)) ?? params.fromUsername
  } catch {
    return params.fromUsername
  }
}

interface TenantIncomingParams {
  source: 'comment' | 'dm'
  externalId: string
  fromUsername: string
  incomingText: string
  replyTarget: string
  // Present only for an image DM -- template matching is skipped and this
  // is passed straight to generateAiReply's `image` param instead. Never
  // set for source: 'comment' (a comment can't carry an attachment from the
  // commenter).
  media?: { kind: 'image'; base64: string; mediaType: string }
  // Что писать в журнал входящих, если оно отличается от текста для конвейера
  // (нажатие «готового вопроса»: в журнале подпись кнопки, в конвейер идёт
  // payload-слово).
  loggedText?: string
  // DM только с вложением, без текста (пересланный рилс/пост/сторис, share,
  // видео, файл; фото -- только если в строке @attachment есть
  // @attachment_image). Отвечает меню из строки @attachment агента.
  attachmentOnly?: boolean
  // source: 'comment' -- комментарий является ответом в ветке под чужим
  // комментарием (value.parent_id). Публичное меню @comment_default на такие
  // не отправляется.
  isReply?: boolean
  // Нажатие «готового вопроса» (вебхук messaging_postbacks): защита от двойного
  // ответа, если Meta пришлёт ещё и обычное сообщение.
  fromPostback?: boolean
}

export async function handleTenantIncoming(conn: TenantConnection, params: TenantIncomingParams): Promise<void> {
  // Dedup first, same principle as the single-tenant path's external_id
  // unique constraint -- Meta can redeliver the same event.
  const { data: existingMsg } = await supabase
    .from('ai_agent_messages')
    .select('id')
    .eq('external_id', params.externalId)
    .maybeSingle()
  if (existingMsg) return

  const { data: agent } = await supabase.from('ai_agents').select('*').eq('id', conn.agentId).single()
  if (!agent) return

  // Owner paused this agent (is_enabled toggle, Контроль tab) -- drop the
  // event entirely: no conversation row, no logged message, no reply, no
  // debit. Same rule and placement as the Telegram tenant path
  // (telegramWebhookHandler.ts).
  // Решение 3 (16.10.2026): и тариф владельца -- кончился Про, бот молчит и
  // не списывает, ничего не меняя в базе (см. planGate.ts). Но входящее
  // сохраняется, чтобы после продления владелец увидел этих клиентов (A2):
  // без ответа, сценариев и списаний (lapsedInbound.ts).
  const replyState = await agentReplyState(supabase, agent)
  if (replyState === 'paused') return
  if (storesInboundOnly(replyState)) {
    await handleInboundWithoutReply(supabase, replyState, agent, {
      agentId: conn.agentId, channel: 'instagram', externalThreadId: params.replyTarget,
      // Тот же разбор имени, что и ниже: иначе путь «Про кончился / бот на паузе» перезаписал бы
      // уже узнанное имя обратно числовым id.
      customerHandle: await resolveDmHandle(conn, params), text: params.loggedText ?? params.incomingText, externalId: params.externalId,
      source: params.source,
    })
    return
  }

  // Срок обучения проверяется здесь, на входящем сообщении (см. trainingExit.ts):
  // вышедший по сроку агент отвечает клиенту сам уже на этом сообщении.
  if (await exitTrainingIfDue(supabase, agent)) agent.status = 'active'

  // Find or create the conversation thread for this sender.
  const customerHandle = await resolveDmHandle(conn, params)
  const { data: conversation } = await supabase
    .from('ai_agent_conversations')
    .upsert({
      agent_id: conn.agentId,
      channel: 'instagram',
      external_thread_id: params.replyTarget,
      customer_handle: customerHandle,
      // Persisted rather than left as a runtime-only parameter. Without it the
      // review queue had to assume every Instagram thread was a DM, so
      // approving a comment draft sent a direct message to a comment id and
      // failed; and the owner could not tell a public comment from a private
      // message when reading Переписка.
      source: params.source,
    }, { onConflict: 'agent_id,channel,external_thread_id', ignoreDuplicates: false })
    .select('id, paused_for_human')
    .single()
  if (!conversation) return

  if (params.source === 'dm' && await isIceBreakerEcho(conversation.id, params)) return

  // Instagram has no /start-equivalent command -- a DM start-flow fires on
  // the customer's very first-ever message instead. Comments never trigger
  // this (no interactive-button mechanism exists for a comment reply).
  // Conditional claim (same idiom as the paused_for_human claim below): a
  // plain "count prior messages" check isn't atomic against two genuinely
  // distinct messages from a fast-typing new customer both landing before
  // either one's own insert completes, which could double-fire the start
  // flow. Only the request that actually flips false->true proceeds.
  let isFirstMessage = false
  if (params.source === 'dm') {
    const { data: startClaim } = await supabase.from('ai_agent_conversations')
      .update({ start_flow_triggered: true }).eq('id', conversation.id).eq('start_flow_triggered', false).select('id')
    isFirstMessage = !!(startClaim && startClaim.length > 0)
  }

  // Log the inbound message. If two concurrent deliveries of the same event
  // both pass the SELECT-based dedup check above, the unique index on
  // external_id (ai_agent_messages_external_id_idx) catches the race here --
  // a 23505 means another call already claimed this externalId, so stop
  // processing this duplicate exactly like the dedup SELECT catching it
  // would have.
  const { error: insertError } = await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'inbound',
    text: params.loggedText ?? params.incomingText,
    external_id: params.externalId,
  })
  if (insertError) {
    if (insertError.code !== '23505') {
      console.error('ai-agent webhook: failed to log inbound message for', params.externalId, ':', insertError.message)
    }
    return
  }

  // Диалог ведёт человек: бот молчит целиком, стартовый сценарий тоже. Проверка стоит до него: диалог
  // мог достаться человеку раньше, чем сценарий успел сработать (Про кончался, отвечал сам владелец).
  // Applies to BOTH comment and dm sources -- unlike the invoice tool, a
  // stop-phrase request is legitimate under a public comment too.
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
      { id: conversation.id, agent_id: conn.agentId, channel: 'instagram', external_thread_id: params.replyTarget },
      startFlowRow,
      makeInstagramFlowSender(conn, params.replyTarget, conversation.id),
    )
    return true
  }

  // Стартовый сценарий только на пустое приветствие: если клиент сразу спросил, сообщение идёт
  // обычным путём ниже и на него отвечает ИИ (greeting.ts).
  // Голосовое приходит сюда расшифровкой и судится по тексту. Фото с подписью отдаём ИИ, фото без
  // подписи и вложение без текста запускают сценарий, как и раньше.
  const nothingAsked = params.attachmentOnly
    || (params.media ? params.incomingText === PHOTO_PLACEHOLDER : isGreetingOnly(params.incomingText))
  if (isFirstMessage && nothingAsked && await runStartFlow()) return

  if (findStopPhraseMatch(params.incomingText, Array.isArray(agent.stop_phrases) ? agent.stop_phrases : [])) {
    // Conditional claim -- see telegramWebhookHandler.ts's identical block for rationale.
    const { data: claimed } = await supabase.from('ai_agent_conversations')
      .update({ paused_for_human: true }).eq('id', conversation.id).eq('paused_for_human', false).select('id')
    if (!claimed || claimed.length === 0) return
    const ackText = STOP_PHRASE_ACK_TEXT
    try {
      if (params.source === 'comment') {
        await replyToComment(params.replyTarget, ackText, { accessToken: conn.accessToken })
      } else {
        await sendDirectMessage(params.replyTarget, ackText, { igUserId: conn.externalAccountId, accessToken: conn.accessToken })
      }
      await supabase.from('ai_agent_messages').insert({
        conversation_id: conversation.id,
        direction: 'outbound',
        text: ackText,
        is_ai_generated: false,
        status: 'sent',
      })
    } catch (err: any) {
      console.error('ai-agent webhook: stop-phrase ack send failed for', params.externalId, ':', err.message)
      await markTokenExpiredIfUnauthorized(conn.connectionId, err)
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
  // reasoning as the WhatsApp/Telegram tenant paths. Same channel-scoping
  // rule as instagram_reply_templates otherwise.
  //
  // Для комментария шаблоны ВСЕХ каналов читаются одним запросом: те же
  // `channel is null / comment` идут в обычное сопоставление (результат тот
  // же, что давал фильтр .or(...)), а DM-шаблоны нужны только режиму «кодовое
  // слово в комментарии» (строка @comment_ack, см. instagramSpecialTemplates.ts).
  // Без особых строк у агента поведение прежнее.
  let match: { id: string; reply_text: string; button: ButtonTemplate | null; cardOnTyped: boolean } | null = null
  let templates: TemplateRow[] = []
  let allTemplates: TemplateRow[] = []
  if (!params.media) {
    if (params.source === 'comment') {
      const { data: rows } = await supabase
        .from('ai_agent_reply_templates')
        .select('id, trigger_words, reply_text, channel')
        .eq('agent_id', conn.agentId)
        .order('created_at', { ascending: true })
      allTemplates = (rows || []) as TemplateRow[]
      templates = allTemplates.filter(t => t.channel == null || t.channel === 'comment')
    } else {
      const { data: rows } = await supabase
        .from('ai_agent_reply_templates')
        .select('id, trigger_words, reply_text, channel')
        .eq('agent_id', conn.agentId)
        .or(`channel.is.null,channel.eq.${params.source}`)
        .order('created_at', { ascending: true })
      templates = (rows || []) as TemplateRow[]
    }

    // Вложение без текста: меню слов вместо «не умею» (строка @attachment).
    if (params.attachmentOnly) {
      const menu = findSpecialTemplate(templates, SPECIAL_TRIGGERS.attachment)
      // Служебный блок @@button (если его вписали и сюда) клиенту не показываем.
      const menuText = (menu ? parseTemplateReplyText(menu.reply_text ?? '').plainText.trim() : '') || UNSUPPORTED_MEDIA_REPLY_TEXT
      try {
        await sendDirectMessage(params.replyTarget, menuText, { igUserId: conn.externalAccountId, accessToken: conn.accessToken })
        await supabase.from('ai_agent_messages').insert({
          conversation_id: conversation.id, direction: 'outbound', text: menuText, is_ai_generated: false, status: 'sent',
        })
      } catch (err: any) {
        console.error('ai-agent webhook: attachment menu send failed for', params.externalId, ':', err.message)
        await markTokenExpiredIfUnauthorized(conn.connectionId, err)
      }
      return
    }

    // Кодовое слово в комментарии: ссылка в директ (Private Reply) + короткий
    // публичный ответ. Только если у агента есть строка @comment_ack.
    if (params.source === 'comment') {
      let plan = planCommentReply(allTemplates, params.incomingText)
      // Private Reply требует права manage_comments, а оно выдаётся только
      // подключениям владельцев-админов (instagramScopes.ts). У остальных режим
      // не включается: комментарий идёт обычным путём, как до @comment_ack.
      if (plan.kind === 'codeword') {
        const { data: ownerProfile } = await supabase.from('profiles').select('is_admin').eq('id', agent.user_id).maybeSingle()
        if (!ownerHasCommentsScope(!!ownerProfile?.is_admin)) plan = { kind: 'none' }
      }
      if (plan.kind === 'codeword') {
        const fallbackDefault = findCommentDefaultText(allTemplates)
        const fallbackOk = fallbackDefault ? await commentDefaultAllowedNow(conn.agentId, fallbackDefault, params) : false
        await runCommentCodeword(plan, {
          sendPrivate: text => sendPrivateReply(params.replyTarget, text, { igUserId: conn.externalAccountId, accessToken: conn.accessToken }),
          replyPublic: text => replyToComment(params.replyTarget, text, { accessToken: conn.accessToken }),
          logOutbound: async (text, kind) => {
            await supabase.from('ai_agent_messages').insert({
              conversation_id: conversation.id,
              direction: 'outbound',
              text: kind === 'private' ? `[в личные сообщения] ${text}` : text,
              is_ai_generated: false,
              status: 'sent',
            })
          },
          onError: async (stage, err: any) => {
            console.error(`ai-agent webhook: comment codeword ${stage} reply failed for`, params.externalId, ':', err?.message || err)
            await markTokenExpiredIfUnauthorized(conn.connectionId, err)
          },
          fallbackPublicText: fallbackOk ? fallbackDefault : null,
        })
        return
      }
    }

    match = findTemplateMatch(params.incomingText, templates)
  }

  if (match) {
    // Напоминание через ~2 часа (dmReminder.ts), ВЫКЛЮЧЕНО по умолчанию: работает, только
    // если у агента есть строка @reminder, и только для директа с отслеживаемой ссылкой
    // (КОНТРАГЕНТ). Диалогу выдаётся случайный токен, он дописывается к ссылке (текст и
    // кнопка) как utm_content. Любой сбой трекинга -- ответ уходит как раньше, без токена.
    let reminderToken: string | null = null
    if (params.source === 'dm' && reminderConfigFromRows(templates).enabled && replyHasTrackedLink(match)) {
      reminderToken = await prepareReminderTracking(supabase, { agentId: conn.agentId, conversationId: conversation.id, tool: reminderToolOf(match) })
      if (reminderToken) match = withTokenInReply(match, reminderToken)
    }
    try {
      // Журнал: у карточки с кнопкой -- читаемый текст (заголовок, подзаголовок,
      // ссылка), у обычного ответа -- сам текст.
      let loggedText = match.reply_text
      if (params.source === 'comment') {
        // Публичный ответ -- всегда обычный текст (match.reply_text уже без
        // служебного блока @@button), карточек в комментариях нет.
        await replyToComment(params.replyTarget, match.reply_text, { accessToken: conn.accessToken })
      } else {
        // Директ: и слово текстом, и нажатие «готового вопроса» (ice breaker) идут
        // сюда одним конвейером. Строка с @@button уходит карточкой с кнопкой, а
        // при отказе Meta -- тем же обычным текстом (templateButtonReply.ts).
        const creds = { igUserId: conn.externalAccountId, accessToken: conn.accessToken }
        // Карточка -- только на нажатие ice breaker (fromPostback): на десктопе
        // Instagram она не поддержана и запасной текст не включился бы.
        const sent = await sendTemplateReply(match, {
          sendButton: b => sendInstagramButtonTemplate(params.replyTarget, b, creds),
          sendText: t => sendDirectMessage(params.replyTarget, t, creds),
          onButtonFailed: async err => {
            console.error('ai-agent webhook: button template send failed, falling back to text for', params.externalId, ':', (err as any)?.message || err)
            await markTokenExpiredIfUnauthorized(conn.connectionId, err)
          },
        }, !!params.fromPostback)
        loggedText = sent.loggedText
        // Ответ со ссылкой ушёл: с этого момента идёт отсчёт 2 часов до напоминания.
        if (reminderToken) await confirmReminderLinkSent(supabase, conversation.id)
      }
      await supabase.from('ai_agent_messages').insert({
        conversation_id: conversation.id,
        direction: 'outbound',
        text: loggedText,
        is_ai_generated: false,
        status: 'sent',
      })
    } catch (err: any) {
      console.error('ai-agent webhook: template reply send failed for', params.externalId, ':', err.message)
      await markTokenExpiredIfUnauthorized(conn.connectionId, err)
    }
    return
  }

  // Прочий комментарий: настроенный шаблон-меню вместо свободного ИИ-ответа
  // (строка @comment_default). Без неё -- ИИ, как раньше.
  if (params.source === 'comment') {
    const defaultText = findCommentDefaultText(allTemplates)
    if (defaultText) {
      // Агент включил меню вместо ИИ: если защита от спама (см.
      // commentDefaultAllowed) запрещает ответ, молчим, а не зовём платный ИИ.
      if (!(await commentDefaultAllowedNow(conn.agentId, defaultText, params))) return
      try {
        await replyToComment(params.replyTarget, defaultText, { accessToken: conn.accessToken })
        await supabase.from('ai_agent_messages').insert({
          conversation_id: conversation.id, direction: 'outbound', text: defaultText, is_ai_generated: false, status: 'sent',
        })
      } catch (err: any) {
        console.error('ai-agent webhook: default comment reply failed for', params.externalId, ':', err.message)
        await markTokenExpiredIfUnauthorized(conn.connectionId, err)
      }
      return
    }
  }

  // No template -- check whether a flow's trigger words match before
  // falling to paid AI. DM only -- a comment has no interactive-button
  // mechanism to run a flow through. Flows are free, like templates.
  if (!params.media && params.source === 'dm') {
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
        { id: conversation.id, agent_id: conn.agentId, channel: 'instagram', external_thread_id: params.replyTarget },
        matchedFlow,
        makeInstagramFlowSender(conn, params.replyTarget, conversation.id),
      )
      return
    }
  }

  // For DMs, pull prior exchanges with this same conversation so the model
  // doesn't re-greet someone mid-conversation -- mirrors the legacy bot's
  // own history fetch (instagram/webhook/route.ts's handleIncoming), just
  // reshaped for this schema: ai_agent_messages stores one row per
  // inbound/outbound message rather than one row per exchange, so rows are
  // paired up in dialogHistory.ts, shared with the other channels.
  let history: DialogHistory = {}
  let historyGapHours: number | null = null
  if (params.source === 'dm') {
    const { data: newestRows } = await supabase
      .from('ai_agent_messages')
      .select(DIALOG_HISTORY_COLUMNS)
      .eq('conversation_id', conversation.id)
      .order('created_at', { ascending: false })
      .limit(20)
    // Последние двадцать строк, а не первые: иначе в длинном диалоге модель помнила бы только его
    // начало и не видела свежий вопрос без ответа.
    const historyRows = (newestRows || []).slice().reverse()
    // historyRows' own last element is THIS turn's just-inserted inbound row
    // (see the comment above) -- the one before it is the most recent PRIOR
    // message, which is what decides whether a "с возвращением" greeting
    // reads as natural (see instagramAiReply.ts's REGREET_GAP_HOURS).
    if (historyRows.length >= 2) {
      historyGapHours = (Date.now() - new Date(historyRows[historyRows.length - 2].created_at).getTime()) / 3_600_000
    }
    // Depth is owner-configurable per agent (Контроль / "Глубина памяти
    // диалога", ai_agents.history_pairs, default 5) -- more pairs = better
    // context but a costlier prompt on every reply.
    const historyPairs = typeof agent.history_pairs === 'number' && agent.history_pairs >= 1 ? agent.history_pairs : 5
    history = await resolveDialogHistory(supabase, conn.agentId, historyRows, { maxPairs: historyPairs, currentExternalId: params.externalId })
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

  // No template -- generate an AI reply.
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
    // Phase 3: real catalog prices in context + the invoice tool. The
    // tool is DM-only -- a public comment thread is no place to collect
    // a phone number or drop a personal invoice link.
    // Каталог, доставка, ссылки на магазин и блок салона -- общим сборщиком
    // (replyContext.ts), тем же, что у тестового чата. Агент салона получает
    // bookingTool ВМЕСТО invoiceTool, никогда оба (generateAiReply принимает
    // только один инструмент за вызов).
    const replyContext = await buildAgentReplyContext(supabase, agent, { withSalon: params.source === 'dm' })
    catalog = replyContext.catalog
    const salonInfo = replyContext.salonInfo

    const result = await generateAiReply({
      incomingText: params.incomingText,
      fromUsername: params.fromUsername,
      source: params.source,
      ...history,
      historyGapHours,
      image: params.media?.kind === 'image' ? { base64: params.media.base64, mediaType: params.media.mediaType } : undefined,
      businessContextLine: replyContext.businessContextLine,
      collectFieldsToExtract: buildCollectFieldsToExtract(Array.isArray(agent.collect_fields) ? agent.collect_fields : undefined),
      ...(params.source === 'dm'
        ? (salonInfo
            ? { bookingTool: buildBookingToolExecutor(supabase, { id: agent.id }, conversation.id, salonInfo) }
            : { invoiceTool: buildInvoiceToolExecutor(supabase, { id: agent.id, status: agent.status }, conversation.id) })
        : {}),
      ...(agent.salon_site_id && !salonInfo ? { noBookingPromises: true, ...(params.source === 'dm' ? { bookingFacts: () => loadBookingFacts(supabase, conversation.id) } : {}) } : {}),
    })
    draftReply = result.replyText
    urgent = result.urgent
    extractedFields = result.extractedFields
  } catch (err: any) {
    console.error('ai-agent webhook: AI reply generation failed for', params.externalId, ':', err.message)
    if (params.media) {
      // The inbound row is already claimed (dedup'd), so a platform
      // redelivery will never retry this -- without a fallback here, a
      // failed AI call on a photo would silently swallow the customer's
      // message forever, which is exactly the failure this feature exists
      // to eliminate. Plain text/voice messages past the first one keep the
      // pre-existing silent-return behavior; that's out of scope for this fix. A photo
      // is always source: 'dm' (see TenantIncomingParams.media), never
      // 'comment', so sendDirectMessage is always the right send here.
      await sendDirectMessage(params.replyTarget, UNSUPPORTED_MEDIA_REPLY_TEXT, { igUserId: conn.externalAccountId, accessToken: conn.accessToken }).catch(() => {})
      return
    }
    // Модель не ответила на первый же вопрос: лучше кнопки сценария, чем тишина. Вопрос остаётся
    // в истории неотвеченным, модель ответит на него со следующим сообщением.
    if (isFirstMessage && await runStartFlow()) return
    // Агент салона не оставляет клиента с просьбой о записи в тишине: сценария нет, говорим как есть.
    // В обучении без ведома владельца клиенту не уходит ничего.
    if (agent.salon_site_id && agent.status !== 'training' && params.source === 'dm') await sendIntoConversation(supabase, { id: conversation.id, agent_id: conn.agentId, channel: 'instagram', external_thread_id: params.replyTarget }, modelDownReply(params.incomingText))
    return
  }

  // Persist whatever the model could confidently read off this turn (and
  // prior turns, via conversationHistory) into collected_data --
  // deliberately unconditional on training vs active mode below: a paused
  // review-queue draft still means the customer said something worth
  // capturing (Task spec: "extraction isn't gated on send status, only on
  // having generated a reply at all"). Best-effort (see mergeCollectedData) --
  // a failure here must never block the reply handling that follows.
  if (extractedFields && Object.keys(extractedFields).length > 0) {
    await mergeCollectedData(conversation.id, extractedFields)
  }

  if (agent.status === 'training') {
    const { data: inserted } = await supabase.from('ai_agent_messages').insert({
      conversation_id: conversation.id,
      direction: 'outbound',
      text: draftReply,
      is_ai_generated: !budgetDepleted,
      status: 'pending_review',
      urgent,
    }).select('id').single()

    // In-app inbox entry -- unconditional (unlike the Telegram nudge below,
    // this doesn't depend on the user having opted into anything, it's the
    // baseline in-product notification). Best-effort, same reasoning as
    // every other notification call here.
    if (inserted) {
      await createNotification(agent.user_id, 'Новый черновик ответа на проверке', draftReply.slice(0, 120), '/ai-agent/review')
    }

    // Best-effort Telegram nudge (notifyOwnerTelegram never throws), so a failure can
    // never block or abort the rest of this webhook delivery.
    if (inserted) {
      await notifyOwnerTelegram(supabase, agent.user_id, 'ai_review_draft', `У вас новый черновик ответа на проверке в AI-агенте: ${escapeHtml(AI_AGENT_REVIEW_URL)}`)
    }
    return
  }

  // Agent is active -- send immediately.
  try {
    if (params.source === 'comment') {
      // A comment reply is text-only on Instagram's side, and a public thread
      // is the wrong place for a product photo anyway.
      await replyToComment(params.replyTarget, draftReply, { accessToken: conn.accessToken })
    } else {
      await sendDirectMessage(params.replyTarget, draftReply, { igUserId: conn.externalAccountId, accessToken: conn.accessToken })
      // Photo second, and only if the reply actually named one product that
      // has one. Failing to attach it must not lose the answer that already
      // went out, so this never throws into the caller.
      const photo = pickProductPhoto(draftReply, catalog)
      if (photo) {
        await sendDirectImage(params.replyTarget, photo, { igUserId: conn.externalAccountId, accessToken: conn.accessToken })
          .catch((err: any) => console.error('ai-agent webhook: product photo send failed:', err?.message || err))
      }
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
        await debitAiAgentWallet(agent.user_id, AI_AGENT_CREDITS_PER_AI_REPLY, `ИИ-ответ: ${params.source === 'comment' ? 'комментарий' : 'DM'}`)
      } catch (walletErr: any) {
        console.error('ai-agent webhook: wallet debit failed for user', agent.user_id, ':', walletErr.message)
      }
    }
  } catch (err: any) {
    console.error('ai-agent webhook: AI reply send failed for', params.externalId, ':', err.message)
    await markTokenExpiredIfUnauthorized(conn.connectionId, err)
  }
}

// Read-modify-write merge of newly extracted customer fields into
// ai_agent_conversations.collected_data (jsonb). Deliberately
// non-overwriting: an ALREADY-captured field wins over a new extraction for
// the same key, so a confidently-captured phone number on turn 3 can't be
// erased by an ambiguous turn 7 (spec: "once a field is captured, don't let
// a later ambiguous turn erase it"). Also mirrors a `name`/`phone` key into
// the legacy collected_name/collected_phone columns on the SAME update, for
// backward compatibility with any future reader of those columns --
// collected_data remains the real source of truth going forward.
// Channel-agnostic (same table/columns regardless of Instagram/Telegram/
// WhatsApp), so this lives here once and is imported by the Telegram/
// WhatsApp tenant pipelines -- same sharing pattern as findTemplateMatch
// just below, which those two files already import from this one. Only the
// three handleXIncoming pipeline skeletons themselves stay deliberately
// parallel/duplicated, not small channel-agnostic pieces like this.
// Best-effort: logs and swallows its own DB errors so a merge failure can
// never block the reply already generated by the caller.
export async function mergeCollectedData(conversationId: string, extractedFields: Record<string, string>): Promise<void> {
  if (!extractedFields || Object.keys(extractedFields).length === 0) return

  const { data: existing, error: fetchError } = await supabase
    .from('ai_agent_conversations')
    .select('collected_data')
    .eq('id', conversationId)
    .maybeSingle()
  if (fetchError) {
    console.error('ai-agent: failed to load collected_data for conversation', conversationId, ':', fetchError.message)
    return
  }

  const current = (existing?.collected_data && typeof existing.collected_data === 'object' && !Array.isArray(existing.collected_data))
    ? existing.collected_data as Record<string, string>
    : {}
  // current spread LAST -- an already-stored value for a key wins over a
  // freshly extracted one, never the other way round.
  const merged: Record<string, string> = { ...extractedFields, ...current }

  const update: Record<string, unknown> = { collected_data: merged }
  if (typeof merged.name === 'string' && merged.name) update.collected_name = merged.name
  if (typeof merged.phone === 'string' && merged.phone) update.collected_phone = merged.phone

  const { error: updateError } = await supabase.from('ai_agent_conversations').update(update).eq('id', conversationId)
  if (updateError) {
    console.error('ai-agent: failed to merge collected_data for conversation', conversationId, ':', updateError.message)
  }
}

// Same matching as this codebase's existing findMatchingTemplate
// (src/lib/instagramReplyMatch.ts) -- deliberately not reused directly since
// that function is typed against instagram_reply_templates's row shape; this
// is the same algorithm against ai_agent_reply_templates's identical
// trigger_words/reply_text shape. The per-trigger rule itself (substring;
// short triggers up to 3 chars -- only at a word start) lives in ONE place,
// src/lib/triggerMatch.ts, shared by both matchers and findFlowTriggerMatch,
// so change it there, not here. Exported (2026-08-20) so the Telegram tenant
// path (telegramWebhookHandler.ts) matches templates with the exact same rule.
//
// reply_text в результате -- ВСЕГДА обычный текст без служебного блока @@button
// (instagramButtonTemplate.ts), поэтому Telegram/WhatsApp/сайт/комментарии, не
// знающие про карточки, никогда не покажут клиенту разметку; карточка (если
// строка ею помечена и корректна) лежит в button, её отправляет только директ
// Instagram. У строки без блока reply_text не меняется ни на символ.
export function findTemplateMatch(text: string, templates: { id: string; trigger_words: string[]; reply_text: string }[]): { id: string; reply_text: string; button: ButtonTemplate | null; cardOnTyped: boolean } | null {
  const lower = text.toLowerCase()
  for (const t of templates) {
    if (t.trigger_words.some(w => triggerMatches(lower, w))) {
      const parsed = parseTemplateReplyText(t.reply_text)
      return { id: t.id, reply_text: parsed.plainText, button: parsed.button, cardOnTyped: parsed.cardOnTyped }
    }
  }
  return null
}

// The agent's configurable stop-phrase list (ai_agents.stop_phrases).
// Checked BEFORE template/flow matching in every tenant handler -- a
// customer asking for a human must never accidentally match a template or
// flow trigger word first. Unlike templates/flows this is a word-start match
// with a short inflection ending (see stopPhrases.ts): «оператор» catches
// «оператором»/«операторға», while counting people («4 человека»,
// «количество человек») never fires «человек» -- a match pauses the bot for
// that customer until the owner releases it. Re-exported here so every
// existing import keeps working.
export { findStopPhraseMatch, STOP_PHRASE_ACK_TEXT }

interface InstagramFlowClickParams {
  externalId: string
  replyTarget: string
  clickedPayload: string
}

// Handles a quick-reply tap -- the Instagram twin of
// telegramWebhookHandler.ts's handleTelegramFlowCallback, minus the
// spinner-clear step Telegram has and Instagram doesn't. DM only, same
// restriction as everywhere else flows touch this channel.
export async function handleInstagramFlowButtonClick(conn: TenantConnection, params: InstagramFlowClickParams): Promise<void> {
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
    .eq('channel', 'instagram')
    .eq('external_thread_id', params.replyTarget)
    .maybeSingle()
  if (!conversation) return

  const { error: insertError } = await supabase.from('ai_agent_messages').insert({
    conversation_id: conversation.id,
    direction: 'inbound',
    text: `[кнопка] ${params.clickedPayload}`,
    external_id: params.externalId,
  })
  if (insertError && insertError.code !== '23505') {
    console.error('ai-agent webhook: failed to log flow button click for', params.externalId, ':', insertError.message)
  }

  if (conversation.paused_for_human) return

  const conversationRef = { id: conversation.id, agent_id: conn.agentId, channel: 'instagram', external_thread_id: params.replyTarget }
  const result = await handleFlowButtonClick(supabase, conversationRef, params.clickedPayload, makeInstagramFlowSender(conn, params.replyTarget, conversation.id))
  if (result.outcome === 'stale') {
    await sendDirectMessage(params.replyTarget, FLOW_STALE_TEXT, { igUserId: conn.externalAccountId, accessToken: conn.accessToken }).catch((err: any) => {
      console.error('ai-agent webhook: stale-click reply failed:', err.message)
    })
  }
}
