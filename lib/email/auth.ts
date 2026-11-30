import 'server-only';
import { createSupabaseServerClient, hasSupabase } from '../supabase/server';
export async function emailUser() {
  if (!hasSupabase()) return null;
  const client = await createSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();
  return user ? { id: user.id, email: user.email } : null;
}
