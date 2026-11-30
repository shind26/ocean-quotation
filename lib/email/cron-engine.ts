import { deliveryKey, type DeliveryState } from './delivery.ts';
import { planSchedule, addDays, atEight, localDate, type EmailQuote, type EmailSchedule } from './scheduling.ts';
import type { EmailEnvelope } from './templates.ts';
import type { PublicQuotation, Company } from '../quotations/public-schema.ts';
export interface CronPorts {
  due(): Promise<EmailSchedule[]>;
  quote(id: string): Promise<EmailQuote | null>;
  publicQuote(token: string): Promise<PublicQuotation | null>;
  deliver(key: string, quoteId: string, envelope: EmailEnvelope, expected: EmailQuote, mode: 'customer' | 'reminder', schedule?: EmailSchedule): Promise<DeliveryState>;
  advance(schedule: EmailSchedule, nextRun: string, disable: boolean, sent: boolean, quote?: EmailQuote): Promise<void>;
}
export async function runEmailCron(ports: CronPorts, config: { appUrl: string; from: string; company: Company }, now = new Date(), maxDeliveries = 8) {
  const result = { sent: 0, duplicate: 0, deferred: 0, failed: 0, review: 0, reminders: 0 };
  const deadline = Date.now() + 45000;
  let attempts = 0;
  const schedules = await ports.due();
  for (const schedule of schedules) {
    if (Date.now() > deadline || attempts >= maxDeliveries) { result.deferred++; continue; }
    try {
      const quote = await ports.quote(schedule.quotation_id);
      if (!quote) { result.failed++; continue; }
      const plan = planSchedule(schedule, quote, now);
      if (plan.kind === 'disable') { await ports.advance(schedule, now.toISOString(), true, false); continue; }
      if (plan.kind === 'defer') { await ports.advance(schedule, plan.nextRun, false, false); result.deferred++; continue; }
      if (plan.kind === 'reminder') {
        const envelope: EmailEnvelope = { kind: 'INTERNAL_REMINDER', company: config.company, from: config.from,
          recipient: schedule.internal_reminder_email, quoteCode: quote.quote_code, period: plan.period, reason: plan.reason,
          internalUrl: `${config.appUrl}/quotes/${quote.id}/edit` };
        attempts++;
        const state = await ports.deliver(deliveryKey(`reminder/${schedule.id}/${plan.period}`, envelope.recipient, envelope), quote.id, envelope, quote, 'reminder', schedule);
        if (state === 'sent') { result.sent++; result.reminders++; }
        else if (state === 'already_sent') { attempts--; result.duplicate++; }
        else { result.deferred++; if (state === 'failed') result.failed++; if (state === 'review') result.review++; }
        // Recheck tomorrow without advancing the rate period. Leaving old reminders
        // at the head of the due queue forever would starve later schedules.
        if (state === 'sent' || state === 'already_sent') await ports.advance(schedule, atEight(addDays(localDate(now),1)), false, false);
        continue;
      }
      const publicQuote = await ports.publicQuote(quote.public_token);
      if (!publicQuote) { result.deferred++; continue; }
      let complete = true;
      for (const recipient of [...new Set(schedule.recipients.map(email => email.toLowerCase()))]) {
        if (attempts >= maxDeliveries || Date.now() > deadline) { complete = false; break; }
        const envelope: EmailEnvelope = { kind: plan.purpose, company: config.company, from: config.from, recipient,
          quotation: publicQuote, quoteUrl: `${config.appUrl}/q/${quote.public_token}` };
        attempts++;
        const key = deliveryKey(`${plan.purpose}/${schedule.id}/${plan.period}`, recipient, envelope);
        const state = await ports.deliver(key, quote.id, envelope, quote, 'customer', schedule);
        if (state === 'sent') result.sent++;
        else if (state === 'already_sent') { attempts--; result.duplicate++; }
        else { complete = false; result.deferred++; if (state === 'failed') result.failed++; if (state === 'review') result.review++; }
      }
      if (complete) await ports.advance(schedule, plan.nextRun, plan.disable, true, quote);
    } catch { result.failed++; }
  }
  return result;
}
