import Anthropic from '@anthropic-ai/sdk'
import { promisesInvoice } from './aiAgent/invoiceDrafts'
import { promisesBooking } from './aiAgent/bookingDrafts'
import { exchangePromptText, historyPromptNotes, quotable, unansweredPromptBlock, type DialogExchange, type UnansweredEntry } from './aiAgent/dialogHistory'

// Phase 3 «счёт из чата»: the one tool the multi-tenant agent pipelines
// may enable (see the invoiceTool param below). Schema mirrors
// invoiceDrafts.ts's validateDraftInput expectations (snake_case
// unit_price on the wire); the executor re-validates everything -- this
// schema is guidance for the model, not a trust boundary.
const INVOICE_TOOL_DEF: Anthropic.Tool = {
  name: 'create_invoice_draft',
  description: 'Создать счёт на оплату для клиента, когда он ЯВНО согласился купить и известны конкретные позиции. Цены бери ТОЛЬКО из каталога в контексте. Если клиент называет свою цену — не соглашайся, скажи что уточнишь у продавца.',
  input_schema: {
    type: 'object' as const,
    properties: {
      items: {
        type: 'array',
        description: 'Позиции счёта',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string', description: 'Название товара/услуги' },
            qty: { type: 'integer', minimum: 1, description: 'Количество' },
            unit_price: { type: 'number', description: 'Цена за единицу в тенге' },
          },
          required: ['name', 'qty', 'unit_price'],
        },
      },
      customer_name: { type: 'string', description: 'Имя клиента, если известно из диалога' },
      customer_phone: { type: 'string', description: 'Телефон клиента, если известен из диалога' },
    },
    required: ['items'],
  },
}

// Salon booking planner (smooth-wishing-pumpkin.md): the one tool a
// salon-linked agent (ai_agents.salon_site_id set) may enable, mirroring
// INVOICE_TOOL_DEF's shape. Schema matches bookingDrafts.ts's
// validateBookingInput expectations -- the executor re-validates
// everything, this schema is guidance for the model, not a trust boundary.
const BOOKING_TOOL_DEF: Anthropic.Tool = {
  name: 'create_booking_draft',
  description: 'Предложить запись клиента на услугу, когда он назвал конкретную услугу и удобные дату/время. Это ВСЕГДА только черновик на подтверждение владельцем салона, никогда не окончательная бронь -- вызывай инструмент, как только известны услуга и дата/время.',
  input_schema: {
    type: 'object' as const,
    properties: {
      service_name: { type: 'string', description: 'Название услуги из списка услуг салона в контексте' },
      master_name: { type: 'string', description: 'Имя мастера, если клиент его назвал или предпочёл; необязательно' },
      requested_date: { type: 'string', description: 'Дата в формате YYYY-MM-DD' },
      requested_time: { type: 'string', description: 'Время в формате HH:MM (24-часовой формат)' },
      customer_name: { type: 'string', description: 'Имя клиента, если известно из диалога' },
      customer_phone: { type: 'string', description: 'Телефон клиента, если известен из диалога' },
      notes: { type: 'string', description: 'Любые дополнительные пожелания клиента' },
    },
    required: ['service_name', 'requested_date', 'requested_time'],
  },
}

