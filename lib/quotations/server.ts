import 'server-only';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import type { Company } from './schema';
export async function requireUser() {
  const client = await createSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user) redirect('/login');
  return { client, user };
}
export function companyIdentity(): Company {
  return { name: process.env.COMPANY_NAME || 'OceanQuote', address: process.env.COMPANY_ADDRESS || '', email: process.env.COMPANY_EMAIL || '' };
}
export const isUuid = (value: string) => z.string().uuid().safeParse(value).success;
