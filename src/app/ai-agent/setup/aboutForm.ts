import type { TemplateKey } from '@/lib/aiAgent/agentTemplates'
import { composeDescription, mentionsField, parseDescription, type BusinessProfile } from '@/lib/aiAgent/businessProfile'
import { salonPhoneDisplay, storedSalonPhone } from '@/lib/planner/bookingForm'

// Форма шага 2 «О вас» без React: чем заполнить поля и что из них сохранить.

export type AboutForm = BusinessProfile & { name: string }
export type SalonInfo = { name: string; phone: string; address: string; hours: string; services: number; masters: number }
export type AgentText = { name: string; businessDescription: string; salonLinked: boolean }
export type FormSource = { agent: AgentText; salon: SalonInfo | null; prefill: { companyName: string; phone: string } }

export const EMPTY_FORM: AboutForm = { name: '', phone: '', address: '', hours: '', text: '' }

// = default колонки ai_agents.name: названием бизнеса не считается.
const DEFAULT_AGENT_NAME = 'Ассистент'

export function formFromAgent(agent: AgentText): AboutForm {
  const saved = parseDescription(agent.businessDescription)
  return { ...saved, phone: salonPhoneDisplay(saved.phone), name: agent.name === DEFAULT_AGENT_NAME ? '' : agent.name }
}

// Форма и то, что в неё подставил мастер (filled): подставленное владелец ещё не
// подтвердил, поэтому оно уступает данным салона и при уходе не сохраняется.
export type AboutState = { form: AboutForm; filled: Partial<AboutForm> }
export const EMPTY_ABOUT: AboutState = { form: EMPTY_FORM, filled: {} }

const FORM_FIELDS = ['name', 'phone', 'address', 'hours', 'text'] as const

/** Только набранное владельцем и сохранённое раньше, без подстановок мастера. */
export function typedOnly({ form, filled }: AboutState): AboutForm {
  const out = { ...form }
  for (const f of FORM_FIELDS) if (filled[f] && filled[f] === form[f]) out[f] = ''
  return out
}

// Подстановка только в пустые поля: салон из планировщика, иначе профиль. То,
// что уже названо строкой в свободном тексте, второй раз не пишем.
// saved: «О вас» уже сохраняли, пустое поле владелец оставил пустым сам.
// justLinked: салон связали только что, тогда его данные подставляем один раз и
// в сохранённое, а телефон из профиля уступает телефону салона.
export function fillForm(prev: AboutState, l: FormSource, template: TemplateKey | null, o: { saved: boolean; justLinked: boolean }): AboutState {
  const salon = template === 'salon' ? l.salon : null
  // Связанный салон не прочитался: личный телефон за него не подставляем.
  if (template === 'salon' && l.agent.salonLinked && !salon) return prev
  if (o.saved && !o.justLinked) return prev
  const base = typedOnly(prev)
  const profilePhone = storedSalonPhone(l.prefill.phone)
  if (o.justLinked && salon?.phone && profilePhone && storedSalonPhone(base.phone) === profilePhone) base.phone = ''
  const from = {
    name: salon?.name || l.prefill.companyName,
    phone: salonPhoneDisplay(salon?.phone || (o.saved ? '' : l.prefill.phone)),
    address: salon?.address || '',
    // Часы связанного салона агент читает из планировщика: копия устарела бы.
    hours: l.agent.salonLinked ? '' : salon?.hours || '',
  }
  const pick = (field: 'phone' | 'address' | 'hours') => (base[field].trim() || mentionsField(base.text, field) ? base[field] : from[field])
  // Своё название планировщик не заменяет. Уступает только автоматическое: его
  // подставили из профиля до появления салона (сервер режет его до 120 знаков).
  const ownName = base.name.trim() && !(salon?.name && base.name.trim() === l.prefill.companyName.slice(0, 120).trim())
  const form = { ...base, name: ownName ? base.name : from.name.slice(0, 120), phone: pick('phone'), address: pick('address'), hours: pick('hours') }
  const filled: Partial<AboutForm> = {}
  for (const f of FORM_FIELDS) if (form[f] !== base[f]) filled[f] = form[f]
  return { form, filled }
}

/** Описание для агента. plannerHours: часы связанного салона (их агент читает сам). */
export function describeForm(f: AboutForm, plannerHours = ''): string {
  return composeDescription({ phone: storedSalonPhone(f.phone), address: f.address, hours: plannerHours ? '' : f.hours, text: f.text })
}
