import { authenticatedEmailPost, sendInputSchema } from '@/lib/email/http';
import { emailUser } from '@/lib/email/auth';
import { emailRuntime } from '@/lib/email/runtime';
import { EMAIL_QUOTE_COLUMNS, emailQuoteSchema, localDate } from '@/lib/email/scheduling';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { deliveryKey } from '@/lib/email/delivery';
import { json } from '@/lib/api-security';
import type { EmailEnvelope } from '@/lib/email/templates';
export const runtime = 'nodejs';
export const maxDuration = 60;
export const POST = authenticatedEmailPost(sendInputSchema, {
  appUrl: () => process.env.APP_URL ?? '', authenticate: emailUser,
  run: async ({ quotation_id }, user) => {
    // The session/RLS client must establish ownership BEFORE the service key is used.
    const session = await createSupabaseServerClient();
    const { data, error } = await session.from('quotations').select(EMAIL_QUOTE_COLUMNS).eq('id', quotation_id).eq('owner_id', user.id).maybeSingle();
    if (error) return json({ error: ['42703','42883','PGRST202'].includes(error.code)?'EMAIL_SCHEMA_MISSING':'QUOTE_UNAVAILABLE' }, 503);
    if (!data) return json({ error: 'NOT_FOUND' }, 404);
    const quote = emailQuoteSchema.parse(data);
    if (!['APPROVED','SENT'].includes(quote.status) || !quote.public_enabled || quote.valid_until < localDate(new Date())) {
      return json({ error: 'QUOTE_NOT_READY', message: 'Duyệt báo giá còn hạn và bật chia sẻ trước khi gửi.' }, 409);
    }
    const runtime = emailRuntime();
    if (!runtime) return json({ error: 'EMAIL_DISABLED' }, 503);
    const publicQuote = await runtime.publicQuote(quote.public_token);
    if (!publicQuote) return json({ error: 'QUOTE_NOT_READY' }, 409);
    const envelope: EmailEnvelope = { kind: 'MANUAL', company: runtime.config.company, from: runtime.config.from,
      recipient: quote.customer_email, quotation: publicQuote, quoteUrl: `${runtime.config.appUrl}/q/${quote.public_token}` };
    const state = await runtime.deliver(deliveryKey(`manual/${quotation_id}`, quote.customer_email, envelope), quotation_id, envelope, quote, 'customer');
    if (state !== 'sent' && state !== 'already_sent') return json({ error: 'DELIVERY_DEFERRED', state }, state === 'failed' ? 503 : 409);
    if (quote.status === 'APPROVED') await runtime.client.from('quotations').update({ status: 'SENT' }).eq('id', quote.id).eq('updated_at', quote.updated_at).eq('status','APPROVED');
    return json({ ok: true, state });
  },
});
