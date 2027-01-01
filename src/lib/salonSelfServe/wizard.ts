import { breakMinutesOf } from '@/lib/aiAgent/freeSlots'
import type { SalonData, SalonMasterCategory, SalonService } from '@/lib/salonSites/types'

// Анкета самостоятельного салона (мастер /salon/new и правка /salon/settings) → SalonData.
// Строка уходит в базу и в промпт агента салона, поэтому длины ограничены здесь, на сервере.
export const LIMITS = {
  name: 80, city: 60, phone: 20, services: 60, serviceName: 80, masters: 30, masterName: 40, hours: 120, breakMinutes: 120,
} as const

export type WizardService = { name: string; price: string; duration: string }
export type WizardMaster = { name: string; services: string[] }
export type WizardInput = {
  name: string
  city: string
  phone: string
  services: WizardService[]
  masters: WizardMaster[]
  workingHours: string
  breakMinutes: string
}
export type WizardError = 'bad_name' | 'bad_services' | 'bad_field'

export type SalonPresetKey = 'nails' | 'hair' | 'brows' | 'barber'

// Заготовки услуг: человек нажимает тип салона и правит строки, а не печатает с нуля.
// Названия на русском: это данные салона, владелец их меняет как хочет.
export const SERVICE_PRESETS: Record<SalonPresetKey, WizardService[]> = {
  nails: [
    { name: 'Маникюр', price: '6000', duration: '60' },
    { name: 'Маникюр с покрытием', price: '9000', duration: '90' },
    { name: 'Педикюр', price: '10000', duration: '90' },
  ],
  hair: [
    { name: 'Женская стрижка', price: '8000', duration: '60' },
    { name: 'Окрашивание', price: '20000', duration: '150' },
    { name: 'Укладка', price: '6000', duration: '45' },
  ],
  brows: [
    { name: 'Коррекция бровей', price: '4000', duration: '30' },
    { name: 'Окрашивание бровей', price: '4000', duration: '30' },
    { name: 'Ламинирование ресниц', price: '10000', duration: '60' },
  ],
  barber: [
    { name: 'Мужская стрижка', price: '5000', duration: '45' },
    { name: 'Стрижка бороды', price: '3000', duration: '30' },
    { name: 'Стрижка и борода', price: '7000', duration: '60' },
  ],
}

export function emptyWizard(): WizardInput {
  return { name: '', city: '', phone: '', services: [{ name: '', price: '', duration: '' }], masters: [], workingHours: '', breakMinutes: String(breakMinutesOf(undefined)) }
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const obj = (v: unknown) => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})

/** Категории планировщика: услуга → мастера, которые её делают. Услуги без мастеров не попадают. */
export function buildMasterCategories(services: SalonService[], masters: WizardMaster[]): SalonMasterCategory[] {
  return services
    .map((s) => ({ name: s.name, masters: masters.filter((m) => m.services.includes(s.name)).map((m) => m.name) }))
    .filter((c) => c.masters.length > 0)
}

export function parseWizardInput(body: unknown): { ok: true; salon: SalonData } | { ok: false; error: WizardError } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return { ok: false, error: 'bad_name' }
  const raw = body as Record<string, unknown>

  const name = str(raw.name)
  if (!name || name.length > LIMITS.name) return { ok: false, error: 'bad_name' }
  const city = str(raw.city)
  const phone = str(raw.phone)
  const workingHours = str(raw.workingHours)
  if (city.length > LIMITS.city || phone.length > LIMITS.phone || workingHours.length > LIMITS.hours) {
    return { ok: false, error: 'bad_field' }
  }
  // Поля нет (страница открыта до обновления): сохранённый перерыв не трогаем. Пустое: вернуть обычный.
  const breakText = str(raw.breakMinutes)
  if (raw.breakMinutes !== undefined && (typeof raw.breakMinutes !== 'string' || (breakText !== '' && (!/^\d{1,3}$/.test(breakText) || Number(breakText) > LIMITS.breakMinutes)))) {
    return { ok: false, error: 'bad_field' }
  }

  const rawServices = Array.isArray(raw.services) ? raw.services : []
  if (rawServices.length > LIMITS.services) return { ok: false, error: 'bad_services' }
  const services: SalonService[] = []
  const seen = new Set<string>()
  for (const item of rawServices) {
    const s = obj(item)
    const serviceName = str(s.name)
    if (!serviceName) continue // пустая строка формы
    const price = str(s.price).replace(/\s+/g, '')
    const duration = str(s.duration).replace(/\s+/g, '')
    if (serviceName.length > LIMITS.serviceName || !/^\d{1,12}$/.test(price) || (duration !== '' && !/^\d{1,4}$/.test(duration))) {
      return { ok: false, error: 'bad_services' }
    }
    const key = serviceName.toLowerCase()
    if (seen.has(key)) return { ok: false, error: 'bad_services' }
    seen.add(key)
    services.push(duration ? { name: serviceName, price, duration } : { name: serviceName, price })
  }
  if (services.length === 0) return { ok: false, error: 'bad_services' }

  const rawMasters = Array.isArray(raw.masters) ? raw.masters : []
  if (rawMasters.length > LIMITS.masters) return { ok: false, error: 'bad_field' }
  const serviceNames = new Set(services.map((s) => s.name))
  const masters: WizardMaster[] = []
  for (const item of rawMasters) {
    const m = obj(item)
    const masterName = str(m.name)
    if (!masterName) continue
    if (masterName.length > LIMITS.masterName) return { ok: false, error: 'bad_field' }
    const masterServices = Array.isArray(m.services) ? m.services.map(str).filter((x) => serviceNames.has(x)) : []
    masters.push({ name: masterName, services: masterServices })
  }

  const masterCategories = buildMasterCategories(services, masters)
  const salon: SalonData = { name, city, address: '', phone, services }
  if (masters.length) salon.masters = masters.map((m) => m.name)
  if (masterCategories.length) salon.masterCategories = masterCategories
  if (workingHours) salon.workingHours = workingHours
  if (raw.breakMinutes !== undefined) salon.breakMinutes = breakMinutesOf(breakText)
  return { ok: true, salon }
}

/** Обратное преобразование для правки: SalonData → поля формы. */
export function wizardFromSalon(salon: SalonData): WizardInput {
  const categories = salon.masterCategories ?? []
  return {
    name: salon.name ?? '',
    city: salon.city ?? '',
    phone: salon.phone ?? '',
    services: (salon.services ?? []).map((s) => ({ name: s.name, price: s.price, duration: s.duration ?? '' })),
    masters: (salon.masters ?? []).map((name) => ({
      name,
      services: categories.filter((c) => c.masters.includes(name)).map((c) => c.name),
    })),
    workingHours: salon.workingHours ?? '',
    breakMinutes: String(breakMinutesOf(salon.breakMinutes)),
  }
}
