import { publicQuotationSchema } from './public-schema.ts';
import { today } from '../format.ts';
import { z } from 'zod';
export interface PublicRpc {
  (token: string): Promise<{ data: unknown; error: unknown }>;
}
/** A single allowlist boundary for HTML, JSON, email and PDF. */
export async function loadPublicQuotation(token: string, rpc: PublicRpc) {
  if (!z.string().uuid().safeParse(token).success) return null;
  const { data, error } = await rpc(token);
  if (error) throw new Error('PUBLIC_QUOTATION_UNAVAILABLE');
  if (!data) return null;
  const quote = publicQuotationSchema.parse(data);
  if (!['APPROVED', 'SENT', 'ACCEPTED'].includes(quote.status) || quote.valid_until < today()) return null;
  return quote;
}
