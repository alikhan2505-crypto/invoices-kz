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

// Подстановка только в пустые поля: салон из планировщика, иначе профиль. То,
// что уже названо строкой в свободном тексте, второй раз не пишем.
export function fillEmpty(form: AboutForm, l: FormSource, template: TemplateKey | null): AboutForm {
  // «О вас» уже сохраняли: пустое поле владелец оставил пустым сам.
  if (l.agent.businessDescription.trim()) return form
  const salon = template === 'salon' ? l.salon : null
  const from = {
    name: salon?.name || l.prefill.companyName,
    phone: salonPhoneDisplay(salon?.phone || l.prefill.phone),
    address: salon?.address || '',
    // Часы связанного салона агент читает из планировщика: копия устарела бы.
    hours: l.agent.salonLinked ? '' : salon?.hours || '',
  }
  const pick = (field: 'phone' | 'address' | 'hours') => (form[field].trim() || mentionsField(form.text, field) ? form[field] : from[field])
  // Название из профиля, подставленное до появления салона, уступает названию салона.
  const ownName = form.name.trim() && !(salon?.name && form.name.trim() === l.prefill.companyName)
  return { ...form, name: ownName ? form.name : from.name.slice(0, 120), phone: pick('phone'), address: pick('address'), hours: pick('hours') }
}

/** Описание для агента. plannerHours: часы связанного салона (их агент читает сам). */
export function describeForm(f: AboutForm, plannerHours = ''): string {
  return composeDescription({ phone: storedSalonPhone(f.phone), address: f.address, hours: plannerHours ? '' : f.hours, text: f.text })
}
