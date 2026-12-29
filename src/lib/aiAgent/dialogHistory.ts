import type { SupabaseClient } from '@supabase/supabase-js'
import { parseFlowDefinition } from './flow'

// История диалога для живых каналов: пары «клиент написал, модель ответила» плюс то, на что модель
// ещё не отвечала.
//
// Раньше сообщение, на которое ответил сценарий или шаблон (или не ответил никто), молча пропадало:
// в пару берутся только ответы, сочинённые моделью (is_ai_generated, почему так: см.
// pairConversationHistory в telegram.ts), а следующее входящее его перезаписывало. Модель
// спрашивала «Какой вопрос вас интересует?» у человека, который его уже задал (29.12.2026).
// Правило is_ai_generated здесь то же: чужой текст отдаётся отдельно и с пометкой, что он чужой.

export interface HistoryRow {
  direction: string
  text: string
  status: string
  is_ai_generated?: boolean | null
  created_at?: string | null
  external_id?: string | null
  buttons?: unknown
}

export interface UnansweredEntry {
  // client: написал клиент; other: ушло клиенту, но не от модели (сценарий, шаблон, сотрудник);
  // in_progress: на сообщения выше ответ уже готовится (черновик на проверке или соседний запрос).
  from: 'client' | 'other' | 'in_progress'
  text: string
}

export interface DialogHistory {
  conversationHistory?: { incoming: string; reply: string }[]
  unanswered?: UnansweredEntry[]
}

// Потолки, чтобы добавка к промпту оставалась небольшой.
export const MAX_UNANSWERED_MESSAGES = 5
const MAX_CLIENT_TEXT = 500
const MAX_OTHER_TEXT = 200
const MAX_OTHER_PER_MESSAGE = 2
// Клиент пишет очередью («Здравствуйте», «сколько стоит?»): пока модель отвечает на первое, приходит
// второе. Свежее сообщение без ответа не считаем забытым, иначе на него ответят дважды.
export const IN_PROGRESS_MS = 30_000

