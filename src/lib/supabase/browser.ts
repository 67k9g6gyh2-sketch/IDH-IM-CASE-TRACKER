import { createBrowserClient } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';

let client: SupabaseClient | undefined;

/**
 * The one Supabase client the app uses. It acts as the signed-in user, so every read and write is checked by the
 * database's row-level security and workflow functions; the browser holds no extra privileges.
 */
export function supabase(): SupabaseClient {
  if (!client) client = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
  return client;
}
