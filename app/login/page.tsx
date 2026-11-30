import { redirect } from 'next/navigation';
import { createSupabaseServerClient, hasSupabase } from '@/lib/supabase/server';
import LoginForm from './form';
export const dynamic = 'force-dynamic';
export default async function Login() {
  if (!hasSupabase()) redirect('/demo');
  const client = await createSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();
  if (user) redirect('/quotes');
  return <LoginForm />;
}
