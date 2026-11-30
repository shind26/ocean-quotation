import 'server-only';
import { cookies } from 'next/headers';
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { createClient } from '@supabase/supabase-js';
export const hasSupabase = () => !!(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
export async function createSupabaseServerClient() {
  if (!hasSupabase()) throw new Error('Supabase is not configured');
  const store = await cookies();
  return createServerClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    cookies: { getAll: () => store.getAll(), setAll: (changes: { name: string; value: string; options: CookieOptions }[]) => {
      try { changes.forEach(({ name, value, options }) => store.set(name, value, options)); }
      catch { /* Read-only Server Component; middleware persists refreshed cookies. */ }
    } },
  });
}
export function createPublicClient() {
  if (!hasSupabase()) throw new Error('Supabase is not configured');
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
