import { z } from 'zod';
export const scheduleSchema = z.object({
  id: z.string().uuid(), quotation_id: z.string().uuid(), owner_id: z.string().uuid(),
  mode: z.enum(['RATE_UPDATE', 'AUTO_FOLLOW_UP']), cadence: z.enum(['WEEKLY', 'MONTHLY']).nullable(),
  recipients: z.array(z.string().email()).min(1).max(10), internal_reminder_email: z.string().email(),
  next_run_at: z.string(), rate_period_start: z.string().nullable(), enabled: z.boolean(), updated_at: z.string(),
});
export const emailQuoteSchema = z.object({
  id: z.string().uuid(), owner_id: z.string().uuid(), quote_code: z.string(), public_token: z.string().uuid(),
  customer_email: z.string().email(), status: z.enum(['DRAFT','APPROVED','SENT','ACCEPTED','EXPIRED']),
  public_enabled: z.boolean(), valid_until: z.string(), approved_at: z.string().nullable(), updated_at: z.string(),
});
export type EmailSchedule = z.infer<typeof scheduleSchema>;
export type EmailQuote = z.infer<typeof emailQuoteSchema>;
export const EMAIL_QUOTE_COLUMNS = 'id,owner_id,quote_code,public_token,customer_email,status,public_enabled,valid_until,approved_at,updated_at';
export function localDate(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
const iso = (date: Date) => date.toISOString().slice(0, 10);
export function addDays(day: string, days: number) { return iso(new Date(Date.parse(`${day}T00:00:00Z`) + days * 86400000)); }
export function atEight(day: string) { return `${day}T01:00:00.000Z`; }
function addMonths(anchor: string, offset: number) {
  const [year, month, day] = anchor.split('-').map(Number);
  const target = new Date(Date.UTC(year, month - 1 + offset, 1));
  const last = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(day, last));
  return iso(target);
}
export function currentPeriod(anchor: string, cadence: 'WEEKLY' | 'MONTHLY', day: string) {
  if (cadence === 'WEEKLY') {
    const periods = Math.max(0, Math.floor((Date.parse(day) - Date.parse(anchor)) / (7 * 86400000)));
    return { start: addDays(anchor, periods * 7), next: addDays(anchor, (periods + 1) * 7) };
  }
  const a = new Date(anchor); const b = new Date(day);
  let months = Math.max(0, (b.getUTCFullYear() - a.getUTCFullYear()) * 12 + b.getUTCMonth() - a.getUTCMonth());
  if (addMonths(anchor, months) > day && months > 0) months--;
  return { start: addMonths(anchor, months), next: addMonths(anchor, months + 1) };
}
export type SchedulePlan =
  | { kind: 'customer'; purpose: 'RATE_UPDATE' | 'FOLLOW_UP'; period: string; nextRun: string; disable: boolean }
  | { kind: 'reminder'; period: string; reason: string }
  | { kind: 'defer'; nextRun: string }
  | { kind: 'disable' };
export function planSchedule(schedule: EmailSchedule, quote: EmailQuote, now: Date): SchedulePlan {
  const day = localDate(now);
  if (schedule.owner_id !== quote.owner_id || schedule.quotation_id !== quote.id) throw new Error('OWNER_MISMATCH');
  if (schedule.mode === 'AUTO_FOLLOW_UP') {
    if (['ACCEPTED','DRAFT','EXPIRED'].includes(quote.status) || quote.valid_until < day || !quote.public_enabled) return { kind: 'disable' };
    const target = addDays(quote.valid_until, -2);
    if (day < target) return { kind: 'defer', nextRun: atEight(target) };
    return { kind: 'customer', purpose: 'FOLLOW_UP', period: quote.valid_until, nextRun: now.toISOString(), disable: true };
  }
  if (!schedule.cadence || !schedule.rate_period_start) throw new Error('INVALID_RATE_SCHEDULE');
  const period = currentPeriod(schedule.rate_period_start, schedule.cadence, day);
  if (day < period.start) return { kind: 'defer', nextRun: atEight(period.start) };
  const approvedThisPeriod = quote.approved_at !== null
    && new Date(quote.approved_at) >= new Date(`${period.start}T00:00:00+07:00`)
    && new Date(quote.approved_at) <= now;
  if (quote.status !== 'APPROVED' || !approvedThisPeriod || quote.valid_until < day || !quote.public_enabled) {
    return { kind: 'reminder', period: period.start, reason: 'Báo giá kỳ hiện tại chưa được duyệt, hết hiệu lực hoặc chưa bật chia sẻ.' };
  }
  return { kind: 'customer', purpose: 'RATE_UPDATE', period: period.start, nextRun: atEight(period.next), disable: false };
}