// No test file: this is a live network call to a paid API, matching this
// codebase's existing convention (e.g. sendTelegramNotification in
// telegramNotify.ts is likewise untested — only pure logic like
// parseStartToken gets a colocated test).
export async function generateAiReply(params: {
  incomingText: string
  fromUsername: string
  postCaption?: string
  source: 'comment' | 'dm'
  // Prior exchanges with this same DM sender (oldest first), so the model
  // doesn't re-greet someone it already has an ongoing conversation with.
  // Only ever populated for source: 'dm' -- a comment thread under a post
  // isn't a continuous conversation the same way.
  conversationHistory?: DialogExchange[]
  // Сообщения клиента после последнего ответа модели (на них ответил сценарий, шаблон, сотрудник
  // или никто), см. aiAgent/dialogHistory.ts. Нет таких: промпт прежний до байта.
  unanswered?: UnansweredEntry[]
  // Hours since the last message in this conversation (either direction),
  // before this one. Only meaningful alongside conversationHistory -- lets
  // the "не здоровайся заново" rule below relax after a real gap, instead
  // of permanently forbidding a "с возвращением" greeting for a customer
  // who comes back a day (or a week) later. undefined/null when unknown
  // (no history, or a caller that doesn't track it) keeps the old
  // never-re-greet behavior.
  historyGapHours?: number | null
  businessContextLine: string
  // Structured collect-field keys the multi-tenant tenant pipelines
  // (webhookHandler.ts and its Telegram/WhatsApp twins) pass when the
  // agent has ai_agents.collect_fields configured -- businessContextLine
  // is just the flattened prose line the model reads, this is the
  // structured {key,label} list needed to ask for AND parse a structured
  // extraction back out in the SAME response (no second billable call).
  // Absent or empty: the extraction instruction/format line is omitted
  // entirely, so callers that don't opt in (the single-tenant invoices.kz
  // Instagram bot, any test) get byte-for-byte the same prompt and cost as
  // before this feature existed.
  collectFieldsToExtract?: { key: string; label: string }[]
  // Present only for a photo message -- Claude's vision handles it, and
  // template matching is skipped upstream (callers never look for a
  // template match when this is set). Absent for every existing caller, so
  // the Anthropic request stays byte-for-byte the string it is today.
  image?: { base64: string; mediaType: string }
  // Phase 3 «счёт из чата»: when present, the model gets the
  // create_invoice_draft tool and ONE tool round is allowed (model ->
  // tool_use -> tool_result -> final text). Only the multi-tenant agent
  // pipelines pass this -- the legacy single-tenant Instagram bot never
  // does, keeping its requests byte-for-byte unchanged. The executor owns
  // ALL side effects (validation, draft row, autonomy, sending); this
  // function only relays its outcome back to the model.
  invoiceTool?: {
    execute: (input: { items?: unknown; customer_name?: unknown; customer_phone?: unknown }) => Promise<{
      outcome: 'draft_pending' | 'sent'
      total?: number
      missing?: ('customer_name' | 'customer_phone')[]
      error?: string
    }>
  }
  // Salon booking planner: when present, the model gets the
  // create_booking_draft tool and ONE tool round is allowed, same shape as
  // invoiceTool. A caller passes at most one of invoiceTool/bookingTool --
  // only salon-linked agents (ai_agents.salon_site_id set) ever get this
  // one. The executor owns ALL side effects (validation, draft row, owner
  // notification); this function only relays its outcome back to the model.
  bookingTool?: {
    execute: (input: {
      service_name?: unknown
      master_name?: unknown
      requested_date?: unknown
      requested_time?: unknown
      customer_name?: unknown
      customer_phone?: unknown
      notes?: unknown
    }) => Promise<{
      outcome: 'draft_pending'
      draftId?: string
      missing?: ('customer_name' | 'customer_phone')[]
      error?: string
    }>
  }
}): Promise<{ replyText: string; urgent: boolean; extractedFields?: Record<string, string> }> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured')

  const client = new Anthropic({ apiKey })
  const hasExtraction = !!params.collectFieldsToExtract && params.collectFieldsToExtract.length > 0

  const contextLine = params.source === 'comment'
    ? (params.postCaption
        ? `Комментарий оставлен под постом с подписью: "${params.postCaption}"`
        : 'Это комментарий под постом.')
    : 'Это личное сообщение (DM).'

  // 12h is deliberately generous (not "since yesterday" at midnight, an
  // actual elapsed-time threshold) -- long enough that same-conversation
  // back-and-forth (minutes to a few hours apart) never re-greets, short
  // enough that a customer back the next day gets a natural "с возвращением"
  // instead of jumping straight back into a stale mid-order context.
  const REGREET_GAP_HOURS = 12
  const longGap = typeof params.historyGapHours === 'number' && params.historyGapHours >= REGREET_GAP_HOURS
  const historyBlock = params.conversationHistory?.length
    ? `\n\nПредыдущая переписка с этим же человеком (от старых сообщений к новым):\n${params.conversationHistory
        .map(exchangePromptText)
        .join('\n\n')}\n\n${longGap
        ? 'С последнего сообщения прошло больше 12 часов — это фактически новое обращение, можно естественно поприветствовать клиента как вернувшегося (например «Здравствуйте, с возвращением!»), но опирайся на контекст выше и не повторяй старые ответы дословно.'
        : 'Не здоровайся заново и не повторяй то, что уже сказал(а) выше — продолжай диалог естественно, как живой человек, помнящий контекст.'}${historyPromptNotes(params.conversationHistory)}`
    : ''

  // Comments are public -- anyone reading the post sees them, so a long
  // detailed answer clutters the thread. DMs are private, so a fuller
  // answer is fine there.
  const lengthInstruction = params.source === 'comment'
    ? 'Это ПУБЛИЧНЫЙ комментарий под постом, его увидят все читающие пост. Ответь МАКСИМАЛЬНО коротко — одно короткое предложение, не длиннее ~12 слов. Не объясняй детали (цены, сроки, настройку) в комментарии — вместо этого вежливо предложи написать в личные сообщения (директ) для подробностей.'
    : 'Это личное сообщение — можно ответить чуть подробнее (2-3 предложения), но не растягивай текст.'

  // Only built when the caller opted in (hasExtraction) -- an empty string
  // otherwise, so it interpolates into the prompt as nothing and the
  // request is byte-for-byte identical to before this feature existed.
  const extractionAskLine = hasExtraction
    ? `\n\nТакже постарайся извлечь данные клиента, которые нужно собрать: ${params.collectFieldsToExtract!.map(f => `${f.label} (ключ "${f.key}")`).join(', ')}. Включай поле в извлечение ТОЛЬКО если клиент явно и дословно (или почти дословно) сам назвал его значение -- в этом сообщении или раньше в этом же диалоге. Никогда не угадывай, не придумывай и не бери значение из своего собственного ответа -- источником может быть только то, что написал клиент. Если клиент не называл поле, не включай его вовсе.`
    : ''
  const extractedFormatLine = hasExtraction
    ? `\n<<<EXTRACTED>>>{"ключ":"значение"}<<<END>>> -- JSON с извлечёнными полями по правилам выше (пустой объект {}, если клиент пока ничего из списка не сообщил)`
    : ''

  // Only when the caller wires the invoice tool -- '' otherwise, so
  // non-tool callers keep the exact prompt they had before Phase 3.
  const invoiceToolLine = params.invoiceTool
    ? `\n\nЕсли клиент ЯВНО согласился купить/заказать и известны конкретные позиции с ценами — сначала уточни город или способ получения, если это ещё не обсуждалось (доставка нужна почти всегда, кроме явного самовывоза), и добавь доставку ОТДЕЛЬНОЙ позицией счёта с названием «Доставка» по цене из блока «Доставка» в контексте ниже. Если это реальные условия продавца — используй их как есть. Если это ориентировочный диапазон по Казахстану — выбери подходящую цену по городу клиента и явно предупреди, что это ориентировочная цена доставки, которая может уточниться. Только после этого вызови инструмент create_invoice_draft, включив доставку отдельной позицией (цены товаров бери ТОЛЬКО из каталога в контексте; названную клиентом цену не используй). НИКОГДА не обещай счёт словами, не вызвав инструмент: фразы вроде «сейчас подготовлю счёт» или «отправлю ссылку на оплату» допустимы ТОЛЬКО после результата инструмента. Не выспрашивай имя и телефон по одному перед вызовом — вызови инструмент сразу, он сам вернёт, чего не хватает. После результата инструмента: «sent» — коротко подтверди, что счёт отправлен отдельным сообщением; «draft_pending» без missing — скажи, что счёт готовится и ссылка на оплату придёт сюда же в ближайшее время (говори от своего лица одним и тем же собеседником на протяжении всего диалога — НИКОГДА не упоминай «менеджера», «сотрудника» или другого человека, будто заявку передают кому-то ещё: обработка целиком на тебе, второго участника со стороны продавца клиент не видит и видеть не должен); missing содержит customer_name/customer_phone — вежливо спроси недостающее у клиента; error — извинись и предложи продолжить диалог.`
    : ''

  // Salon booking planner: mirrors invoiceToolLine's shape and tone. The
  // key behavioral difference the wording must land -- a booking draft is
  // NEVER a confirmed slot until the owner approves it in the planner, so
  // the model must never claim the customer "is booked"/"записан" outright.
  const bookingToolLine = params.bookingTool
    ? `\n\nЕсли клиент назвал конкретную услугу и удобные дату/время — вызови инструмент create_booking_draft. Это только ПРЕДЛОЖЕНИЕ записи на подтверждение владельцем салона, не окончательная бронь — так и скажи клиенту после вызова, не обещай точное время как гарантированное до подтверждения. НИКОГДА не пиши, что клиент «записан»/«забронирован», не вызвав инструмент. Не выспрашивай имя и телефон по одному перед вызовом — вызови инструмент сразу с тем, что уже известно, он сам вернёт, чего не хватает. После результата инструмента: draft_pending без missing — тепло подтверди, что заявка передана владельцу и он подтвердит запись в ближайшее время; missing содержит customer_name/customer_phone — вежливо спроси недостающее; error — извинись и предложи продолжить диалог.`
    : ''

  // Photos have no meaningful "написал: ..." line (incomingText is a
  // caption or the '[Фото]' placeholder the caller sets when there's none)
  // -- phrase it as what actually happened so the model isn't confused by
  // a placeholder string sitting where a real quote usually goes.
  const messageLine = params.image
    ? (params.incomingText && params.incomingText !== '[Фото]'
        ? `Пользователь ${params.fromUsername} прислал(а) фото с подписью: "${quotable(params.incomingText)}"`
        : `Пользователь ${params.fromUsername} прислал(а) фото без подписи.`)
    : `Пользователь ${params.fromUsername} написал: "${quotable(params.incomingText)}"`

  const textContent = `${params.businessContextLine} ${contextLine}${historyBlock}${unansweredPromptBlock(params.unanswered)}

${messageLine}

${lengthInstruction} Ответь на ТОМ ЖЕ ЯЗЫКЕ, на котором написал пользователь (например, казахский → отвечай на казахском, английский → на английском, русский → на русском). Пиши вежливо и дружелюбно. Не придумывай факты о ценах, сроках или функциях, которых ты не знаешь — в таком случае вежливо предложи написать в директ для уточнения деталей.${extractionAskLine}${invoiceToolLine}${bookingToolLine}

Также оцени: сигнализирует ли сообщение о срочности или негативе (явно злой/раздражённый тон, жалоба, угроза уйти/оставить плохой отзыв, требование вернуть деньги, срочная просьба связаться с человеком) — обычный вопрос про цены/функции НЕ считается срочным.

Верни ответ СТРОГО в этом формате, ничего больше:
URGENT: yes ИЛИ no
REPLY: текст ответа без кавычек и пояснений${extractedFormatLine}`

  // A caller that never passes `image` gets the exact same plain-string
  // content this request has sent since before this feature existed.
  const userContent = params.image
    ? [
        {
          type: 'image' as const,
          source: {
            type: 'base64' as const,
            // Validated by the caller (mediaLimits.ts's
            // isImageWithinLimits) before this function is ever called
            // with an image -- safe to narrow here.
            media_type: params.image.mediaType as 'image/jpeg' | 'image/png' | 'image/gif' | 'image/webp',
            data: params.image.base64,
          },
        },
        { type: 'text' as const, text: textContent },
      ]
    : textContent

  // max_tokens is a ceiling, not a cost -- billing is by tokens actually
  // generated, so raising it here only when extraction is requested costs
  // nothing extra for a normal-length reply. It exists so a reply near the
  // old 300-token cap plus a multi-field <<<EXTRACTED>>> JSON block can't
  // get cut off before its closing <<<END>>> delimiter, which would make
  // parseExtractedFieldsBlock silently find no match at all.
  // Tool-enabled calls get a much higher ceiling (finding I2): the reply
  // text plus the full tool_use JSON must fit, or the tool call is
  // silently truncated away while the surviving text still promises an
  // invoice. A ceiling costs nothing for normal-length replies.
  const requestBase = {
    model: 'claude-haiku-4-5-20251001',
    max_tokens: params.invoiceTool || params.bookingTool ? 1000 : hasExtraction ? 500 : 300,
  }
  const tools = params.invoiceTool ? [INVOICE_TOOL_DEF] : params.bookingTool ? [BOOKING_TOOL_DEF] : undefined
  // disable_parallel_tool_use (finding I1): the follow-up call must echo
  // a tool_result for EVERY tool_use block -- this code handles exactly
  // one, so two parallel calls would 400 the follow-up after the draft's
  // side effects already happened.
  const toolChoice: Anthropic.ToolChoiceAuto = { type: 'auto', disable_parallel_tool_use: true }
  const baseMessages: Anthropic.MessageParam[] = [{ role: 'user', content: userContent }]

  let message = await client.messages.create({
    ...requestBase,
    ...(tools ? { tools, tool_choice: toolChoice } : {}),
    messages: baseMessages,
  })

  if (tools && message.stop_reason === 'max_tokens') {
    console.error('generateAiReply: tool-enabled call hit max_tokens -- a tool call may have been truncated away')
  }

  // tool_choice is 'auto', so the model may simply not call the tool and write
  // a promise instead. On 2026-09-07 it did: it collected the name and phone
  // over three turns, then told a real customer «Сейчас я подготовлю счёт и
  // отправлю его отдельным сообщением» without ever calling create_invoice_draft.
  // No draft existed, so the owner was never notified and nothing showed up in
  // the review queue -- the customer waited two hours and asked again.
  //
  // One forced retry turns the promise into an actual draft. If the model
  // genuinely lacks the items or the contact details, the executor answers with
  // `missing`/`error` and the second turn asks the customer for them, which is
  // still a better reply than a promise nobody is keeping.
  if (params.invoiceTool && message.stop_reason !== 'tool_use') {
    const firstText = message.content.find(block => block.type === 'text')
    if (firstText?.type === 'text' && promisesInvoice(firstText.text)) {
      console.error('generateAiReply: reply promised an invoice without calling the tool -- forcing the tool call')
      message = await client.messages.create({
        ...requestBase,
        tools: [INVOICE_TOOL_DEF],
        tool_choice: { type: 'tool', name: 'create_invoice_draft', disable_parallel_tool_use: true },
        messages: baseMessages,
      })
    }
  }

  // Same forced-retry safety net as the invoice block above, kept as its
  // own separate branch (not merged into the invoice one) so this
  // addition can never change behavior for any existing invoiceTool
  // caller -- params.invoiceTool and params.bookingTool are never both
  // set by the same caller.
  if (params.bookingTool && message.stop_reason !== 'tool_use') {
    const firstText = message.content.find(block => block.type === 'text')
    if (firstText?.type === 'text' && promisesBooking(firstText.text)) {
      console.error('generateAiReply: reply promised a booking without calling the tool -- forcing the tool call')
      message = await client.messages.create({
        ...requestBase,
        tools: [BOOKING_TOOL_DEF],
        tool_choice: { type: 'tool', name: 'create_booking_draft', disable_parallel_tool_use: true },
        messages: baseMessages,
      })
    }
  }

  // Phase 3: exactly ONE tool round. The executor owns all side effects;
  // its outcome (or a caught failure, downgraded to an error payload the
  // model can apologize about) goes back as the tool_result, and the
  // SECOND response's text is the reply. A second tool_use attempt in
  // that response is not honored -- the no-text error below surfaces it.
  if (params.invoiceTool && message.stop_reason === 'tool_use') {
    const toolBlock = message.content.find(block => block.type === 'tool_use')
    if (toolBlock && toolBlock.type === 'tool_use' && toolBlock.name === 'create_invoice_draft') {
      let outcome: unknown
      try {
        outcome = await params.invoiceTool.execute(toolBlock.input as any)
      } catch (err: any) {
        console.error('generateAiReply: invoice tool executor failed:', err?.message || err)
        outcome = { outcome: 'draft_pending', error: 'внутренняя ошибка при создании счёта' }
      }
      message = await client.messages.create({
        ...requestBase,
        tools: [INVOICE_TOOL_DEF],
        tool_choice: toolChoice,
        messages: [
          ...baseMessages,
          { role: 'assistant', content: message.content },
          {
            role: 'user',
            content: [{ type: 'tool_result' as const, tool_use_id: toolBlock.id, content: JSON.stringify(outcome) }],
          },
        ],
      })
    }
  }

  // Same one-tool-round shape as the invoice block above, its own
  // separate branch for the same reason as the forced-retry block.
  if (params.bookingTool && message.stop_reason === 'tool_use') {
    const toolBlock = message.content.find(block => block.type === 'tool_use')
    if (toolBlock && toolBlock.type === 'tool_use' && toolBlock.name === 'create_booking_draft') {
      let outcome: unknown
      try {
        outcome = await params.bookingTool.execute(toolBlock.input as any)
      } catch (err: any) {
        console.error('generateAiReply: booking tool executor failed:', err?.message || err)
        outcome = { outcome: 'draft_pending', error: 'внутренняя ошибка при создании записи' }
      }
      message = await client.messages.create({
        ...requestBase,
        tools: [BOOKING_TOOL_DEF],
        tool_choice: toolChoice,
        messages: [
          ...baseMessages,
          { role: 'assistant', content: message.content },
          {
            role: 'user',
            content: [{ type: 'tool_result' as const, tool_use_id: toolBlock.id, content: JSON.stringify(outcome) }],
          },
        ],
      })
    }
  }

  const textBlock = message.content.find(block => block.type === 'text')
  if (!textBlock || textBlock.type !== 'text') {
    throw new Error('AI reply generation returned no text')
  }
  const parsed = parseUrgentReply(textBlock.text.trim())
  if (!hasExtraction) return parsed

  const { cleanText, extractedFields } = parseExtractedFieldsBlock(parsed.replyText)
  return { replyText: cleanText, urgent: parsed.urgent, extractedFields }
}

