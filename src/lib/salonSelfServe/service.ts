import type { SupabaseClient } from '@supabase/supabase-js'
import type { SalonData } from '@/lib/salonSites/types'
import { slugWithSuffix } from './slug'

// Свой салон владельца в самостоятельном пути: та же строка salon_sites, что у салонов админа,
// только owner_profile_id = created_by = пользователь и без сайта (status draft, pattern classic).

export type OwnSalon = { id: string; slug: string; salon: SalonData; status: 'draft' | 'published'; crm_org_id: string | null }
export type CreateResult = { ok: true; site: { id: string; slug: string } } | { ok: false; error: 'already_has_salon' | 'slug_taken' }

const OWN_COLUMNS = 'id, slug, salon, status, crm_org_id'

export async function findOwnSalon(db: SupabaseClient, userId: string): Promise<OwnSalon | null> {
  const { data, error } = await db
    .from('salon_sites')
    .select(OWN_COLUMNS)
    .eq('owner_profile_id', userId)
    .order('created_at', { ascending: true })
    .limit(1)
  if (error) throw new Error(error.message)
  return ((data ?? [])[0] as OwnSalon | undefined) ?? null
}

export async function findOwnSalonBySlug(db: SupabaseClient, userId: string, slug: string): Promise<{ id: string; slug: string } | null> {
  const { data, error } = await db
    .from('salon_sites')
    .select('id, slug')
    .eq('owner_profile_id', userId)
    .eq('slug', slug)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return (data as { id: string; slug: string } | null) ?? null
}

export async function createSalon(
  db: SupabaseClient,
  userId: string,
  input: { slug: string; slugFromUser: boolean; salon: SalonData },
): Promise<CreateResult> {
  if (await findOwnSalon(db, userId)) return { ok: false, error: 'already_has_salon' }
  // Адрес, набранный человеком, берём ровно как есть; собранный из названия при занятости
  // пробуем с цифрой: base-2 … base-9.
  const candidates = input.slugFromUser
    ? [input.slug]
    : [input.slug, ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => slugWithSuffix(input.slug, n))]
  for (const slug of candidates) {
    const { data, error } = await db
      .from('salon_sites')
      .insert({ slug, salon: input.salon, pattern: 'classic', status: 'draft', created_by: userId, owner_profile_id: userId })
      .select('id, slug')
      .single()
    if (error) {
      if (error.code === '23505') continue
      throw new Error(error.message)
    }
    const site = data as { id: string; slug: string }
    // Два одновременных «Готово» одного аккаунта прошли проверку выше оба. Оставляем самый
    // ранний салон, свой лишний удаляем: правило «один салон на аккаунт» держится без миграции.
    const { data: mine, error: mineErr } = await db
      .from('salon_sites')
      .select('id')
      .eq('owner_profile_id', userId)
      .order('created_at', { ascending: true })
      .order('id', { ascending: true })
    if (mineErr) throw new Error(mineErr.message)
    const ids = ((mine ?? []) as { id: string }[]).map((r) => r.id)
    if (ids.length > 1 && ids[0] !== site.id) {
      await db.from('salon_sites').delete().eq('id', site.id)
      return { ok: false, error: 'already_has_salon' }
    }
    return { ok: true, site }
  }
  return { ok: false, error: 'slug_taken' }
}

export async function updateSalon(db: SupabaseClient, userId: string, salon: SalonData): Promise<boolean> {
  const own = await findOwnSalon(db, userId)
  if (!own) return false
  // Анкета не показывает поля сайта (адрес, отзывы, координаты, описание): их сохраняем как были.
  const merged: SalonData = {
    ...own.salon,
    name: salon.name,
    city: salon.city,
    phone: salon.phone,
    services: salon.services,
    masters: salon.masters,
    masterCategories: salon.masterCategories,
    workingHours: salon.workingHours,
    ...(salon.breakMinutes === undefined ? {} : { breakMinutes: salon.breakMinutes }),
  }
  const { data, error } = await db
    .from('salon_sites')
    .update({ salon: merged, updated_at: new Date().toISOString() })
    .eq('id', own.id)
    .eq('owner_profile_id', userId)
    .select('id')
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown[]).length > 0
}
