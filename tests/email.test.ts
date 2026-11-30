import { test } from 'node:test';
import assert from 'node:assert/strict';
import { demoCustomerQuotation } from '../lib/quotations/demo.ts';
import { renderEmail, type EmailEnvelope } from '../lib/email/templates.ts';
import { renderQuotationPdf } from '../lib/email/pdf.ts';
import { deliveryKey, deliverEmail, type DeliveryPorts } from '../lib/email/delivery.ts';
import { currentPeriod, planSchedule, type EmailSchedule, type EmailQuote } from '../lib/email/scheduling.ts';
import { runEmailCron, type CronPorts } from '../lib/email/cron-engine.ts';
import { emailConfig } from '../lib/email/config.ts';
import { EmailFailure, classifyResendError, emailErrorMessage } from '../lib/email/errors.ts';
const id='b46ffadc-f332-4f50-a28f-002000000001';
const owner='b46ffadc-f332-4f50-a28f-001000000001';
const now=new Date('2026-11-28T01:00:00Z');
const company={name:'OceanQuote',address:'Việt Nam',email:'sales@example.com'};
function envelope():EmailEnvelope {
  return {kind:'MANUAL',company,from:'sales@example.com',recipient:'customer@example.com',
    quotation:{...demoCustomerQuotation(),valid_until:'2026-12-01',status:'APPROVED'},quoteUrl:'https://example.com/q/token'};
}
const quote:EmailQuote={id,owner_id:owner,quote_code:'QT-2026-0001',public_token:'b46ffadc-f332-4f50-a28f-003000000001',
  customer_email:'customer@example.com',status:'APPROVED',public_enabled:true,valid_until:'2026-11-30',approved_at:'2026-11-27T00:00:00Z',updated_at:'2026-11-27T00:00:00Z'};
const schedule:EmailSchedule={id:'b46ffadc-f332-4f50-a28f-004000000001',quotation_id:id,owner_id:owner,mode:'RATE_UPDATE',cadence:'WEEKLY',
  recipients:['one@example.com','two@example.com'],internal_reminder_email:'sales@example.com',next_run_at:'2026-11-23T01:00:00Z',rate_period_start:'2026-11-23',enabled:true,updated_at:'2026-11-23T00:00:00Z'};