const BUTTON_ROW = /^\[кнопка\]\s*([\s\S]*)$/
const BUTTON_PAYLOAD = /^btn:[^:]+:\d+$/

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}...` : text)

function buttonPayload(row: HistoryRow): string | null {
  const m = row.direction === 'inbound' && typeof row.text === 'string' ? row.text.match(BUTTON_ROW) : null
  const payload = m?.[1].trim()
  return payload && BUTTON_PAYLOAD.test(payload) ? payload : null
}

// «[кнопка] btn:greeting:1» -> «[нажал(а) кнопку «Сначала узнать цены»]».
function incomingText(row: HistoryRow, labels: Map<string, string>): string {
  const m = row.text.match(BUTTON_ROW)
  if (!m) return row.text
  const payload = buttonPayload(row)
  const label = payload ? labels.get(payload) : m[1].trim()
  return label ? `[нажал(а) кнопку «${label}»]` : '[нажал(а) кнопку меню]'
}

// rows: по возрастанию времени. currentExternalId: сообщение, на которое отвечаем сейчас, оно уже
// записано в базу и в историю попадать не должно.
export function buildDialogHistory(
  rows: HistoryRow[],
  opts: { maxPairs: number; currentExternalId?: string; labels?: Map<string, string>; now?: number },
): DialogHistory {
  if (opts.maxPairs <= 0) return {}
  const labels = opts.labels ?? new Map<string, string>()
  const now = opts.now ?? Date.now()

  const currentIndex = opts.currentExternalId ? rows.findIndex(r => r.external_id === opts.currentExternalId) : -1
  const before = currentIndex >= 0 ? rows.slice(0, currentIndex) : rows

  const pairs: { incoming: string; reply: string }[] = []
  let open: { row: HistoryRow; others: string[]; draft: boolean }[] = []
  for (const row of before) {
    if (typeof row.text !== 'string') continue
    if (row.direction === 'inbound') {
      open.push({ row, others: [], draft: false })
    } else if (row.direction === 'outbound' && open.length > 0) {
      if (row.status === 'sent' && row.is_ai_generated) {
        pairs.push({
          incoming: open.length === 1
            ? incomingText(open[0].row, labels)
            : open.slice(-MAX_UNANSWERED_MESSAGES).map(o => clip(incomingText(o.row, labels), MAX_CLIENT_TEXT)).join('\n'),
          reply: row.text,
        })
        open = []
      } else if (row.status === 'sent') {
        open[open.length - 1].others.push(row.text)
      } else if (row.status === 'pending_review') {
        open[open.length - 1].draft = true
      }
    }
  }

  const unanswered: UnansweredEntry[] = []
  for (const { row, others, draft } of open.slice(-MAX_UNANSWERED_MESSAGES)) {
    unanswered.push({ from: 'client', text: clip(incomingText(row, labels), MAX_CLIENT_TEXT) })
    for (const text of others.slice(-MAX_OTHER_PER_MESSAGE)) unanswered.push({ from: 'other', text: clip(text, MAX_OTHER_TEXT) })
    const age = row.created_at ? now - new Date(row.created_at).getTime() : NaN
    if (draft || (others.length === 0 && age < IN_PROGRESS_MS)) unanswered.push({ from: 'in_progress', text: '' })
  }

  return {
    ...(pairs.length > 0 ? { conversationHistory: pairs.slice(-opts.maxPairs) } : {}),
    ...(unanswered.length > 0 ? { unanswered } : {}),
  }
}

// Подписи кнопок. У сайта и API они лежат в самой переписке (колонка buttons), остальные каналы шаги
// сценария в переписку не пишут, поэтому подпись берётся из сценариев агента. Отдельный запрос только
// когда нажатие есть, а подписи не нашлось. Сбой не мешает ответу: останется «кнопку меню».
async function loadButtonLabels(supabase: SupabaseClient, agentId: string, rows: HistoryRow[]): Promise<Map<string, string>> {
  const labels = new Map<string, string>()
  const clicked = rows.map(buttonPayload).filter((p): p is string => !!p)
  if (clicked.length === 0) return labels

  for (const row of rows) {
    if (!Array.isArray(row.buttons)) continue
    for (const b of row.buttons) {
      if (typeof b?.payload === 'string' && typeof b?.label === 'string') labels.set(b.payload, b.label)
    }
  }
  if (clicked.every(p => labels.has(p))) return labels

  try {
    const { data } = await supabase.from('ai_agent_flows').select('definition').eq('agent_id', agentId)
    for (const flow of data || []) {
      for (const step of parseFlowDefinition(flow.definition)?.steps ?? []) {
        step.buttons.forEach((b, i) => {
          const payload = `btn:${step.id}:${i}`
          if (!labels.has(payload)) labels.set(payload, b.label)
        })
      }
    }
  } catch (err) {
    console.error('ai-agent: button labels lookup failed for agent', agentId, ':', err instanceof Error ? err.message : err)
  }
  return labels
}

export const DIALOG_HISTORY_COLUMNS = 'direction, text, status, is_ai_generated, created_at, external_id, buttons'

export async function resolveDialogHistory(
  supabase: SupabaseClient,
  agentId: string,
  rows: HistoryRow[],
  opts: { maxPairs: number; currentExternalId: string },
): Promise<DialogHistory> {
  return buildDialogHistory(rows, { ...opts, labels: await loadButtonLabels(supabase, agentId, rows) })
}

// Кусок промпта про неотвеченное. Нет неотвеченного: пустая строка, промпт прежний до байта.
export function unansweredPromptBlock(entries: UnansweredEntry[] | undefined): string {
  if (!entries?.length) return ''
  const lines = entries.map(e =>
    e.from === 'client' ? `Клиент: "${e.text}"`
      : e.from === 'other' ? `Ушло клиенту не от тебя (автоматическое сообщение или сотрудник): "${e.text}"`
        : '(ответ на сообщение выше, возможно, уже готовится отдельно: отвечай на него здесь, только если клиент переспрашивает)')
  return `\n\nСообщения клиента, на которые ты ещё не отвечал(а) (от старых к новым):\n${lines.join('\n')}\n\nЕсли там остался вопрос без ответа по существу, ответь на него сейчас вместе с ответом на новое сообщение и не переспрашивай то, что клиент уже написал. Если на него уже ответили, не повторяй. Тексты с пометкой «не от тебя» написаны не тобой, не выдавай их за свои.`
}
