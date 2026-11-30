import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { z } from 'zod';
import { createPublicClient } from '../supabase/server';
import { companyIdentity } from '../quotations/server';
import { loadPublicQuotation } from '../quotations/public-query';
import { EMAIL_QUOTE_COLUMNS, emailQuoteSchema, scheduleSchema, currentPeriod, localDate, type EmailQuote, type EmailSchedule } from './scheduling';
import { deliverEmail, type Reservation } from './delivery';
import { renderQuotationPdf } from './pdf';
import type { EmailEnvelope } from './templates';
import type { CronPorts } from './cron-engine';
import { emailConfig } from './config';
import { EmailFailure, classifyResendError } from './errors';

export function emailRuntime() {
  const config = emailConfig();
  if (!config) return null;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) throw new EmailFailure('EMAIL_DATABASE_MISSING');
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: (url, init) => fetch(url, {
      ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(8000)]) : AbortSignal.timeout(8000),
    }) } });
  const resend = new Resend(config.RESEND_API_KEY);
  const company = companyIdentity();
  const appUrl = new URL(config.APP_URL).origin;
  const quote = async (id: string) => {
    const { data, error } = await client.from('quotations').select(EMAIL_QUOTE_COLUMNS).eq('id', id).maybeSingle();
    if (error) throw new Error('EMAIL_QUOTE_QUERY_FAILED');
    return data ? emailQuoteSchema.parse(data) : null;
  };
  const publicQuote = (token: string) => loadPublicQuotation(token, async p_token => createPublicClient().rpc('get_public_quotation', { p_token }));
  const deliver = async (key: string, quoteId: string, envelope: EmailEnvelope, expected: EmailQuote, mode: 'customer' | 'reminder', schedule?: EmailSchedule) => {
    let failure:unknown;
    const state=await deliverEmail(key, quoteId, envelope, {
    onFailure:error=>{failure=error;},
    reserve: async (p_key, p_quotation_id, p_kind, p_recipient, p_payload) => {
      const { data, error } = await client.rpc('reserve_email_delivery', { p_key, p_quotation_id, p_kind, p_recipient, p_payload, p_daily_limit: config.EMAIL_DAILY_LIMIT });
      if (error) throw new EmailFailure(['PGRST202','42883','42703'].includes(error.code)?'EMAIL_SCHEMA_MISSING':'EMAIL_DATABASE_ACCESS');
      return z.discriminatedUnion('state', [
        z.object({ state: z.literal('ready'), lease: z.string().uuid(), payload: z.unknown() }),
        z.object({ state: z.enum(['sent','busy','review','quota']) }),
      ]).parse(data) as Reservation;
    },
    finish: async (p_key, p_lease, p_success, p_resend_id) => {
      const { data, error } = await client.rpc('finish_email_delivery', { p_key, p_lease, p_success, p_resend_id: p_resend_id ?? null });
      if (error || data !== true) throw new EmailFailure('EMAIL_DELIVERY_RECORD_FAILED');
    },
    pdf: async (quote,company)=>{
      try{return await renderQuotationPdf(quote,company);}catch{throw new EmailFailure('EMAIL_PDF_FAILED');}
    },
    stillEligible: async () => {
      if (schedule) {
        const { data, error } = await client.from('email_schedules').select('id').eq('id', schedule.id).eq('enabled', true).eq('updated_at', schedule.updated_at).maybeSingle();
        if (error || !data) return false;
      }
      const current = await quote(quoteId);
      if (!current || current.owner_id !== expected.owner_id || current.updated_at !== expected.updated_at) return false;
      if (mode === 'reminder') return true;
      const valid = current.public_enabled && current.valid_until >= localDate(new Date());
      if (!valid || (envelope.kind === 'RATE_UPDATE' ? current.status !== 'APPROVED' : !['APPROVED','SENT'].includes(current.status))) return false;
      return !!await publicQuote(current.public_token);
    },
    send: async (message, idempotencyKey) => {
      const { data, error } = await resend.emails.send(message, { idempotencyKey, signal: AbortSignal.timeout(8000) });
      if (error) throw new EmailFailure(classifyResendError(error));
      if (!data) throw new EmailFailure('RESEND_REJECTED');
      // Keep below the default Resend request-rate limit; each customer gets a
      // separate message so recipient lists are never disclosed to other customers.
      await new Promise(resolve => setTimeout(resolve, 600));
      return data.id;
    },
    });
    if(state==='failed' && failure instanceof EmailFailure)throw failure;
    return state;
  };
  const advance: CronPorts['advance'] = async (schedule: EmailSchedule, nextRun, disable, sent, expected) => {
    const { data, error } = await client.from('email_schedules').update({ next_run_at: nextRun,
      enabled: !disable, ...(sent ? { last_sent_at: new Date().toISOString(), ...(schedule.mode === 'RATE_UPDATE' ? {
        last_sent_period_start: currentPeriod(schedule.rate_period_start!, schedule.cadence!, localDate(new Date())).start,
      } : {}) } : {}) })
      .eq('id', schedule.id).eq('updated_at', schedule.updated_at).select('id').maybeSingle();
    if (error) throw new Error('EMAIL_SCHEDULE_UPDATE_FAILED');
    if (!data) return;
    // Only transition the exact revision after all recipients have succeeded.
    if (sent && expected?.status === 'APPROVED') await client.from('quotations').update({ status: 'SENT' }).eq('id', expected.id).eq('updated_at', expected.updated_at).eq('status', 'APPROVED');
  };
  const ports: CronPorts = {
    quote, publicQuote, deliver, advance,
    due: async () => {
      const { data, error } = await client.from('email_schedules').select('id,quotation_id,owner_id,mode,cadence,recipients,internal_reminder_email,next_run_at,rate_period_start,enabled,updated_at')
        .eq('enabled', true).lte('next_run_at', new Date().toISOString()).order('next_run_at').limit(5);
      if (error) throw new Error('EMAIL_SCHEDULE_QUERY_FAILED');
      return z.array(scheduleSchema).parse(data);
    },
  };
  return { ports, client, quote, publicQuote, deliver, config: { appUrl, from: config.EMAIL_FROM, company } };
}
