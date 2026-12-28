import type { TemplateKey } from '@/lib/aiAgent/agentTemplates'

// Салон привязывается к агенту и меняет его цель только по явному намерению
// владельца: нажал карточку «Салон» или пришёл по ?template=salon (кнопка на
// /salon, возврат после создания планировщика). Поля агента такого намерения не
// доказывают: «Другое» с целью «собирать заявки» выглядит как салон без
// планировщика (detectTemplate).

type AgentTemplate = { template: TemplateKey | null; salonLinked: boolean }
type ListedAgent = { id: string; name: string; isDraft?: boolean; template?: TemplateKey | null }

/** Какую карточку показать выбранной. explicit: в адресе ?template=salon. */
export function shownTemplate(agent: AgentTemplate, explicit: boolean): TemplateKey | null {
  return explicit || agent.salonLinked ? 'salon' : agent.template
}

export function shouldLinkSalon(agent: AgentTemplate, explicit: boolean, hasSalon: boolean): boolean {
  return explicit && hasSalon && !agent.salonLinked
}

/**
 * Черновики для «Подключить агента» на /salon. resume: уже агент этого салона,
 * открываем сразу. offer: непривязанные, про которые решает владелец
 * (магазин и услуги видны по полям, это другое дело).
 */
export function salonDraft(agents: ListedAgent[] | undefined): { resume: string | null; offer: { id: string; name: string }[] } {
  const drafts = (Array.isArray(agents) ? agents : []).filter(a => a.isDraft)
  const linked = drafts.find(a => a.template === 'salon')
  if (linked) return { resume: linked.id, offer: [] }
  return { resume: null, offer: drafts.filter(a => a.template !== 'shop' && a.template !== 'services').map(a => ({ id: a.id, name: a.name })) }
}
