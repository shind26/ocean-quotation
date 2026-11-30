import { createHash } from 'node:crypto';
import { envelopeSchema, renderEmail, type EmailEnvelope } from './templates.ts';
export type DeliveryState = 'sent' | 'already_sent' | 'busy' | 'review' | 'quota' | 'failed' | 'skipped';
export type Reservation = { state: 'ready'; lease: string; payload: unknown } | { state: 'sent' | 'busy' | 'review' | 'quota' };
export interface DeliveryPorts {
  reserve(key: string, quoteId: string, kind: EmailEnvelope['kind'], recipient: string, payload: EmailEnvelope): Promise<Reservation>;
  finish(key: string, lease: string, success: boolean, providerId?: string): Promise<void>;
  stillEligible(): Promise<boolean>;
  pdf(quote: Extract<EmailEnvelope, { quotation: unknown }>['quotation'], company: EmailEnvelope['company']): Promise<Buffer>;
  send(message: { from: string; to: string; subject: string; html: string; text: string; attachments?: { filename: string; content: Buffer }[] }, key: string): Promise<string>;
  onFailure?(error:unknown):void;
}
export function digest(value: unknown) { return createHash('sha256').update(JSON.stringify(value)).digest('hex'); }
export function deliveryKey(scope: string, recipient: string, envelope: EmailEnvelope) {
  // Status changes to SENT do not create a new manual email for identical prices.
  const content = envelope.kind === 'INTERNAL_REMINDER' ? { period: envelope.period }
    : { ...envelope.quotation, status: undefined, quoteUrl: envelope.quoteUrl };
  return digest({ scope, recipient: recipient.toLowerCase(), sender: envelope.from, company: envelope.company, content });
}
export async function deliverEmail(key: string, quoteId: string, input: EmailEnvelope, ports: DeliveryPorts): Promise<DeliveryState> {
  const envelope = envelopeSchema.parse(input);
  const reserved = await ports.reserve(key, quoteId, envelope.kind, envelope.recipient, envelope);
  if (reserved.state !== 'ready') return reserved.state === 'sent' ? 'already_sent' : reserved.state;
  try {
    const snapshot = envelopeSchema.parse(reserved.payload);
    const content = renderEmail(snapshot);
    const attachments = snapshot.kind === 'INTERNAL_REMINDER' ? undefined : [{
      filename: `${snapshot.quotation.quote_code.replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`,
      content: await ports.pdf(snapshot.quotation, snapshot.company),
    }];
    // Recheck after PDF work, immediately before contacting Resend.
    if (!await ports.stillEligible()) { await ports.finish(key, reserved.lease, false); return 'skipped'; }
    const id = await ports.send({ from: snapshot.from, to: snapshot.recipient, ...content, attachments }, key);
    await ports.finish(key, reserved.lease, true, id);
    return 'sent';
  } catch (error) {
    ports.onFailure?.(error);
    // A timeout may have succeeded at Resend. Retry only using the same persisted
    // payload/key, and never past the ledger's 23-hour automatic retry window.
    await ports.finish(key, reserved.lease, false).catch(() => {});
    return 'failed';
  }
}