test('email HTML escapes customer content, strips costs and uses plain-text fallback',()=>{
  const input=envelope(); if(input.kind==='INTERNAL_REMINDER')throw new Error();
  input.quotation.customer_name='<script>alert("x")</script>';
  input.quotation.quote_code='QT-01\r\nBcc: attacker@example.com';
  const result=renderEmail(input);
  assert.ok(result.html.includes('&lt;script&gt;'));
  assert.ok(!result.html.includes('<script>'));
  assert.ok(!/[\r\n]/.test(result.subject));
  assert.ok(result.text.includes('https://example.com/q/token'));
  assert.ok(!/buying_|profit_|margin_/.test(JSON.stringify(result)));
});
test('server PDF embeds Vietnamese fonts and is deterministic for idempotent retries',async()=>{
  const value=envelope(); if(value.kind==='INTERNAL_REMINDER')throw new Error();
  const first=await renderQuotationPdf(value.quotation,company);
  const second=await renderQuotationPdf(value.quotation,company);
  assert.equal(first.subarray(0,4).toString(),'%PDF');
  assert.ok(first.length>10000);
  assert.deepEqual(first,second);
});
test('schedule requires current-period APPROVED; all other states only remind Sales',()=>{
  assert.equal(planSchedule(schedule,quote,now).kind,'customer');
  for(const status of ['DRAFT','SENT','ACCEPTED','EXPIRED'] as const)assert.equal(planSchedule(schedule,{...quote,status},now).kind,'reminder');
  assert.equal(planSchedule(schedule,{...quote,approved_at:'2026-11-20T00:00:00Z'},now).kind,'reminder');
  assert.equal(planSchedule(schedule,{...quote,public_enabled:false},now).kind,'reminder');
  assert.equal(planSchedule(schedule,{...quote,valid_until:'2026-11-27'},now).kind,'reminder');
});
test('follow-up catches missed days, excludes accepted/draft/expired and follows changed expiry',()=>{
  const follow={...schedule,mode:'AUTO_FOLLOW_UP' as const,cadence:null,rate_period_start:null};
  assert.equal(planSchedule(follow,quote,now).kind,'customer');
  assert.equal(planSchedule(follow,{...quote,valid_until:'2026-12-10'},now).kind,'defer');
  for(const status of ['ACCEPTED','DRAFT','EXPIRED'] as const)assert.equal(planSchedule(follow,{...quote,status},now).kind,'disable');
  assert.equal(planSchedule(follow,{...quote,valid_until:'2026-11-27'},now).kind,'disable');
});
test('monthly periods preserve original day across short months; weekly periods catch up',()=>{
  assert.deepEqual(currentPeriod('2026-01-31','MONTHLY','2026-02-28'),{start:'2026-02-28',next:'2026-03-31'});
  assert.deepEqual(currentPeriod('2026-11-02','WEEKLY','2026-11-28'),{start:'2026-11-23',next:'2026-11-30'});
  assert.throws(()=>planSchedule({...schedule,owner_id:'other'},quote,now),/OWNER_MISMATCH/);
});
test('delivery uses persisted snapshot, attaches safe PDF, and deduplicates repeated sends',async()=>{
  const input=envelope();const key=deliveryKey('manual',input.recipient,input);let sends=0;let finishes=0;
  const ports:DeliveryPorts={reserve:async()=>({state:'ready',lease:id,payload:input}),finish:async()=>{finishes++;},
    stillEligible:async()=>true,pdf:async publicData=>{assert.ok(!JSON.stringify(publicData).includes('buying_'));return Buffer.from('%PDF-test');},
    send:async(message,resendKey)=>{sends++;assert.equal(resendKey,key);assert.equal(message.to,input.recipient);assert.equal(message.attachments?.length,1);return 'provider-id';}};
  assert.equal(await deliverEmail(key,id,input,ports),'sent');assert.equal(sends,1);assert.equal(finishes,1);
  assert.equal(await deliverEmail(key,id,input,{...ports,reserve:async()=>({state:'sent'})}),'already_sent');assert.equal(sends,1);
  assert.equal(await deliverEmail(key,id,input,{...ports,stillEligible:async()=>false}),'skipped');assert.equal(sends,1);
  assert.equal(await deliverEmail(key,id,input,{...ports,send:async()=>{throw new Error('timeout');}}),'failed');
});
test('manual idempotency survives status transition to SENT',()=>{
  const first=envelope();if(first.kind==='INTERNAL_REMINDER')throw new Error();
  const second={...first,quotation:{...first.quotation,status:'SENT' as const}};
  assert.equal(deliveryKey('manual',first.recipient,first),deliveryKey('manual',second.recipient,second));
});
test('cron sends each recipient privately, advances only complete schedules and never sends old prices',async()=>{
  const sent:EmailEnvelope[]=[];let advanced=0;
  const publicData=envelope();if(publicData.kind==='INTERNAL_REMINDER')throw new Error();
  const ports:CronPorts={due:async()=>[schedule],quote:async()=>quote,publicQuote:async()=>publicData.quotation,
    deliver:async(_key,_quote,email)=>{sent.push(email);return 'sent';},advance:async()=>{advanced++;}};
  const config={appUrl:'https://example.com',from:'sales@example.com',company};
  const result=await runEmailCron(ports,config,now);
  assert.equal(result.sent,2);assert.equal(advanced,1);assert.equal(sent.length,2);
  sent.length=0;advanced=0;
  await runEmailCron({...ports,quote:async()=>({...quote,approved_at:'2026-10-01T00:00:00Z'})},config,now);
  assert.equal(sent.length,1);assert.equal(sent[0].kind,'INTERNAL_REMINDER');assert.equal(sent[0].recipient,'sales@example.com');assert.equal(advanced,1);
  sent.length=0;advanced=0;
  await runEmailCron({...ports,deliver:async()=> 'busy'},config,now);assert.equal(advanced,0);
});
test('a partial recipient batch resumes past duplicates instead of starving remaining recipients',async()=>{
  const completed=new Set<string>();let advanced=0;
  const data=envelope();if(data.kind==='INTERNAL_REMINDER')throw new Error();
  const large={...schedule,recipients:Array.from({length:10},(_,i)=>`customer${i}@example.com`)};
  const ports:CronPorts={due:async()=>[large],quote:async()=>quote,publicQuote:async()=>data.quotation,
    deliver:async key=>{if(completed.has(key))return 'already_sent';completed.add(key);return 'sent';},advance:async()=>{advanced++;}};
  const config={appUrl:'https://example.com',from:'sales@example.com',company};
  assert.equal((await runEmailCron(ports,config,now,8)).sent,8);assert.equal(advanced,0);
  const resumed=await runEmailCron(ports,config,now,8);
  assert.equal(resumed.sent,2);assert.equal(resumed.duplicate,8);assert.equal(advanced,1);
});
test('email is disabled by default and rejects unsafe app URLs or sender headers',()=>{
  assert.equal(emailConfig({}),null);
  assert.throws(()=>emailConfig({EMAIL_ENABLED:'true'}));
  assert.throws(()=>emailConfig({EMAIL_ENABLED:'true',APP_URL:'javascript:alert(1)',EMAIL_FROM:'x@example.com',RESEND_API_KEY:'re_1234567'}));
  assert.throws(()=>emailConfig({EMAIL_ENABLED:'true',APP_URL:'https://example.com',EMAIL_FROM:'sales@example.com\r\nBcc:x@example.com',RESEND_API_KEY:'re_1234567'}));
});
test('Resend rejects personal Gmail sender early and permits the Resend test sender',()=>{
  const env={EMAIL_ENABLED:'true',APP_URL:'http://127.0.0.1:3000',RESEND_API_KEY:'re_example_key'};
  assert.throws(()=>emailConfig({...env,EMAIL_FROM:'Sales <sender@gmail.com>'}),error=>error instanceof EmailFailure&&error.code==='RESEND_SENDER_DOMAIN_UNVERIFIED');
  assert.ok(emailConfig({...env,EMAIL_FROM:'OceanQuote <onboarding@resend.dev>'}));
});
test('provider diagnostics expose safe actionable codes without raw email addresses or secrets',()=>{
  const code=classifyResendError({name:'validation_error',statusCode:403,message:'The gmail.com domain is not verified. Please add and verify your domain.'});
  assert.equal(code,'RESEND_SENDER_DOMAIN_UNVERIFIED');
  assert.equal(classifyResendError({message:'You can only send testing emails to your own email address (private@example.com).'}),'RESEND_TEST_RECIPIENT_RESTRICTED');
  assert.equal(classifyResendError({message:'API key is invalid: re_private_key'}),'RESEND_INVALID_API_KEY');
  assert.equal(classifyResendError({statusCode:429}),'RESEND_RATE_LIMITED');
  assert.ok(!emailErrorMessage('raw secret re_private_key').includes('re_private_key'));
});
test('changing the configured sender starts a new immutable delivery instead of retrying an old invalid sender',()=>{
  const first=envelope();const second={...first,from:'OceanQuote <onboarding@resend.dev>'};
  assert.notEqual(deliveryKey('manual',first.recipient,first),deliveryKey('manual',second.recipient,second));
});
