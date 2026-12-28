// Шаблоны бизнеса для мастера /ai-agent/setup (28.12.2026, выбор основателя:
// четыре сразу). Шаблон это не отдельная сущность в базе: он записывается в
// обычные поля агента (цель, тон, какие данные собирать), а какой шаблон
// выбран, видно по этим же полям (detectTemplate). Это догадка: по ней можно
// показать карточку, но не привязывать салон и не менять цель. Чистый модуль без сети.

export type TemplateKey = 'salon' | 'shop' | 'services' | 'other'
export const TEMPLATE_KEYS: TemplateKey[] = ['salon', 'shop', 'services', 'other']

export type TemplateFields = { goal: string; tone: string; collect_fields: string[] }

export const AGENT_TEMPLATES: Record<TemplateKey, TemplateFields> = {
  salon: { goal: 'book_appointment', tone: 'friendly', collect_fields: ['name', 'phone'] },
  shop: { goal: 'qualify_lead', tone: 'friendly', collect_fields: ['name', 'phone', 'city'] },
  services: { goal: 'qualify_lead', tone: 'professional', collect_fields: ['name', 'phone', 'purpose'] },
  other: { goal: 'answer_questions', tone: 'friendly', collect_fields: ['name', 'phone'] },
}

// Без планировщика записывать некуда: агент салона собирает заявку.
const SALON_GOAL_WITHOUT_PLANNER = 'qualify_lead'

// Значения колонок ai_agents по умолчанию: их владелец не выбирал.
const COLUMN_DEFAULTS: TemplateFields = { goal: 'answer_questions', tone: 'friendly', collect_fields: ['name', 'phone'] }

export type TemplateRow = { goal?: unknown; tone?: unknown; collect_fields?: unknown; salon_site_id?: unknown }
export type TemplatePatch = Partial<TemplateFields> & { collect_name?: boolean; collect_phone?: boolean }

export function isTemplateKey(v: unknown): v is TemplateKey {
  return typeof v === 'string' && (TEMPLATE_KEYS as string[]).includes(v)
}

export function templateFields(key: TemplateKey, salonLinked: boolean): TemplateFields {
  const f = AGENT_TEMPLATES[key]
  return {
    goal: key === 'salon' && !salonLinked ? SALON_GOAL_WITHOUT_PLANNER : f.goal,
    tone: f.tone,
    collect_fields: [...f.collect_fields],
  }
}

function sameFields(a: unknown, b: string[]): boolean {
  return Array.isArray(a) && a.length === b.length && b.every(x => a.includes(x))
}

function matches(row: TemplateRow, f: TemplateFields): boolean {
  return row.goal === f.goal && row.tone === f.tone && sameFields(row.collect_fields, f.collect_fields)
}

/** Какой шаблон стоит у агента. null: настройки не похожи ни на один. */
export function detectTemplate(row: TemplateRow): TemplateKey | null {
  if (row.salon_site_id) return 'salon'
  // Салон без планировщика по полям не отличить от «Другого» с целью «собирать
  // заявки», поэтому без привязки салоном не считаем: выбор помнит мастер.
  const exact = TEMPLATE_KEYS.find(k => k !== 'salon' && matches(row, templateFields(k, false)))
  if (exact) return exact
  // Тон или цель поправили в расширенных настройках: магазин и услуги видно по
  // собираемым данным, у остальных они одинаковые и ничего не говорят.
  return (['shop', 'services'] as const).find(k => sameFields(row.collect_fields, AGENT_TEMPLATES[k].collect_fields)) ?? null
}

// Что записать в строку агента при выборе шаблона. Поле пишется, только если
// сейчас в нём значение прошлого шаблона или колонки по умолчанию: всё, что
// владелец поменял сам, остаётся. Название и описание не трогаются никогда.
// picked: карточка, выбранная в мастере до этого (по полям её видно не всегда).
// Не известна, а поля как у «Салона» без планировщика: цель считаем его целью,
// иначе «Другое» молча оставалось бы с задачей «собирать заявки».
export function applyTemplate(row: TemplateRow, next: TemplateKey, salonLinked: boolean, picked: TemplateKey | null = null): TemplatePatch {
  const known: TemplateFields[] = [COLUMN_DEFAULTS]
  for (const prev of [detectTemplate(row), picked]) if (prev) known.push(templateFields(prev, true), templateFields(prev, false))
  if (known.length === 1 && row.goal === SALON_GOAL_WITHOUT_PLANNER && sameFields(row.collect_fields, AGENT_TEMPLATES.salon.collect_fields)) known.push(templateFields('salon', false))
  const target = templateFields(next, salonLinked)
  const patch: TemplatePatch = {}
  // Владелец сам связывает агента с салоном: заявка становится записью.
  const linking = next === 'salon' && salonLinked && !row.salon_site_id && row.goal === SALON_GOAL_WITHOUT_PLANNER
  if (row.goal !== target.goal && (linking || known.some(k => k.goal === row.goal))) patch.goal = target.goal
  if (row.tone !== target.tone && known.some(k => k.tone === row.tone)) patch.tone = target.tone
  if (!sameFields(row.collect_fields, target.collect_fields) && known.some(k => sameFields(row.collect_fields, k.collect_fields))) {
    patch.collect_fields = target.collect_fields
    // Старые флажки держим вровень со списком, как POST /api/ai-agent/settings.
    patch.collect_name = target.collect_fields.includes('name')
    patch.collect_phone = target.collect_fields.includes('phone')
  }
  return patch
}
