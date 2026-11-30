import { notFound } from 'next/navigation';
import CustomerView from '@/components/CustomerView';
import { loadPublicQuotation } from '@/lib/quotations/public-query';
import { createPublicClient, hasSupabase } from '@/lib/supabase/server';
import { companyIdentity, isUuid } from '@/lib/quotations/server';
export const dynamic = 'force-dynamic';
export default async function PublicQuote({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isUuid(token) || !hasSupabase()) notFound();
  // Never query internal tables for this route. The anonymous RPC selects selling data only.
  const quote = await loadPublicQuotation(token, async p_token => createPublicClient().rpc('get_public_quotation', { p_token }));
  if (!quote) notFound();
  return <main className="customer-page"><CustomerView quotation={quote} company={companyIdentity()} /></main>;
}
