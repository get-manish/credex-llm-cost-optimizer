import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getConfig } from "@/server/config";

let adminClient: SupabaseClient | null = null;
let anonClient: SupabaseClient | null = null;
let adminCacheKey = "";

/**
 * Server-only Supabase client using the service-role key. Never import this
 * module from client components. Returns null when not configured.
 */
export function getSupabaseAdmin(): SupabaseClient | null {
  const config = getConfig();
  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_ROLE_KEY) return null;
  const key = `${config.SUPABASE_URL}:${config.SUPABASE_SERVICE_ROLE_KEY.slice(0, 8)}`;
  if (adminClient && adminCacheKey === key) return adminClient;
  adminClient = createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  adminCacheKey = key;
  return adminClient;
}

/** Public anon client for read-only checks; not used for lead writes. */
export function getSupabaseAnon(): SupabaseClient | null {
  const config = getConfig();
  if (!config.SUPABASE_URL || !config.SUPABASE_ANON_KEY) return null;
  if (anonClient) return anonClient;
  anonClient = createClient(config.SUPABASE_URL, config.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return anonClient;
}

export function resetSupabaseClientsForTests(): void {
  adminClient = null;
  anonClient = null;
  adminCacheKey = "";
}
