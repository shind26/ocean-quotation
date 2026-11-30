import { z } from 'zod';
import { EmailFailure } from './errors.ts';
const envSchema = z.object({
  APP_URL: z.string().url().refine(value => {
    const url = new URL(value);
    return !url.username && !url.password && url.pathname === '/' && !url.search && !url.hash
      && (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)));
  }),
  RESEND_API_KEY: z.string().min(8),
  EMAIL_FROM: z.string().min(3).refine(value => !/[\r\n]/.test(value) && z.string().email().safeParse(value.match(/<([^<>]+)>$/)?.[1] ?? value).success),
  EMAIL_DAILY_LIMIT: z.coerce.number().int().min(1).max(10000).default(90),
});
export function emailConfig(env: Record<string, string | undefined> = process.env) {
  if (env.EMAIL_ENABLED !== 'true') return null;
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) throw new EmailFailure('EMAIL_CONFIGURATION_MISSING');
  const address=parsed.data.EMAIL_FROM.match(/<([^<>]+)>$/)?.[1]??parsed.data.EMAIL_FROM;
  if (/@(?:gmail|googlemail)\.com$/i.test(address)) throw new EmailFailure('RESEND_SENDER_DOMAIN_UNVERIFIED');
  return parsed.data;
}
