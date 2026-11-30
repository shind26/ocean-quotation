import { timingSafeEqual } from 'node:crypto';
import { publicQuotationSchema } from './quotations/public-schema.ts';
export const PRIVATE_HEADERS = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff' };
export function json(body: unknown, status = 200) { return Response.json(body, { status, headers: PRIVATE_HEADERS }); }
export function authorizedCron(request: Request, secret: string | undefined) {
  if (!secret || secret.length < 32) return false;
  const actual = Buffer.from(request.headers.get('authorization') ?? '');
  const expected = Buffer.from(`Bearer ${secret}`);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
export function trustedOrigin(request: Request, appUrl: string) {
  try { return request.headers.get('origin') === new URL(appUrl).origin; } catch { return false; }
}
export function createPublicGet(load: (token: string) => Promise<unknown>) {
  return async (_request: Request, context: { params: Promise<{ token: string }> }) => {
    try {
      const quote = await load((await context.params).token);
      return quote ? json(publicQuotationSchema.parse(quote)) : json({ error: 'NOT_FOUND' }, 404);
    } catch { return json({ error: 'QUOTE_UNAVAILABLE' }, 503); }
  };
}
