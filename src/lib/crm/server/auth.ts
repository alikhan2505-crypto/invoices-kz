// src/lib/crm/server/auth.ts
// Вход в маршруты /api/crm/*: Bearer-токен → пользователь → profiles.is_admin. Пока продукт закрыт
// до проверки основателем, is_admin проверяется в каждом маршруте. Клиенты Supabase создаёт только
// этот модуль: остальные серверные модули CRM получают клиента аргументом (и легко тестируются).

import { NextRequest, NextResponse } from 'next/server'
import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js'
import { activeRoles, hasAnyRole } from './membership'

const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
const supabaseAuth = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!)

export async function requireCrmUser(
  req: NextRequest,
): Promise<{ user: User; admin: SupabaseClient } | NextResponse> {
  const token = /^Bearer (.+)$/.exec(req.headers.get('authorization') ?? '')?.[1]
  const { data: { user } } = token
    ? await supabaseAuth.auth.getUser(token)
    : { data: { user: null } }
  if (!user) return NextResponse.json({ error: 'unauthorized' }, { status: 401 })

  const { data: profile, error } = await admin.from('profiles').select('is_admin').eq('id', user.id).maybeSingle()
  if (error) {
    console.error('crm: profile read failed:', error.message)
    return NextResponse.json({ error: 'internal' }, { status: 500 })
  }
  if (profile?.is_admin !== true) return NextResponse.json({ error: 'forbidden' }, { status: 403 })
  return { user, admin }
}

/** Роли пользователя, если среди них есть хотя бы одна из разрешённых; иначе null. */
export async function requireOrgRole(
  client: SupabaseClient,
  orgId: string,
  userId: string,
  allowed: readonly string[],
): Promise<string[] | null> {
  const roles = await activeRoles(client, orgId, userId)
  return roles && hasAnyRole(roles, allowed) ? roles : null
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