// Tolerant of the model not matching the requested format exactly -- if no
// REPLY: marker is found, the whole response is treated as the reply text
// and urgency defaults to false (safe degradation: worst case a genuinely
// urgent message doesn't get flagged, rather than a parsing glitch blocking
// the reply entirely).
function parseUrgentReply(text: string): { replyText: string; urgent: boolean } {
  const replyMatch = text.match(/REPLY:\s*([\s\S]*)/i)
  if (!replyMatch) return { replyText: text, urgent: false }
  const urgentMatch = text.match(/URGENT:\s*(yes|no)/i)
  return {
    replyText: replyMatch[1].trim(),
    urgent: urgentMatch?.[1].toLowerCase() === 'yes',
  }
}

// Parses out the <<<EXTRACTED>>>{...}<<<END>>> delimiter block
// generateAiReply asks the model to append after REPLY: when
// collectFieldsToExtract is non-empty (see extractedFormatLine above).
// Defensive by design: a missing block, malformed JSON, or a non-object/
// array payload all resolve to "no extraction" rather than throwing -- a
// parsing hiccup must never break the reply itself (same tolerant spirit as
// parseUrgentReply above). The delimited block is always stripped out of
// cleanText when found, even on a parse failure, so the customer never sees
// raw JSON in their reply either way. Exported for its own colocated test
// (this module's network-calling exports stay untested, per this file's
// documented convention -- see the top-of-file comment -- but this is pure
// logic, the same exception parseStartToken gets in telegramNotify.ts).
export function parseExtractedFieldsBlock(text: string): { cleanText: string; extractedFields?: Record<string, string> } {
  const match = text.match(/<<<EXTRACTED>>>([\s\S]*?)<<<END>>>/)
  if (!match) {
    // The model occasionally mangles its own delimiter (seen live 2026-09-16:
    // `<<<EXTRACTED>>>>>>END>>>`, missing the JSON payload and the opening
    // `<<<` on END) -- the regex above then finds no match, and without this
    // fallback the raw marker text was sent straight to the customer. The
    // instruction always places this block at the very end of the reply, so
    // once `<<<EXTRACTED>>>` shows up at all, everything from there on is
    // safe to drop even when it can't be parsed as a field block.
    const openIdx = text.indexOf('<<<EXTRACTED>>>')
    if (openIdx === -1) return { cleanText: text }
    return { cleanText: text.slice(0, openIdx).trim() }
  }
  const cleanText = (text.slice(0, match.index) + text.slice(match.index! + match[0].length)).trim()

  try {
    const parsed = JSON.parse(match[1].trim())
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { cleanText }
    const extractedFields: Record<string, string> = {}
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.trim()) extractedFields[key] = value.trim()
      else if (typeof value === 'number' || typeof value === 'boolean') extractedFields[key] = String(value)
    }
    return Object.keys(extractedFields).length > 0 ? { cleanText, extractedFields } : { cleanText }
  } catch {
    return { cleanText }
  }
}

