import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'

// Служебный клиент и пользователь из Bearer-токена для /api/cabinet-hints (как в
// src/lib/salonSelfServe/server.ts). Клиент создаётся лениво: импорт в тестах не требует ключей.
let client: SupabaseClient | null = null

export function hintsDb(): SupabaseClient {
  if (!client) client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  return client
}

export interface HintsUser { id: string; email: string | null }

export async function hintsUser(req: NextRequest): Promise<HintsUser | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const { data, error } = await hintsDb().auth.getUser(token)
  if (error || !data.user?.id) return null
  return { id: data.user.id, email: data.user.email ?? null }
}

export async function hintsUserId(req: NextRequest): Promise<string | null> {
  return (await hintsUser(req))?.id ?? null
}
