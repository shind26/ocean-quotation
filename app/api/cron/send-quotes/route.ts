import { authorizedCron, json } from '@/lib/api-security';
import { emailRuntime } from '@/lib/email/runtime';
import { runEmailCron } from '@/lib/email/cron-engine';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
export async function GET(request: Request) {
  if (!authorizedCron(request, process.env.CRON_SECRET)) return json({ error: 'UNAUTHORIZED' }, 401);
  try {
    const runtime = emailRuntime();
    if (!runtime) return json({ disabled: true });
    const summary = await runEmailCron(runtime.ports, runtime.config);
    // Counters only. No tokens, recipients, payloads, keys or provider errors.
    return json(summary, summary.failed ? 503 : 200);
  } catch { return json({ error: 'EMAIL_JOB_UNAVAILABLE' }, 503); }
}
