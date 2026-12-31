import type { SupabaseClient } from '@supabase/supabase-js'
import { sendIntoConversation } from './channelSend'
import { validateBookingInput, normalizeBookingToolInput, resolveAgainstList, type BookingToolInput } from './bookingDrafts'
import { clientTexts, groundBookingInput, lastSaidPhone, type BookingField, type DialogWords } from './bookingGrounding'
import { createdMessage, failedMessage, missingMessage, type BookingTool, type BookingToolOutcome } from './bookingReply'
import type { BookingFact, BookingFacts } from './bookingClaims'
import { createNotification } from '@/lib/notifications'
import { notifyOwnerTelegram } from '@/lib/notificationPrefsServer'
import { escapeHtml } from '@/lib/htmlEscape'
import { DEFAULT_BOOKING_MINUTES, masterBusyMessage, minutesForService, type MasterConflict, type ServiceMinutes } from '@/lib/planner/bookingConflict'
import { loadMasterConflict, loadMasterConflicts } from '@/lib/planner/bookingConflictDb'
import type { SalonRoster } from '@/lib/planner/bookingForm'
import { approvalMaster, chooseMaster, settleMaster, type ApprovalMaster } from './bookingMaster'
import { loadAgentSalonInfo } from './salonContext'

// The create_booking_draft executor a salon-linked agent passes to
// generateAiReply's bookingTool param -- one shared implementation,
// mirroring buildInvoiceToolExecutor's shape (invoiceSend.ts).
//
// Deliberate, permanent divergence from the invoice pattern: there is NO
// autonomy/auto-send path here at all. Every draft always lands
// pending_approval, per the founder's explicit choice for the planner
// (see smooth-wishing-pumpkin.md) -- an AI-proposed booking must never
// block a real calendar slot until a human confirms it, no matter how
// many prior drafts the owner has approved.
//
// Ответ инструмента обязан читаться однозначно: created: true только вместе со строкой в базе. До
// 29.12.2026 и «не хватает имени», и ошибка приходили с outcome 'draft_pending', и модель сказала
// клиенту «я создал заявку». words: переписка, из неё проверяется, что клиент это действительно назвал.
export function buildBookingToolExecutor(
  supabase: SupabaseClient,
  agent: { id: string },
  conversationId: string,
  salonInfo: SalonRoster & { siteId: string; serviceMinutes?: ServiceMinutes },
  // Имя, которое вместе с сообщением передала система клиента (внешний API).
  known?: { name?: string },
): BookingTool {
  const notCreated = (error: string, reason: 'busy' | 'past' | 'invalid' | 'master') =>
    ({ created: false as const, outcome: 'not_created' as const, error, reason, message: failedMessage(error) })
  return {
    loadFacts: () => loadBookingFacts(supabase, conversationId, salonInfo.services, salonInfo.masters),
    execute: async (raw: BookingToolInput, words: DialogWords): Promise<BookingToolOutcome> => {
      const saidPhone = lastSaidPhone(clientTexts(words))
      const facts = await loadBookingFacts(supabase, conversationId, salonInfo.services, salonInfo.masters)
      const since = Math.max(-Infinity, ...facts.rows.map(r => (r.createdAt ? new Date(r.createdAt).getTime() : -Infinity)))
      const { data: conv } = await supabase
        .from('ai_agent_conversations')
        .select('collected_name, collected_phone, channel, external_thread_id')
        .eq('id', conversationId)
        .single()
      const { input, missing: unsaid, confirm, forOther, refused } = groundBookingInput(raw, words, salonInfo.services, Date.now(), { masters: salonInfo.masters, since, knownName: conv?.collected_name || known?.name })
      // WhatsApp's external_thread_id IS the customer's own number (see
      // whatsappWebhookHandler.ts: external_thread_id: params.from, the
      // wa_id every inbound message carries) -- live gap found 18.09.2026:
      // the prompt asks the model to OFFER this as the contact number
      // instead of asking cold (whatsappWebhookHandler.ts's knownPhoneLine),
      // but if it ever calls the tool without an explicit customer_phone
      // anyway, falling back to it here means a booking never stalls on
      // "please retype a number we already have" for something we can
      // already reach the customer on. Explicit/previously-collected values
      // still win -- this is only the last resort.
      const whatsappPhone = conv?.channel === 'whatsapp' && conv?.external_thread_id ? `+${conv.external_thread_id}` : undefined
      const norm = normalizeBookingToolInput(input, { name: forOther ? null : conv?.collected_name || known?.name, phone: saidPhone || conv?.collected_phone || whatsappPhone })
      // Ошибка в дате важнее нехватки контактов: просить телефон для прошедшего времени незачем.
      const validated = validateBookingInput(input)
      if (unsaid.length === 0 && !confirm && !validated.ok) return notCreated(`${validated.error}.`, validated.past ? 'past' : 'invalid')
      const missing: BookingField[] = [...unsaid]
      if (!norm.customerName) missing.push('customer_name')
      if (!norm.customerPhone) missing.push('customer_phone')
      if (confirm) {
        const asked = validateBookingInput({ ...input, service_name: input.service_name ?? '-', requested_date: raw.requested_date, requested_time: raw.requested_time })
        if (!asked.ok) return notCreated(`${asked.error}.`, asked.past ? 'past' : 'invalid')
        return { created: false, outcome: 'not_created', missing, confirm: asked.startsAt, message: missingMessage(missing, salonInfo.services, asked.startsAt) }
      }
      if (missing.length > 0 || !validated.ok) return { created: false, outcome: 'not_created', missing, message: missingMessage(missing, salonInfo.services) }

      const serviceName = resolveAgainstList(validated.serviceName, salonInfo.services)

      // Владелец эту запись уже подтвердил, а инструмент вызван снова («спасибо», «всё верно?»): второй
      // заявки не нужно. Ещё не решённую заявку узнаёт createBookingDraft.
      const startsAt = validated.startsAt
      const same = facts.rows.filter(f => new Date(f.startsAt).getTime() === new Date(startsAt).getTime()
        && f.service.toLowerCase() === serviceName.toLowerCase() && (f.customerName ?? '').trim().toLowerCase() === norm.customerName.toLowerCase())
      const existing = same.find(f => f.state === 'confirmed')
      if (existing) return { created: true, outcome: 'created', draftId: null, fact: existing, message: 'Такая запись уже есть и подтверждена владельцем, новая заявка не нужна.' }

      // Имя самой клиентки, попавшее в поле мастера, это не выбор.
      const wished = validated.masterName?.toLowerCase() === norm.customerName.toLowerCase() && !salonInfo.masters.includes(validated.masterName) ? undefined : validated.masterName
      const choice = chooseMaster(salonInfo, serviceName, { name: wished, refused, before: same.find(f => f.state === 'pending')?.master })
      if (!choice.ok) return { ...notCreated(choice.error, 'master'), masters: choice.masters }

      // Делать услугу в это время некому (находка основателя 28.12): черновик не создаём, модель получает
      // ошибку с занятым интервалом и предлагает клиенту другое время. Ждущие заявки время не занимают:
      // до подтверждения это не запись, поэтому две на одно время возможны, а подтвердится одна.
      const serviceMinutes = salonInfo.serviceMinutes || {}
      const busy = await loadMasterConflicts(supabase, salonInfo.siteId, [...choice.candidates, ...choice.others], {
        startsAt: validated.startsAt,
        minutes: minutesForService(serviceName, serviceMinutes) ?? DEFAULT_BOOKING_MINUTES,
      }, serviceMinutes)
      const settled = settleMaster(choice, busy)
      if ('error' in settled) return notCreated(settled.error, 'busy')
      const masterName = settled.master ?? undefined

      const draftId = await createBookingDraft(supabase, {
        agentId: agent.id,
        conversationId,
        siteId: salonInfo.siteId,
        serviceName,
        masterName,
        startsAt: validated.startsAt,
        customerName: norm.customerName,
        customerPhone: norm.customerPhone,
        phoneIsSaid: saidPhone !== null,
        notes: norm.notes,
      })
      const fact: BookingFact = { service: serviceName, master: masterName ?? null, startsAt: validated.startsAt, customerName: norm.customerName, state: 'pending', createdAt: new Date().toISOString() }
      const message = createdMessage(fact) + (!fact.master && salonInfo.masters.length > 0 ? ' Мастера выберет салон при подтверждении, сам его не называй.' : '')
      return { created: true, outcome: 'created', draftId, fact, message }
    },
  }
}

