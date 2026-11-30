import { redirect } from 'next/navigation';
import { hasSupabase } from '@/lib/supabase/server';
export const dynamic = 'force-dynamic';
export default function Home() { redirect(hasSupabase() ? '/quotes' : '/demo'); }
