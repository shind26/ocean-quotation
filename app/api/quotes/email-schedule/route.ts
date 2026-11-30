import { authenticatedEmailPost, scheduleInputSchema } from '@/lib/email/http';
import { emailUser } from '@/lib/email/auth';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { atEight, addDays, currentPeriod, localDate } from '@/lib/email/scheduling';
import { json } from '@/lib/api-security';
export const POST = authenticatedEmailPost(scheduleInputSchema, {
  appUrl: () => process.env.APP_URL ?? '', authenticate: emailUser,
  run: async (input, user) => {
    const client = await createSupabaseServerClient();
    const { data: quote, error } = await client.from('quotations').select('id,valid_until').eq('id',input.quotation_id).eq('owner_id', user.id).maybeSingle();
    if (error) return json({ error:'QUOTE_UNAVAILABLE' },503);
    if (!quote || !user.email) return json({ error:'NOT_FOUND' },404);
    const day = localDate(new Date());
    const nextRun = input.mode === 'AUTO_FOLLOW_UP' ? atEight(addDays(quote.valid_until,-2))
      : atEight(currentPeriod(input.rate_period_start!,input.cadence!,day).start);
    const { data, error: saveError } = await client.from('email_schedules').upsert({ ...input, owner_id: user.id,
      recipients: [...new Set(input.recipients.map(email => email.toLowerCase()))],
      internal_reminder_email: user.email, next_run_at: nextRun,
    }, { onConflict:'quotation_id,mode' }).select('id').single();
    if (saveError) return json({ error:'SCHEDULE_UNAVAILABLE' },503);
    return json({ ok:true, id:data.id });
  },
});