const FACTS_LIMIT = 10
const FACTS_PAST_MS = 24 * 60 * 60 * 1000

/**
 * Что по этому диалогу есть в базе: заявки агента и записи, в которые они превратились. Состояние записи
 * важнее состояния заявки: владелец мог потом отменить её или сдвинуть. Прошедшие (больше суток) не
 * нужны. Сбой чтения не мешает ответу, но и обещать агенту тогда ничего нельзя (loaded: false).
 */
export async function loadBookingFacts(supabase: SupabaseClient, conversationId: string, services: string[] = [], masters: string[] = []): Promise<BookingFacts> {
  try {
    const [drafts, bookings] = await Promise.all([
      supabase.from('ai_agent_booking_drafts')
        .select('id, service_name, master_name, starts_at, customer_name, status, booking_id, created_at')
        .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(FACTS_LIMIT),
      supabase.from('salon_bookings')
        .select('id, service_name, master_name, starts_at, client_name, status, created_at')
        .eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(FACTS_LIMIT),
    ])
    if (drafts.error || bookings.error) throw new Error(drafts.error?.message || bookings.error?.message)

    const byId = new Map((bookings.data || []).map(b => [b.id, b]))
    const rows: BookingFact[] = (bookings.data || []).map(b => {
      const draft = (drafts.data || []).find(d => d.booking_id === b.id)
      return {
        service: b.service_name, master: b.master_name, startsAt: b.starts_at, customerName: b.client_name,
        state: b.status === 'cancelled' ? 'cancelled' as const : 'confirmed' as const, createdAt: draft?.created_at ?? b.created_at,
        ...(draft && new Date(draft.starts_at).getTime() !== new Date(b.starts_at).getTime() ? { moved: true } : {}),
      }
    })
    for (const d of drafts.data || []) {
      if (d.booking_id && byId.has(d.booking_id)) continue
      rows.push({
        service: d.service_name, master: d.master_name, startsAt: d.starts_at, customerName: d.customer_name,
        // confirming и error владелец ещё решает: заявка у него в планировщике.
        state: d.status === 'confirmed' ? 'confirmed' : d.status === 'rejected' ? 'rejected' : 'pending', createdAt: d.created_at,
      })
    }
    return { rows: rows.filter(r => new Date(r.startsAt).getTime() > Date.now() - FACTS_PAST_MS), services, masters, loaded: true }
  } catch (err) {
    console.error('ai-agent booking facts: load failed for conversation', conversationId, ':', err instanceof Error ? err.message : err)
    return { rows: [], services, masters, loaded: false }
  }
}

