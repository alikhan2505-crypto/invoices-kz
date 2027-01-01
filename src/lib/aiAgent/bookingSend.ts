import type { SupabaseClient } from '@supabase/supabase-js'
import { sendIntoConversation } from './channelSend'
import { validateBookingInput, normalizeBookingToolInput, resolveAgainstList, type BookingToolInput } from './bookingDrafts'
import { clientTexts, groundBookingInput, lastSaidPhone, mastersIn, saidName, type BookingField, type DialogWords } from './bookingGrounding'
import { createdMessage, failedMessage, missingMessage, type BookingTool, type BookingToolOutcome, type SlotNote } from './bookingReply'
import { busySample, confirmedText, dayWord, isConfirmation, whenWord } from './bookingTexts'
import { almatyDay, plain } from './bookingTime'
import type { BookingFact, BookingFacts } from './bookingClaims'
import { createNotification } from '@/lib/notifications'
import { notifyOwnerTelegram } from '@/lib/notificationPrefsServer'
import { escapeHtml } from '@/lib/htmlEscape'
import { DEFAULT_BOOKING_MINUTES, masterBusyMessage, minutesForService, type MasterConflict, type ServiceMinutes } from '@/lib/planner/bookingConflict'
import { loadMasterConflict } from '@/lib/planner/bookingConflictDb'
import type { SalonRoster } from '@/lib/planner/bookingForm'
import { approvalMaster, busyReason, chooseMaster, clientWords, doersOf, keepOffer, withoutContacts, withWords, wordsOf, type ApprovalMaster } from './bookingMaster'
import { blocks, breakMinutesOf, dayText, freeStarts, hmOf, insideHours, midnight, nearby, openOn, parseWorkingHours, pickTwo, type BusyTime, type DayQuery } from './freeSlots'
import { loadDayBusy } from './freeSlotsDb'
import { loadAgentSalonInfo, type SalonInfo } from './salonContext'
import { serviceKey } from '@/lib/salonCrm/price'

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
  salonInfo: SalonRoster & { siteId: string; serviceMinutes?: ServiceMinutes } & Pick<Partial<SalonInfo>, 'hoursText' | 'breakMinutes' | 'costs'>,
  // Имя, которое вместе с сообщением передала система клиента (внешний API).
  known?: { name?: string },
): BookingTool {
  const notCreated = (error: string, reason: 'busy' | 'closed' | 'past' | 'invalid', free?: string[]) =>
    ({ created: false as const, outcome: 'not_created' as const, error, reason, ...(free?.length ? { free } : {}), message: failedMessage(error) })
  const serviceMinutes = salonInfo.serviceMinutes || {}
  const hours = parseWorkingHours(salonInfo.hoursText)
  // День салона для этих мастеров. null: мастера услуги неизвестны или база не ответила.
  const dayOf = async (service: string, day: string, masters: string[]): Promise<DayQuery | null> => {
    const busy: BusyTime[] | null = masters.length > 0 ? await loadDayBusy(supabase, salonInfo.siteId, day, serviceMinutes) : null
    return busy && {
      day, masters, busy, hours, now: Date.now(), breakMin: salonInfo.breakMinutes ?? breakMinutesOf(undefined),
      minutes: minutesForService(service, serviceMinutes) ?? DEFAULT_BOOKING_MINUTES,
    }
  }
  /** Отказ по времени или null. Считает код: модель получает готовые варианты этого же дня. */
  const refusal = (q: DayQuery, service: string, startsAt: string, asked: boolean) => {
    const at = new Date(startsAt).getTime()
    const minute = (at - midnight(q.day)) / 60_000
    const inside = insideHours(hours, q.day, minute, q.minutes)
    const busy = new Map(q.masters.flatMap(m => { const b = blocks(q, m, at, q.minutes); return b ? [[m, b] as const] : [] }))
    // Другие исполнители нужны, только чтобы предложить их на это же время.
    const all = new Map(doersOf(salonInfo, service).flatMap(m => { const b = blocks(q, m, at, q.minutes); return b ? [[m, b] as const] : [] }))
    const reason = inside ? busyReason(salonInfo, service, q.masters, new Map([...all, ...busy]), asked) : null
    if (inside && !reason) return null
    const near = nearby(q, minute)
    const free = pickTwo(near).map(hmOf)
    const open = openOn(hours, q.day)
    const openText = open ? `${hmOf(open.from)}–${hmOf(open.to)}` : undefined
    const overlaps = [...busy.values()].some(b => b.from < at + q.minutes * 60_000 && at < b.to)
    const sample = busySample({ when: whenWord(startsAt), free, why: !inside ? 'closed' : overlaps ? 'busy' : 'tight', open: openText })
    const more = [...near.before, ...near.after].map(hmOf).filter(t => !free.includes(t))
    const rest = free.length === 0 ? (freeStarts(q).length === 0 && hours ? ' В этот день свободного времени больше нет, предложи другой день.' : ' Спроси, какое другое время удобно, сам время не называй.')
      : `${more.length ? ` Ещё свободно: ${more.sort().join(', ')}.` : ''} Других времён не называй.`
    const why = reason ?? `Салон в этот день ${openText ? `работает ${openText}, услуга должна закончиться до закрытия` : 'закрыт'}.`
    return notCreated(`${why} Имя и телефон пока не спрашивай. Ответь по образцу: «${sample}»${rest}`, inside ? 'busy' : 'closed', free)
  }
  return {
    loadFacts: () => loadBookingFacts(supabase, conversationId, salonInfo.services, salonInfo.masters),
    execute: async (raw: BookingToolInput, words: DialogWords): Promise<BookingToolOutcome> => {
      const saidPhone = lastSaidPhone(clientTexts(words))
      const facts = await loadBookingFacts(supabase, conversationId, salonInfo.services, salonInfo.masters)
      const since = Math.max(Date.now() - TALK_MS, ...facts.rows.map(r => (r.createdAt ? new Date(r.createdAt).getTime() : -Infinity)))
      const { data: conv } = await supabase
        .from('ai_agent_conversations')
        .select('collected_name, collected_phone, channel, external_thread_id')
        .eq('id', conversationId)
        .single()
      // Клиент уже записывался из этого чата на одно и то же имя: второй раз имя не спрашиваем.
      const names = new Map(facts.rows.filter(r => r.customerName?.trim()).map(r => [plain(r.customerName!).trim(), r.customerName!.trim()]))
      const knownName = conv?.collected_name || known?.name || (names.size === 1 ? [...names.values()][0] : undefined)
      const { input, missing: unsaid, confirm, forOther, lastMaster } = groundBookingInput(raw, words, salonInfo.services, Date.now(), { masters: salonInfo.masters, since, knownName })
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
      const norm = normalizeBookingToolInput(input, { name: forOther ? null : knownName, phone: saidPhone || conv?.collected_phone || whatsappPhone })
      // Ошибка в дате важнее нехватки контактов: просить телефон для прошедшего времени незачем.
      const validated = validateBookingInput(input)
      const missing: BookingField[] = [...unsaid]
      if (!norm.customerName) missing.push('customer_name')
      if (!norm.customerPhone) missing.push('customer_phone')
      const asked = confirm ? validateBookingInput({ ...input, service_name: input.service_name ?? '-', requested_date: raw.requested_date, requested_time: raw.requested_time }) : null
      const named = typeof input.service_name === 'string' ? resolveAgainstList(input.service_name.trim(), salonInfo.services) : ''
      const saidSince = (from: number) => words.lines.filter((l, i) => l.from === 'client' && (i === words.lines.length - 1 || l.at === undefined || l.at > from)).map(l => l.text)
      const said = saidSince(Date.now() - TALK_MS)
      const masterName = typeof input.master_name === 'string' && input.master_name.trim() ? input.master_name.trim().slice(0, 100) : undefined
      const wish = { name: masterName, last: lastMaster, words: said }

      const wrong = asked ? (asked.ok ? null : asked) : unsaid.length === 0 && !validated.ok ? validated : null
      if (wrong) {
        // Время прошло, а день ещё идёт: сразу говорим, что свободно дальше.
        const today = almatyDay(Date.now())
        const q = named && wrong.past && (input.requested_date ?? raw.requested_date) === today ? await dayOf(named, today, chooseMaster(salonInfo, named, wish).check) : null
        const left = q && dayText(q)
        return notCreated(`${wrong.error}.${left ? ` Сегодня ещё свободно: ${left}. Предложи два варианта отсюда.` : ''}`, wrong.past ? 'past' : 'invalid')
      }
      const startsAt = asked?.ok ? asked.startsAt : validated.ok ? validated.startsAt : null

      // Салон эту запись уже подтвердил, а инструмент вызван снова («спасибо», «всё верно?»): второй
      // заявки не нужно. Ещё не решённую заявку узнаёт createBookingDraft.
      const same = !startsAt ? [] : facts.rows.filter(f => new Date(f.startsAt).getTime() === new Date(startsAt).getTime()
        && f.service.toLowerCase() === named.toLowerCase() && (!norm.customerName && !forOther ? true : (f.customerName ?? '').trim().toLowerCase() === norm.customerName.toLowerCase()))
      const existing = same.find(f => f.state === 'confirmed')
      if (existing) return { created: true, outcome: 'created', draftId: null, fact: existing, message: 'Такая запись уже есть, и салон её подтвердил: новая заявка не нужна.' }
      const waiting = same.find(f => f.state === 'pending')
      const later = waiting ? saidSince(new Date(waiting.createdAt ?? 0).getTime()) : []
      const choice = chooseMaster(salonInfo, named, wish,
        waiting && { master: waiting.master, named: salonInfo.masters.some(m => m !== waiting.master && saidName(m, later) !== '') })

      // Время проверяется раньше, чем имя и телефон (№ 70): просить контакты для занятого времени незачем.
      // Делать услугу некому (находка основателя 28.12): черновик не создаём. Ждущие заявки время не занимают:
      // до подтверждения это не запись, поэтому две на одно время возможны, а подтвердится одна.
      const requested = typeof input.requested_date === 'string' ? input.requested_date.trim() : ''
      const day = startsAt ? almatyDay(new Date(startsAt).getTime()) : /^\d{4}-\d{2}-\d{2}$/.test(requested) && requested >= almatyDay(Date.now()) ? requested : null
      const q = named && day ? await dayOf(named, day, choice.check) : null
      const refused = q && startsAt ? refusal(q, named, startsAt, choice.master !== null) : null
      if (refused) return refused

      const cost = salonInfo.costs?.[serviceKey(named)]
      if (asked?.ok) return { created: false, outcome: 'not_created', missing, confirm: asked.startsAt, message: missingMessage(missing, salonInfo.services, asked.startsAt) }
      if (missing.length > 0 || !validated.ok) {
        const note: SlotNote = {
          service: named || undefined, ...cost, person: forOther,
          ...(q && startsAt ? { free: whenWord(startsAt) } : {}),
          ...(q && !startsAt && day ? { day: { when: dayWord(`${day}T12:00:00+05:00`), text: dayText(q) } } : {}),
        }
        return { created: false, outcome: 'not_created', missing, message: missingMessage(missing, salonInfo.services, undefined, note) }
      }
      const serviceName = named
      const { master } = choice
      const hint = lastMaster ?? mastersIn(validated.masterName ?? '', salonInfo.masters)[0]
      const offered = !master && hint && words.lines.some(l => l.from === 'agent' && !isConfirmation(l.text) && mastersIn(l.text, salonInfo.masters).includes(hint)) ? hint : null

      // Сотруднику нужны слова об этой заявке: разговор до последней решённой и строки с одним именем или
      // телефоном, которые и так есть в карточке, убираем. Выбор мастера (chooseMaster) читает всё, как прежде.
      const talk = withoutContacts(saidSince(Math.max(Date.now() - TALK_MS, facts.settledAt ?? 0)), norm.customerName, norm.customerPhone, salonInfo.masters)

      const draftId = await createBookingDraft(supabase, {
        agentId: agent.id,
        conversationId,
        siteId: salonInfo.siteId,
        serviceName,
        masterName: master,
        words: salonInfo.masters.length > 0 ? clientWords(talk, salonInfo.masters, offered) : null,
        startsAt: validated.startsAt,
        customerName: norm.customerName,
        customerPhone: norm.customerPhone,
        phoneIsSaid: saidPhone !== null,
        notes: norm.notes,
      })
      const fact: BookingFact = { service: serviceName, master, startsAt: validated.startsAt, customerName: norm.customerName, state: 'pending', createdAt: new Date().toISOString() }
      const message = createdMessage(fact, { channel: conv?.channel, price: cost?.price, repeat: !!waiting }) + (!master && salonInfo.masters.length > 0 ? ' Мастера выберет салон при подтверждении, сам его не называй.' : '')
      return { created: true, outcome: 'created', draftId, fact, message }
    },
  }
}

