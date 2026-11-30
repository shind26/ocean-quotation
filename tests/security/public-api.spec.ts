import {test,expect} from '@playwright/test';
const token='b46ffadc-f332-4f50-a28f-003000000001';
const forbidden=/buying_unit_price|buying_amount|profit_usd|margin_pct|987654\.321|765432\.1|private@example.invalid|private-owner/;
test('real public JSON API filters an upstream response containing injected buying fields',async({request})=>{
  const response=await request.get(`/api/public/quotes/${token}`);
  expect(response.status()).toBe(200);const wire=await response.text();
  expect(wire).not.toMatch(forbidden);expect(wire).toContain('selling_unit_price');
  expect(response.headers()['cache-control']).toContain('no-store');
});
test('public HTML, RSC and downloaded page bundles do not expose internal prices or field definitions',async({page,request})=>{
  const response=await page.goto(`/q/${token}`);
  expect(response?.status()).toBe(200);expect(await response!.text()).not.toMatch(forbidden);
  await expect(page.getByRole('article')).toBeVisible();
  const rsc=await request.get(`/q/${token}?_rsc=security-check`,{headers:{RSC:'1'}});
  expect(rsc.status()).toBe(200);expect(await rsc.text()).not.toMatch(forbidden);
  const scripts=await page.locator('script[src]').evaluateAll(nodes=>nodes.map(node=>(node as HTMLScriptElement).src));
  for(const script of scripts){const source=await request.get(script);expect(await source.text()).not.toMatch(/buying_unit_price|SUPABASE_SERVICE_ROLE_KEY|RESEND_API_KEY/);}
});
test('revoked, expired, draft and malformed tokens reveal no data',async({request})=>{
  for(const value of ['bad-token','b46ffadc-f332-4f50-a28f-003000000002','b46ffadc-f332-4f50-a28f-003000000003','b46ffadc-f332-4f50-a28f-003000000099']){
    const response=await request.get(`/api/public/quotes/${value}`);expect(response.status()).toBe(404);expect(await response.text()).not.toMatch(forbidden);
  }
});
test('cron rejects forged requests, and correct credentials cannot send while disabled',async({request})=>{
  const attempts: Record<string,string>[]=[{},{authorization:'Bearer wrong'},{'user-agent':'vercel-cron/1.0'}];
  for(const headers of attempts){
    const response=await request.get('/api/cron/send-quotes',{headers});expect(response.status()).toBe(401);expect(await response.text()).toBe('{"error":"UNAUTHORIZED"}');
  }
  const response=await request.get('/api/cron/send-quotes',{headers:{authorization:'Bearer security-test-secret-with-at-least-32-characters'}});
  expect(response.status()).toBe(200);expect(await response.json()).toEqual({disabled:true});
});
test('email mutation routes reject cross-origin requests and unauthenticated users',async({request})=>{
  for(const path of ['/api/quotes/send','/api/quotes/email-schedule']){
    const forged=await request.post(path,{headers:{origin:'https://attacker.example'},data:{quotation_id:token}});expect(forged.status()).toBe(403);
    const anonymous=await request.post(path,{headers:{origin:'http://127.0.0.1:3101'},data:{quotation_id:token}});expect(anonymous.status()).toBe(401);
  }
  expect((await request.get('/api/quotes/send')).status()).toBe(405);
});
