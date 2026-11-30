import { z } from 'zod';
import { json, trustedOrigin } from '../api-security.ts';
import { EmailFailure, emailErrorMessage } from './errors.ts';
export interface EmailUser { id: string; email?: string }
export function authenticatedEmailPost<T>(schema: z.ZodType<T>, dependencies: {
  appUrl: () => string;
  authenticate: () => Promise<EmailUser | null>;
  run: (input: T, user: EmailUser) => Promise<Response>;
}) {
  return async (request: Request) => {
    if (!trustedOrigin(request, dependencies.appUrl())) return json({ error: 'FORBIDDEN_ORIGIN' }, 403);
    try {
      const user = await dependencies.authenticate();
      if (!user) return json({ error: 'UNAUTHORIZED' }, 401);
      if (Number(request.headers.get('content-length') ?? 0) > 8192) return json({ error: 'BODY_TOO_LARGE' }, 413);
      const raw = await request.text();
      if (Buffer.byteLength(raw) > 8192) return json({ error: 'BODY_TOO_LARGE' }, 413);
      let data: unknown;
      try { data = JSON.parse(raw); } catch { return json({ error: 'INVALID_JSON' }, 400); }
      const parsed = schema.safeParse(data);
      if (!parsed.success) return json({ error: 'INVALID_INPUT' }, 400);
      return await dependencies.run(parsed.data, user);
    } catch (error) {
      const code=error instanceof EmailFailure?error.code:'EMAIL_UNAVAILABLE';
      return json({error:code,message:emailErrorMessage(code)},503);
    }
  };
}
export const sendInputSchema = z.object({ quotation_id: z.string().uuid() }).strict();
export const scheduleInputSchema = z.object({
  quotation_id: z.string().uuid(), mode: z.enum(['RATE_UPDATE','AUTO_FOLLOW_UP']),
  cadence: z.enum(['WEEKLY','MONTHLY']).nullable(), enabled: z.boolean(),
  recipients: z.array(z.string().trim().email()).min(1).max(10),
  rate_period_start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
}).strict().superRefine((input, ctx) => {
  if (input.mode === 'RATE_UPDATE' && (!input.cadence || !input.rate_period_start)) ctx.addIssue({ code: 'custom', message: 'Missing period' });
  if (input.mode === 'AUTO_FOLLOW_UP' && (input.cadence || input.rate_period_start)) ctx.addIssue({ code: 'custom', message: 'Follow-up has no cadence' });
  if (input.rate_period_start && (Number.isNaN(Date.parse(input.rate_period_start)) || new Date(input.rate_period_start).toISOString().slice(0,10) !== input.rate_period_start)) {
    ctx.addIssue({ code: 'custom', message: 'Invalid period date' });
  }
});