// Мастер, названный раньше, это прошлый визит, а не выбор для новой заявки.
const TALK_MS = 7 * 24 * 60 * 60 * 1000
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
    const settled = rows.filter(r => r.state !== 'pending' && r.createdAt).map(r => new Date(r.createdAt!).getTime())
    return { ...(settled.length ? { settledAt: Math.max(...settled) } : {}), rows: rows.filter(r => new Date(r.startsAt).getTime() > Date.now() - FACTS_PAST_MS), services, masters, loaded: true }
  } catch (err) {
    console.error('ai-agent booking facts: load failed for conversation', conversationId, ':', err instanceof Error ? err.message : err)
    return { rows: [], services, masters, loaded: false }
  }
}

// Заявку ещё решает владелец.
const UNDECIDED = ['pending_approval', 'error']

// Клиент пишет очередью («запишите на 15:00», следом «к Динаре»): второй запрос видит оба сообщения и
// снова зовёт инструмент. Та же запись (диалог, время, услуга, имя), которая ещё ждёт владельца,
// дополняется, а не создаётся второй раз; «лучше другой номер» меняет в ней телефон. Другое имя, услуга или время это другая запись:
// «меня и дочку на 15:00» должны остаться двумя. Два запроса, вставляющие одновременно, это не ловит:
// для них нужен уникальный индекс в базе.
async function findRepeatedBookingDraft(
  supabase: SupabaseClient,
  args: { agentId: string; siteId: string; conversationId: string; serviceName: string; masterName?: string | null; words?: string | null; startsAt: string; customerName: string; customerPhone: string; phoneIsSaid?: boolean; notes?: string },
): Promise<string | null> {
  const { data: pending } = await supabase
    .from('ai_agent_booking_drafts')
    .select('id, service_name, master_name, customer_name, customer_phone, notes, status')
    .eq('conversation_id', args.conversationId)
    .eq('starts_at', args.startsAt)
    .in('status', UNDECIDED)
    .is('booking_id', null)
  const same = (a: string | null, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase()
  const digits = (s: string | null) => (s ?? '').replace(/\D/g, '').slice(-10)
  const found = (pending || []).find(d =>
    same(d.service_name, args.serviceName) && same(d.customer_name, args.customerName))
  if (!found) return null

  const master = args.masterName === undefined ? found.master_name : args.masterName
  const words = args.words ? (master ? args.words : keepOffer(args.words, found.notes)) : wordsOf(found.notes)
  const notes = withWords(args.notes || found.notes, words)
  // Номер чата WhatsApp названного клиентом не затирает.
  const phone = args.phoneIsSaid && digits(found.customer_phone) !== digits(args.customerPhone) ? args.customerPhone : found.customer_phone
  const changed = master !== found.master_name || words !== wordsOf(found.notes) || phone !== found.customer_phone
  if (!changed && notes === found.notes) return found.id
  // Подтвердить не вышло, а клиент что-то поменял: владелец решает заявку заново.
  const reopen = changed && found.status === 'error'
  // Условие на статус: владелец мог решить черновик прямо сейчас, тогда создаётся новый.
  const { data: updated } = await supabase
    .from('ai_agent_booking_drafts')
    .update({ master_name: master, notes, customer_phone: phone, ...(reopen ? { status: 'pending_approval', error_message: null, decided_at: null } : {}) })
    .eq('id', found.id)
    .eq('status', found.status)
    .select('id')
  if (reopen && updated && updated.length > 0) await notifyWaitingDraft(supabase, args)
  return updated && updated.length > 0 ? found.id : null
}

export async function createBookingDraft(supabase: SupabaseClient, args: {
  agentId: string
  conversationId: string
  siteId: string
  serviceName: string
  // null: мастера выбирает сотрудник, undefined: в ждущей заявке не меняем. words: слова клиента для сотрудника.
  masterName?: string | null
  words?: string | null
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
    master_name: args.masterName ?? null,
    starts_at: args.startsAt,
    customer_name: args.customerName,
    customer_phone: args.customerPhone,
    notes: withWords(args.notes || null, args.words ?? null),
    status: 'pending_approval',
  }).select('id').single()
  if (error || !draft) throw new Error(`booking draft insert failed: ${error?.message}`)
  await notifyWaitingDraft(supabase, args)
  return draft.id
}

