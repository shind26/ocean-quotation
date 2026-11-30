import {test} from 'node:test';
import assert from 'node:assert/strict';
import {authorizedCron,createPublicGet,json} from '../lib/api-security.ts';
import {loadPublicQuotation} from '../lib/quotations/public-query.ts';
import {demoCustomerQuotation} from '../lib/quotations/demo.ts';
import {authenticatedEmailPost,sendInputSchema} from '../lib/email/http.ts';
import {EmailFailure} from '../lib/email/errors.ts';
const token='b46ffadc-f332-4f50-a28f-003000000001';
test('public JSON strips injected private fields at both header and item levels',async()=>{
  const fixture=demoCustomerQuotation();fixture.status='APPROVED';
  const injected={...fixture,buying_unit_price:999,profit_usd:123,owner_id:'secret',customer_email:'private@example.com',
    items:fixture.items.map(item=>({...item,buying_unit_price:987654.321,profit_usd:9,margin_pct:88}))};
  const get=createPublicGet(value=>loadPublicQuotation(value,async()=>({data:injected,error:null})));
  const response=await get(new Request('https://example.com/api/public'),{params:Promise.resolve({token})});
  assert.equal(response.status,200);const wire=await response.text();
  assert.ok(!/buying_|profit_|margin_|owner_id|customer_email|987654/.test(wire));
  assert.ok(wire.includes('selling_unit_price'));
  assert.equal(response.headers.get('Cache-Control'),'private, no-store');
});
test('public route rejects invalid tokens without query; errors never reveal provider details',async()=>{
  let queries=0;
  assert.equal(await loadPublicQuotation('bad-token',async()=>{queries++;return {data:null,error:null};}),null);assert.equal(queries,0);
  const get=createPublicGet(async()=>{throw new Error('buying_unit_price=secret db credential');});
  const response=await get(new Request('https://example.com/api/public'),{params:Promise.resolve({token})});
  assert.equal(response.status,503);assert.ok(!(await response.text()).includes('buying'));
});
test('cron bearer guard rejects missing, weak, malformed and incorrect secrets',()=>{
  const secret='a'.repeat(48);
  for(const header of ['',`Bearer ${secret}x`,`Basic ${secret}`,`Bearer ${'b'.repeat(48)}`])assert.equal(authorizedCron(new Request('https://example.com',{headers:{authorization:header}}),secret),false);
  assert.equal(authorizedCron(new Request('https://example.com',{headers:{authorization:`Bearer ${secret}`}}),secret),true);
  assert.equal(authorizedCron(new Request('https://example.com'),undefined),false);
});
test('send endpoint requires trusted origin and authenticated user and rejects recipient override',async()=>{
  let calls=0;let authenticated=true;
  const handler=authenticatedEmailPost(sendInputSchema,{appUrl:()=> 'https://example.com',authenticate:async()=>authenticated?{id:token}:null,
    run:async()=>{calls++;return json({ok:true});}});
  const request=(origin:string,body:unknown)=>new Request('https://example.com/api/quotes/send',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(body)});
  assert.equal((await handler(request('https://attacker.example',{quotation_id:token}))).status,403);
  authenticated=false;assert.equal((await handler(request('https://example.com',{quotation_id:token}))).status,401);
  authenticated=true;assert.equal((await handler(request('https://example.com',{quotation_id:token,to:'attacker@example.com'}))).status,400);
  assert.equal(calls,0);
  assert.equal((await handler(request('https://example.com',{quotation_id:token}))).status,200);assert.equal(calls,1);
});
test('authenticated failures report a safe error code instead of hiding the domain configuration problem',async()=>{
  const handler=authenticatedEmailPost(sendInputSchema,{appUrl:()=> 'https://example.com',authenticate:async()=>({id:token}),
    run:async()=>{throw new EmailFailure('RESEND_SENDER_DOMAIN_UNVERIFIED');}});
  const response=await handler(new Request('https://example.com/api/quotes/send',{method:'POST',headers:{origin:'https://example.com'},body:JSON.stringify({quotation_id:token})}));
  const body=await response.json();
  assert.equal(response.status,503);assert.equal(body.error,'RESEND_SENDER_DOMAIN_UNVERIFIED');
  assert.ok(body.message.includes('onboarding@resend.dev'));
});
