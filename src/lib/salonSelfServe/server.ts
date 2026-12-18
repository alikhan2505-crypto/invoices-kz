import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { NextRequest } from 'next/server'

// Служебный клиент и пользователь из Bearer-токена для маршрутов самостоятельного салона.
// Клиент создаётся лениво: импорт файла в тестах не требует ключей окружения.
let client: SupabaseClient | null = null

export function serviceDb(): SupabaseClient {
  if (!client) client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  return client
}

export async function userIdFromRequest(req: NextRequest): Promise<string | null> {
  const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim()
  if (!token) return null
  const { data, error } = await serviceDb().auth.getUser(token)
  if (error) return null
  return data.user?.id ?? null
}