async function notifyWaitingDraft(supabase: SupabaseClient, args: { agentId: string; siteId: string; serviceName: string; customerName: string }): Promise<void> {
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
}

// Turns an approved draft into a real salon_bookings row -- called from
// the planner's approve action (Stage 4), not from here. Mirrors
// sendInvoiceForDraft's atomic-claim shape exactly (invoiceSend.ts):
// only the request that flips the row to 'confirming' does the work,
// idempotent on retry via the persisted booking_id.
//
// masterName: кого выбрал сотрудник. Если у салона есть мастера, а мастер не известен, запись не создаётся
// и заявка не меняется вовсе (решение основателя 31.12.2026). Поэтому мастер решается до захвата, а
// записывается вместе с ним: из двух одновременных нажатий побеждает одно, целиком. Клиент мог
// написать, пока мастера решали: тогда захват не проходит. Без выбора сотрудника заявка один раз перечитывается,
// а его выбор поверх новых слов клиента не пишется (draft_changed): пусть посмотрит заявку ещё раз. seen: что
// в заявке видел сотрудник на экране, список там опрашивается раз в 10–60 секунд.
export async function confirmBookingDraft(
  supabase: SupabaseClient,
  draftId: string,
  opts: { masterName?: string | null; seen?: { masterName: string | null; notes: string | null } } = {},
): Promise<{
  ok: boolean; error?: string; bookingId?: string
  code?: 'master_busy' | 'draft_changed' | Extract<ApprovalMaster, { ok: false }>['code']
  conflict?: MasterConflict
  // Из кого выбирать, если мастера надо выбрать.
  masters?: string[]
}> {
  const fail = async (msg: string, patch: { master_name?: string | null } = {}) => {
    await supabase
      .from('ai_agent_booking_drafts')
      .update({ status: 'error', error_message: msg, decided_at: new Date().toISOString(), ...patch })
      .eq('id', draftId)
    return { ok: false, error: msg }
  }
  const picked = opts.masterName?.trim() || null
  const { seen } = opts
  let ours = false
  try {
    let salonInfo: Awaited<ReturnType<typeof loadAgentSalonInfo>> = null
    let wished: string | null = null
    for (let attempt = 0; attempt < 2 && !ours; attempt++) {
      const { data: waiting } = await supabase.from('ai_agent_booking_drafts')
        .select('service_name, master_name, notes, site_id, status, booking_id').eq('id', draftId).single()
      if (!waiting) return { ok: false, error: 'черновик не найден' }
      if (!UNDECIDED.includes(waiting.status)) return { ok: false, error: 'draft already claimed' }
      if ((attempt > 0 && picked) || (seen && (seen.masterName !== waiting.master_name || seen.notes !== waiting.notes))) return { ok: false, error: 'draft_changed', code: 'draft_changed' }
      wished = waiting.master_name

      const patch: { master_name?: string | null } = {}
      if (!waiting.booking_id) {
        salonInfo = await loadAgentSalonInfo(supabase, waiting.site_id)
        // Без списка мастеров запись встала бы «Без мастера» или поверх чужой.
        if (!salonInfo) return { ok: false, error: 'не удалось прочитать мастеров салона' }
        const decided = approvalMaster(salonInfo, { serviceName: waiting.service_name, masterName: wished }, picked)
        if (!decided.ok) return { ok: false, error: decided.code, code: decided.code, masters: decided.masters }
        patch.master_name = decided.master
      }

      const claim = supabase.from('ai_agent_booking_drafts').update({ status: 'confirming', ...patch }).eq('id', draftId).in('status', UNDECIDED)
      const same = wished === null ? claim.is('master_name', null) : claim.eq('master_name', wished)
      const { data: claimed } = await (waiting.notes === null ? same.is('notes', null) : same.eq('notes', waiting.notes)).select('id')
      ours = !!claimed && claimed.length > 0
    }
    if (!ours) return { ok: false, error: 'draft already claimed' }

    const { data: draft } = await supabase.from('ai_agent_booking_drafts').select('*').eq('id', draftId).single()
    if (!draft) return fail('черновик не найден')

    let bookingId: string | null = draft.booking_id
    if (!bookingId) {
      // Запись по этой заявке уже создана, но ссылка на неё не сохранилась: дополняем её, а не создаём вторую.
      const { data: made, error: madeError } = await supabase.from('salon_bookings').select('id, master_name')
        .eq('conversation_id', draft.conversation_id).eq('site_id', draft.site_id).eq('starts_at', draft.starts_at)
        .eq('service_name', draft.service_name).eq('client_name', draft.customer_name).eq('source', 'ai_draft').neq('status', 'cancelled')
      // Запись, на которую ссылается другая заявка, чужая.
      const { data: linked, error: linkedError } = made && made.length > 0
        ? await supabase.from('ai_agent_booking_drafts').select('booking_id').in('booking_id', made.map(b => b.id))
        : { data: [], error: madeError }
      if (linkedError) return fail(`поиск брони: ${linkedError.message}`, { master_name: wished })
      const lost = made?.find(b => !linked?.some(d => d.booking_id === b.id))
      if (lost?.master_name && !picked) draft.master_name = lost.master_name

      // Пока черновик ждал, время мастера могли занять (ручная запись, другой черновик): подтверждать
      // поверх нельзя (находка основателя 28.12). Черновик уходит в «ошибку» с понятной строкой:
      // владелец переносит время в чате с клиентом или отклоняет.
      const serviceMinutes = salonInfo?.serviceMinutes || {}
      const minutes = draft.duration_minutes ?? minutesForService(draft.service_name, serviceMinutes)
      const conflict = await loadMasterConflict(supabase, draft.site_id, {
        masterName: draft.master_name,
        startsAt: draft.starts_at,
        minutes: minutes ?? DEFAULT_BOOKING_MINUTES,
        excludeId: lost?.id,
      }, serviceMinutes)
      if (conflict) {
        // Мастер, которого выбрал сотрудник, пожеланием клиента не становится, пока записи нет.
        const failed = await fail(masterBusyMessage(conflict, 'ru'), { master_name: wished })
        return { ...failed, code: 'master_busy' as const, conflict }
      }

      const table = supabase.from('salon_bookings')
      const { data: booking, error: bookingError } = await (lost ? table.update({ master_name: draft.master_name }).eq('id', lost.id) : table.insert({
        site_id: draft.site_id,
        master_name: draft.master_name,
        service_name: draft.service_name,
        client_name: draft.customer_name,
        client_phone: draft.customer_phone,
        starts_at: draft.starts_at,
        duration_minutes: minutes,
        conversation_id: draft.conversation_id,
        source: 'ai_draft',
      })).select('id').single()
      if (bookingError || !booking) return fail(`создание брони: ${bookingError?.message}`, { master_name: wished })
      bookingId = booking.id
      // Persist BEFORE messaging the customer, same reasoning as
      // sendInvoiceForDraft: without booking_id on the draft, a retry
      // after a crash would create a second real booking instead of
      // re-sending the confirmation for this one.
      const { error: persistError } = await supabase
        .from('ai_agent_booking_drafts')
        .update({ booking_id: bookingId, master_name: draft.master_name })
        .eq('id', draftId)
      if (persistError) return fail(`сохранение ссылки на бронь: ${persistError.message}`)
    }

    const { data: conversation } = await supabase
      .from('ai_agent_conversations')
      .select('id, channel, external_thread_id, agent_id, collected_name')
      .eq('id', draft.conversation_id)
      .maybeSingle()
    if (conversation) {
      // Записали дочку: к маме её именем не обращаемся.
      const [own, booked] = [conversation.collected_name, draft.customer_name].map(n => plain(n ?? '').match(/\p{L}+/gu)?.[0] ?? '')
      const text = confirmedText({ name: draft.customer_name, service: draft.service_name, master: draft.master_name, startsAt: draft.starts_at, other: !!own && !!booked && own !== booked })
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
