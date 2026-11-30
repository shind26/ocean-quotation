// Test-only fake upstream; never imported by application code or deployment.
import http from 'node:http';
import next from 'next';
import { demoCustomerQuotation } from '../../lib/quotations/demo.ts';
const token='b46ffadc-f332-4f50-a28f-003000000001';
const expired='b46ffadc-f332-4f50-a28f-003000000002';
const draft='b46ffadc-f332-4f50-a28f-003000000003';
const fixture={...demoCustomerQuotation(),status:'APPROVED',customer_email:'private@example.invalid',
  buying_unit_price:987654.321,profit_usd:765432.1,owner_id:'private-owner',
  items:demoCustomerQuotation().items.map(item=>({...item,buying_unit_price:987654.321,margin_pct:88}))};
const upstream=http.createServer(async(request,response)=>{
  response.setHeader('Content-Type','application/json');
  if(request.method==='POST'&&request.url==='/rest/v1/rpc/get_public_quotation'){
    let body='';for await(const chunk of request)body+=chunk;
    const {p_token}=JSON.parse(body);
    response.end(JSON.stringify(p_token===token?fixture:p_token===expired?{...fixture,valid_until:'2000-01-01'}:p_token===draft?{...fixture,status:'DRAFT'}:null));
  }else{response.statusCode=403;response.end(JSON.stringify({error:'DIRECT_TABLE_QUERY_FORBIDDEN'}));}
});
process.env.NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:3102';
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY='test-anonymous-key';
process.env.APP_URL='http://127.0.0.1:3101';
process.env.EMAIL_ENABLED='false';
process.env.CRON_SECRET='security-test-secret-with-at-least-32-characters';
// Intentionally no service-role key or Resend key: security tests cannot send email.
process.env.SUPABASE_SERVICE_ROLE_KEY='test-do-not-use';
process.env.RESEND_API_KEY='test-do-not-use';
await new Promise(resolve=>upstream.listen(3102,'127.0.0.1',resolve));
// Audit production HTML/RSC. Development React debug traces are not a deployable
// surface and may include intermediate upstream data before application parsing.
const app=next({dev:false,dir:process.cwd(),hostname:'127.0.0.1',port:3101});
await app.prepare();
const server=http.createServer(app.getRequestHandler());
await new Promise(resolve=>server.listen(3101,'127.0.0.1',resolve));
console.log('Security test server ready: http://127.0.0.1:3101');
async function shutdown(){server.closeAllConnections();server.close();upstream.closeAllConnections();upstream.close();await app.close();process.exit(0);}
process.on('SIGTERM',shutdown);process.on('SIGINT',shutdown);