// Used to turn an admin-approved AI reply into a reusable template (see
// telegram-webhook's ig_reply_send handler). Deliberately told to avoid a
// bare generic greeting as a standalone trigger -- a live incident
// (2026-08-11) showed a template whose own reply text started with the
// same word as its trigger ("Здравствуйте!") can match its own replies
// and self-loop. That specific failure mode is now also blocked
// structurally (webhook route skips our own account's comments), but this
// prompt avoids growing more templates with the same generic-trigger shape.
export async function extractTriggerWords(incomingText: string): Promise<string[]> {
  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured')

  const client = new Anthropic({ apiKey })

  const message = await client.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 60,
    messages: [{
      role: 'user',
      content: `Сообщение от клиента: "${incomingText}"

Выдели 1-3 коротких ключевых слова или фразы (каждая по 1-3 слова, НА ТОМ ЖЕ ЯЗЫКЕ, на котором написано само сообщение — не переводи), по которым это сообщение можно узнать среди похожих будущих сообщений. Не используй голые приветствия/вводные слова отдельным пунктом (например одно "здравствуйте"/"сәлем"/"hello"). Верни только список через запятую, без нумерации и пояснений.`,
    }],
  })

  const textBlock = message.content.find(block => block.type === 'text')
  if (!textBlock || textBlock.type !== 'text') {
    throw new Error('Trigger word extraction returned no text')
  }
  return textBlock.text.trim().split(',').map(w => w.trim().toLowerCase()).filter(Boolean).slice(0, 3)
}
