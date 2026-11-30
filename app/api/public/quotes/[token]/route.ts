import { createPublicGet } from '@/lib/api-security';
import { loadPublicQuotation } from '@/lib/quotations/public-query';
import { createPublicClient, hasSupabase } from '@/lib/supabase/server';
export const dynamic = 'force-dynamic';
export const GET = createPublicGet(async token => {
  if (!hasSupabase()) return null;
  return loadPublicQuotation(token, async p_token => createPublicClient().rpc('get_public_quotation', { p_token }));
});
