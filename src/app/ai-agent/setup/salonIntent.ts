import type { TemplateKey } from '@/lib/aiAgent/agentTemplates'
import type { SetupStep } from '@/lib/aiAgent/setupWizard'

// Салон привязывается к агенту и меняет его цель только по явному намерению
// владельца: нажал карточку «Салон» или пришёл по ?template=salon (кнопка на
// /salon, возврат после создания планировщика). Поля агента такого намерения не
// доказывают: «Другое» с целью «собирать заявки» выглядит как салон без
// планировщика (detectTemplate).

type AgentTemplate = { template: TemplateKey | null; salonLinked: boolean }
type ListedAgent = { id: string; name: string; isDraft?: boolean; template?: TemplateKey | null; createdAt?: string }
export type DraftOffer = { id: string; name: string; createdAt?: string }

/** Какую карточку показать выбранной. explicit: в адресе ?template=salon. */
export function shownTemplate(agent: AgentTemplate, explicit: boolean): TemplateKey | null {
  return explicit || agent.salonLinked ? 'salon' : agent.template
}

/**
 * Записать ли агенту шаблон «Салон». resumed: владелец нажал «Продолжить» на
 * /salon, это выбор карточки, и он нужен агенту даже без планировщика.
 */
export function shouldLinkSalon(agent: AgentTemplate, explicit: boolean, hasSalon: boolean, resumed = false): boolean {
  return explicit && (hasSalon || resumed) && !agent.salonLinked
}

/**
 * Показать ли на шаге 2 «Связать с планировщиком»: чем занят агент, по полям не
 * видно (или выбран «Салон», а привязать не вышло), и свой салон есть.
 */
export function offersPlanner(agent: AgentTemplate, shown: TemplateKey | null, hasSalon: boolean): boolean {
  return hasSalon && !agent.salonLinked && (shown === null || shown === 'salon')
}

/**
 * Шаг из адреса с поправкой на салон. chosenNow: шаблон «Салон» записан прямо
 * сейчас, и «О вас» надо перечитать с данными салона, даже если оно заполнено.
 */
export function openingStep(requested: SetupStep | null, o: { chosenNow: boolean; offer: boolean }): SetupStep | null {
  return o.chosenNow ? 2 : requested ?? (o.offer ? 2 : null)
}

/**
 * Черновики для «Подключить агента» на /salon. resume: уже агент этого салона,
 * открываем сразу. offer: непривязанные, про которые решает владелец
 * (магазин и услуги видны по полям, это другое дело).
 */
export function salonDraft(agents: ListedAgent[] | undefined): { resume: string | null; offer: DraftOffer[] } {
  const drafts = (Array.isArray(agents) ? agents : []).filter(a => a.isDraft)
  const linked = drafts.find(a => a.template === 'salon')
  if (linked) return { resume: linked.id, offer: [] }
  return { resume: null, offer: drafts.filter(a => a.template !== 'shop' && a.template !== 'services').map(a => ({ id: a.id, name: a.name, createdAt: a.createdAt })) }
}
