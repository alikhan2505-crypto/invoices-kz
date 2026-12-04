// src/lib/crm/server/membership.ts
// Роли пользователя в организации служебным клиентом. Организацию маршрут берёт из документа
// в базе или сверяет с членством, а не доверяет присланному org_id.

import type { SupabaseClient } from '@supabase/supabase-js'

/** Роли активного участника; null, если активного членства нет. */
export async function activeRoles(
  admin: SupabaseClient,
  orgId: string,
  userId: string,
): Promise<string[] | null> {
  const { data, error } = await admin
    .from('crm_org_members')
    .select('roles')
    .eq('org_id', orgId)
    .eq('user_id', userId)
    .eq('status', 'active')
    .maybeSingle()
  if (error) throw new Error(error.message)
  return data ? (data.roles as string[]) : null
}

export function hasAnyRole(roles: readonly string[], allowed: readonly string[]): boolean {
  return roles.some((r) => allowed.includes(r))
}

/** LEDGER_WRITE из плана: проводить и отменять проведение. */
export const LEDGER_WRITE = ['owner', 'accountant'] as const
/** CP_WRITE из плана: вести контрагентов. */
export const CP_WRITE = ['owner', 'admin', 'accountant', 'sales'] as const