// Клиент пишет очередью («запишите на 15:00», следом «к Динаре»): второй запрос видит оба сообщения и
// снова зовёт инструмент. Та же запись (диалог, время, услуга, имя), которая ещё ждёт владельца,
// дополняется, а не создаётся второй раз; «лучше другой номер» меняет в ней телефон. Другое имя, услуга или время это другая запись:
// «меня и дочку на 15:00» должны остаться двумя. Два запроса, вставляющие одновременно, это не ловит:
// для них нужен уникальный индекс в базе.
async function findRepeatedBookingDraft(
  supabase: SupabaseClient,
  args: { conversationId: string; serviceName: string; masterName?: string; startsAt: string; customerName: string; customerPhone: string; phoneIsSaid?: boolean; notes?: string },
): Promise<string | null> {
  const { data: pending } = await supabase
    .from('ai_agent_booking_drafts')
    .select('id, service_name, master_name, customer_name, customer_phone, notes')
    .eq('conversation_id', args.conversationId)
    .eq('starts_at', args.startsAt)
    .eq('status', 'pending_approval')
  const same = (a: string | null, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase()
  const digits = (s: string | null) => (s ?? '').replace(/\D/g, '').slice(-10)
  const found = (pending || []).find(d =>
    same(d.service_name, args.serviceName) && same(d.customer_name, args.customerName))
  if (!found) return null

  const master = args.masterName || found.master_name
  const notes = args.notes || found.notes
  // Номер чата WhatsApp названного клиентом не затирает.
  const phone = args.phoneIsSaid && digits(found.customer_phone) !== digits(args.customerPhone) ? args.customerPhone : found.customer_phone
  if (master === found.master_name && notes === found.notes && phone === found.customer_phone) return found.id
  // Условие на статус: владелец мог решить черновик прямо сейчас, тогда создаётся новый.
  const { data: updated } = await supabase
    .from('ai_agent_booking_drafts')
    .update({ master_name: master, notes, customer_phone: phone })
    .eq('id', found.id)
    .eq('status', 'pending_approval')
    .select('id')
  return updated && updated.length > 0 ? found.id : null
}

export async function createBookingDraft(supabase: SupabaseClient, args: {
  agentId: string
  conversationId: string
  siteId: string
  serviceName: string
  masterName?: string
  startsAt: string
  customerName: string
  customerPhone: string
  // Номер клиент назвал сам, а не подставлен из профиля или WhatsApp.
  phoneIsSaid?: boolean
  notes?: string
}): Promise<string> {
  const repeated = await findRepeatedBookingDraft(supabase, args)
  if (repeated) return repeated

  const { data: draft, error } = await supabase.from('ai_agent_booking_drafts').insert({
    agent_id: args.agentId,
    conversation_id: args.conversationId,
    site_id: args.siteId,
    service_name: args.serviceName,
    master_name: args.masterName || null,
    starts_at: args.startsAt,
    customer_name: args.customerName,
    customer_phone: args.customerPhone,
    notes: args.notes || null,
    status: 'pending_approval',
  }).select('id').single()
  if (error || !draft) throw new Error(`booking draft insert failed: ${error?.message}`)

  // Best-effort owner nudge on both channels a planner-only owner might
  // actually see: the in-app bell (createNotification, same precedent as
  // the invoice draft) AND a direct Telegram push -- an owner reached only
  // through the planner's Telegram-QR login (plannerAuth.ts) has no
  // ordinary logged-in dashboard session to notice the bell in at all.
  try {
    const { data: site } = await supabase
      .from('salon_sites')
      .select('slug, owner_profile_id, salon')
      .eq('id', args.siteId)
      .maybeSingle()
    const salonName = site?.salon && typeof site.salon === 'object' && !Array.isArray(site.salon)
      ? (site.salon as Record<string, unknown>).name
      : undefined

    const { data: agent } = await supabase.from('ai_agents').select('user_id').eq('id', args.agentId).single()
    if (agent) {
      await createNotification(
        agent.user_id,
        'Новая запись ждёт подтверждения',
        `${args.customerName || 'Клиент'} — ${args.serviceName}`,
        site?.slug ? `/planner/${site.slug}` : '/ai-agent/review',
      )
    }

    if (site?.owner_profile_id && site.slug) {
      // По настройке события «Новая запись ждёт подтверждения»; имя клиента и
      // услуги экранируются — parse_mode HTML.
      const label = typeof salonName === 'string' && salonName ? ` — ${escapeHtml(salonName)}` : ''
      await notifyOwnerTelegram(
        supabase,
        site.owner_profile_id,
        'salon_booking_pending',
        `Новая запись на подтверждении${label}: ${escapeHtml(args.customerName || 'клиент')}, ${escapeHtml(args.serviceName)}. https://invoices.kz/planner/${escapeHtml(site.slug)}`,
      )
    }
  } catch (err: any) {
    console.error('ai-agent booking draft: owner notification failed:', err?.message || err)
  }

  return draft.id
}

// Turns an approved draft into a real salon_bookings row -- called from
// the planner's approve action (Stage 4), not from here. Mirrors
// sendInvoiceForDraft's atomic-claim shape exactly (invoiceSend.ts):
// only the request that flips the row to 'confirming' does the work,
// idempotent on retry via the persisted booking_id.
//
// masterName: кого выбрал сотрудник. Если у салона есть мастера, а мастер не известен, запись не создаётся
// и заявка не меняется вовсе (решение основателя 31.12.2026). Поэтому мастер решается до захвата, а
// записывается вместе с ним: из двух одновременных нажатий побеждает одно, целиком.
export async function confirmBookingDraft(
  supabase: SupabaseClient,
  draftId: string,
  opts: { masterName?: string | null } = {},
): Promise<{
  ok: boolean; error?: string; bookingId?: string
  code?: 'master_busy' | Extract<ApprovalMaster, { ok: false }>['code']
  conflict?: MasterConflict
  // Из кого выбирать: при любом коде, кроме master_busy.
  masters?: string[]
}> {
  const fail = async (msg: string) => {
    await supabase
      .from('ai_agent_booking_drafts')
      .update({ status: 'error', error_message: msg, decided_at: new Date().toISOString() })
      .eq('id', draftId)
    return { ok: false, error: msg }
  }
  let ours = false
  try {
    const { data: waiting } = await supabase.from('ai_agent_booking_drafts').select('service_name, master_name, site_id, status, booking_id').eq('id', draftId).single()
    if (!waiting) return { ok: false, error: 'черновик не найден' }
    if (waiting.status !== 'pending_approval' && waiting.status !== 'error') return { ok: false, error: 'draft already claimed' }
    // Запись уже создана, это повтор после сбоя: мастера в ней не меняем.
    const needsMaster = !waiting.booking_id
    const salonInfo = needsMaster ? await loadAgentSalonInfo(supabase, waiting.site_id) : null
    let master: string | null = waiting.master_name
    if (needsMaster) {
      // Список мастеров не прочитался: без него запись встала бы «Без мастера» или к кому попало.
      if (!salonInfo && (opts.masterName || !master)) return { ok: false, error: 'не удалось прочитать мастеров салона' }
      if (salonInfo) {
        const decided = approvalMaster(salonInfo, { serviceName: waiting.service_name, masterName: master }, opts.masterName?.trim() || null)
        if (!decided.ok) return { ok: false, error: decided.code, code: decided.code, masters: decided.masters }
        master = decided.master
      }
    }

    const { data: claimed } = await supabase
      .from('ai_agent_booking_drafts')
      .update({ status: 'confirming', ...(needsMaster ? { master_name: master } : {}) })
      .eq('id', draftId)
      .in('status', ['pending_approval', 'error'])
      .select('id')
    if (!claimed || claimed.length === 0) return { ok: false, error: 'draft already claimed' }
    ours = true

    const { data: draft } = await supabase.from('ai_agent_booking_drafts').select('*').eq('id', draftId).single()
    if (!draft) return fail('черновик не найден')

    let bookingId: string | null = draft.booking_id
    if (!bookingId) {
      // Пока черновик ждал, время мастера могли занять (ручная запись, другой черновик): подтверждать
      // поверх нельзя (находка основателя 28.12). Черновик уходит в «ошибку» с понятной строкой:
      // владелец переносит время в чате с клиентом или отклоняет.
      const serviceMinutes = salonInfo?.serviceMinutes || {}
      const minutes = draft.duration_minutes ?? minutesForService(draft.service_name, serviceMinutes)
      const conflict = await loadMasterConflict(supabase, draft.site_id, {
        masterName: draft.master_name,
        startsAt: draft.starts_at,
        minutes: minutes ?? DEFAULT_BOOKING_MINUTES,
      }, serviceMinutes)
      if (conflict) {
        const failed = await fail(masterBusyMessage(conflict, 'ru'))
        return { ...failed, code: 'master_busy' as const, conflict }
      }

      const { data: booking, error: bookingError } = await supabase.from('salon_bookings').insert({
        site_id: draft.site_id,
        master_name: draft.master_name,
        service_name: draft.service_name,
        client_name: draft.customer_name,
        client_phone: draft.customer_phone,
        starts_at: draft.starts_at,
        duration_minutes: minutes,
        conversation_id: draft.conversation_id,
        source: 'ai_draft',
      }).select('id').single()
      if (bookingError || !booking) return fail(`создание брони: ${bookingError?.message}`)
      bookingId = booking.id
      // Persist BEFORE messaging the customer, same reasoning as
      // sendInvoiceForDraft: without booking_id on the draft, a retry
      // after a crash would create a second real booking instead of
      // re-sending the confirmation for this one.
      const { error: persistError } = await supabase
        .from('ai_agent_booking_drafts')
        .update({ booking_id: bookingId })
        .eq('id', draftId)
      if (persistError) return fail(`сохранение ссылки на бронь: ${persistError.message}`)
    }

    const { data: conversation } = await supabase
      .from('ai_agent_conversations')
      .select('id, channel, external_thread_id, agent_id')
      .eq('id', draft.conversation_id)
      .maybeSingle()
    if (conversation) {
      const when = new Date(draft.starts_at).toLocaleString('ru-KZ', { timeZone: 'Asia/Almaty', dateStyle: 'long', timeStyle: 'short' })
      const text = `Вы записаны: ${draft.service_name}${draft.master_name ? ` (${draft.master_name})` : ''}, ${when}. Ждём вас!`
      const sendError = await sendIntoConversation(supabase, conversation, text)
      if (sendError) console.error('confirmBookingDraft: customer notify failed (non-fatal):', sendError)
    }

    const { error: finalError } = await supabase
      .from('ai_agent_booking_drafts')
      .update({ status: 'confirmed', decided_at: new Date().toISOString() })
      .eq('id', draftId)
    if (finalError) {
      // The booking already exists and the customer was already told --
      // returning ok so the review card doesn't invite a retry that
      // would try to re-message the customer over a stale status.
      console.error('confirmBookingDraft: final status update failed:', finalError.message)
    }
    return { ok: true, bookingId: bookingId ?? undefined }
  } catch (err: any) {
    // До захвата заявка не наша: её статус не трогаем.
    const msg = String(err?.message || err)
    return ours ? fail(msg) : { ok: false, error: msg }
  }
}
