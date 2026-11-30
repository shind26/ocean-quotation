import { redirect } from 'next/navigation';
import { hasSupabase } from '@/lib/supabase/server';
export const dynamic = 'force-dynamic';
export default function InternalLayout({ children }: { children: React.ReactNode }) {
  if (!hasSupabase()) redirect('/demo');
  return children;
}
