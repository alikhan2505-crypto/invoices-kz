import { createClient, type SupabaseClient } from '@supabase/supabase-js'

// Сервисный клиент для чтения tool_events в публичных маршрутах (только сервер).
let db: SupabaseClient | null = null
export function toolEventsDb(): SupabaseClient {
  if (!db) db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  return db
}
