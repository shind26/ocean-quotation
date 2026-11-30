// Read-only diagnostics. Never print credentials, tokens or recipient addresses.
import nextEnv from '@next/env';
import { createClient } from '@supabase/supabase-js';
nextEnv.loadEnvConfig(process.cwd(), true, { info() {}, error() {} });
const env=process.env;
const names=['NEXT_PUBLIC_SUPABASE_URL','NEXT_PUBLIC_SUPABASE_ANON_KEY','SUPABASE_SERVICE_ROLE_KEY','APP_URL','RESEND_API_KEY','EMAIL_FROM'];
const missing=names.filter(name=>!env[name]?.trim());
let appOrigin=null;try{appOrigin=new URL(env.APP_URL).origin;}catch{}
const sender=(env.EMAIL_FROM??'').match(/<([^<>]+)>$/)?.[1]??env.EMAIL_FROM??'';
const senderDomain=sender.split('@')[1]?.toLowerCase();
console.log(JSON.stringify({stage:'configuration',missing,emailEnabled:env.EMAIL_ENABLED==='true',appOrigin,usesResendTestDomain:senderDomain==='resend.dev',senderIsGmail:senderDomain==='gmail.com',senderLooksLikeExample:/example\.|domain-da-|your-domain|yourdomain/.test(senderDomain??'')}));
if(missing.length)process.exit(0);
const client=createClient(env.NEXT_PUBLIC_SUPABASE_URL,env.SUPABASE_SERVICE_ROLE_KEY,{
  auth:{persistSession:false,autoRefreshToken:false},
  global:{fetch:(url,init)=>fetch(url,{...init,signal:AbortSignal.timeout(10000)})},
});
const {data,error}=await client.from('quotations').select('id,quote_code,status,public_enabled,valid_until,approved_at,customer_email').order('updated_at',{ascending:false}).limit(5);
if(error){console.log(JSON.stringify({stage:'database',ok:false,code:error.code||'CONNECTION_FAILED',networkFailure:/fetch failed|connect|network|timeout/i.test(error.message)}));process.exitCode=1;}
else{
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  console.log(JSON.stringify({stage:'database',ok:true,recentQuotes:data.map(q=>({code:q.quote_code,status:q.status,sharing:q.public_enabled,expired:q.valid_until<day,approved:!!q.approved_at,recipientIsExample:/@example\.(?:com|invalid)$/i.test(q.customer_email??'')}))}));
}
for(const origin of ['http://127.0.0.1:3000','http://localhost:3000']){
  try{
    const response=await fetch(`${origin}/api/quotes/send`,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:'{}',signal:AbortSignal.timeout(3000)});
    const data=await response.json();
    console.log(JSON.stringify({stage:'local-origin',origin,status:response.status,code:typeof data.error==='string'?data.error:'UNKNOWN'}));
  }catch{console.log(JSON.stringify({stage:'local-origin',origin,reachable:false}));}
}
try{
  const response=await fetch('https://api.resend.com/domains',{headers:{Authorization:`Bearer ${env.RESEND_API_KEY}`},signal:AbortSignal.timeout(10000)});
  const result=await response.json();
  if(response.ok){
    const domains=Array.isArray(result.data)?result.data:[];
    const domain=domains.find(domain=>domain.name?.toLowerCase()===senderDomain);
    console.log(JSON.stringify({stage:'resend-domain',accessible:true,senderDomainRegistered:!!domain,senderDomainVerified:domain?.status==='verified'}));
  }else{
    console.log(JSON.stringify({stage:'resend-domain',accessible:false,status:response.status,keyRestricted:result.name==='restricted_api_key',keyRejected:result.name==='validation_error'||result.name==='invalid_api_key'}));
  }
}catch{console.log(JSON.stringify({stage:'resend-domain',accessible:false,networkFailure:true}));}
