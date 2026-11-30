'use server';
import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { z } from 'zod';
export async function signIn(_state: { error: string }, form: FormData) {
  const parsed = z.object({ email: z.string().email(), password: z.string().min(1) }).safeParse(Object.fromEntries(form));
  if (!parsed.success) return { error: 'Nhập email và mật khẩu hợp lệ.' };
  const client = await createSupabaseServerClient();
  const { error } = await client.auth.signInWithPassword(parsed.data);
  if (error) return { error: 'Không đăng nhập được. Kiểm tra tài khoản và mật khẩu.' };
  redirect('/quotes');
}
export async function signOut() { const client = await createSupabaseServerClient(); await client.auth.signOut(); redirect('/login'); }
