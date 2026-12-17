import 'server-only';
import { createClient } from '@supabase/supabase-js';

/**
 * Service-role client: bypasses row-level security. Use ONLY in server code, ONLY after the caller's
 * role has been checked with their own session, and ONLY for account administration.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Account administration is not configured on this server.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
