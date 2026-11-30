import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('PostgreSQL migrations, RLS, safe public RPC and durable email ledger',async t=>{
  const db=new PGlite();
  try {
    await db.exec(`
      create role anon; create role authenticated; create role service_role bypassrls;
      create schema auth; create table auth.users(id uuid primary key,email text);
      create function auth.uid() returns uuid language sql stable as
        $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
      grant usage on schema auth to public;
      grant execute on function auth.uid() to public;
    `);
    for(const file of ['202611280001_initial_schema.sql','202611280002_save_quotation.sql','202611280003_email_delivery.sql']){
      await db.exec(await readFile(new URL(`../supabase/migrations/${file}`,import.meta.url),'utf8'));
    }
    await t.test('original owner-isolation and anonymous-read SQL regression suite',async()=>{
      await db.exec(await readFile(new URL('../supabase/tests/security.sql',import.meta.url),'utf8'));
    });
    const owner='b46ffadc-f332-4f50-a28f-001000000011';
    const quote='b46ffadc-f332-4f50-a28f-002000000011';
    await db.query('insert into auth.users(id,email) values($1,$2)',[owner,'sales@example.invalid']);
    await t.test('two sample quotations seed the only Auth owner and reruns preserve user edits',async()=>{
      const seed=await readFile(new URL('../supabase/seed.sql',import.meta.url),'utf8');
      await db.exec(seed);
      const rows=await db.query<{id:string;shipment_type:string;chargeable_cbm:string;status:string;public_enabled:boolean}>(
        'select id,shipment_type,chargeable_cbm,status,public_enabled from public.quotations where owner_id=$1 order by shipment_type',[owner]);
      assert.equal(rows.rows.length,2);
      assert.equal(rows.rows[1].shipment_type,'LCL');assert.equal(Number(rows.rows[1].chargeable_cbm),1);
      assert.ok(rows.rows.every(row=>row.status==='DRAFT'&&!row.public_enabled));
      await db.query('update public.quotations set customer_name=$1 where id=$2',['User edited name',rows.rows[0].id]);
      await db.exec(seed);
      const after=await db.query<{customer_name:string;fee_lines:number}>(
        'select q.customer_name,(select count(*)::int from public.quotation_items i where i.quotation_id=q.id) as fee_lines from public.quotations q where id=$1',[rows.rows[0].id]);
      assert.equal(after.rows[0].customer_name,'User edited name');assert.equal(after.rows[0].fee_lines,4);
    });
    await db.query(`insert into public.quotations(id,owner_id,customer_name,customer_email,sales_person,shipment_type,
      incoterm,pol,pod,valid_until,container_type,container_qty,exchange_rate,status,public_enabled)
      values($1,$2,'Customer','customer@example.invalid','Sales','FCL','FOB','POL','POD',current_date+7,'40HC',2,25000,'APPROVED',true)`,[quote,owner]);
    await t.test('public RPC response recursively excludes buying/profit/margin',async()=>{
      await db.query(`insert into public.quotation_items(quotation_id,charge_group,charge_name,unit,buying_unit_price,selling_unit_price)
        values($1,'OCEAN_FREIGHT','Ocean freight','CONT',987654.321,100)`,[quote]);
      const result=await db.query<{payload:unknown}>('select public.get_public_quotation(public_token) as payload from public.quotations where id=$1',[quote]);
      const wire=JSON.stringify(result.rows[0].payload);
      assert.ok(wire.includes('selling_unit_price'));assert.ok(!/buying_|profit_|margin_|987654/.test(wire));
    });
    await t.test('anon and authenticated cannot execute service-only delivery RPCs',async()=>{
      for(const role of ['anon','authenticated']){
        const result=await db.query<{allowed:boolean}>(`select has_function_privilege($1,'public.reserve_email_delivery(text,uuid,text,text,jsonb,integer)','execute') as allowed`,[role]);
        assert.equal(result.rows[0].allowed,false);
      }
    });
    await t.test('failed atomic save rolls back header edits and records approval only for valid saves',async()=>{
      const {demoQuotation}=await import('../lib/quotations/demo.ts');
      const result=await db.query<{updated_at:string}>('select updated_at::text from public.quotations where id=$1',[quote]);
      await db.exec('set role authenticated');
      await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
      const input={...demoQuotation(),customer_name:'Changed customer',items:[{...demoQuotation().items[0],qty:-1}]};
      await assert.rejects(db.query('select public.save_quotation($1::jsonb,$2,$3)',[JSON.stringify(input),quote,result.rows[0].updated_at]));
      const after=await db.query<{customer_name:string}>('select customer_name from public.quotations where id=$1',[quote]);
      assert.equal(after.rows[0].customer_name,'Customer');
      const valid={...demoQuotation(),status:'APPROVED',public_enabled:true};
      await db.query('select public.save_quotation($1::jsonb,$2,$3)',[JSON.stringify(valid),quote,result.rows[0].updated_at]);
      const approved=await db.query<{ok:boolean}>('select approved_at is not null as ok from public.quotations where id=$1',[quote]);
      assert.equal(approved.rows[0].ok,true);
      await db.exec('reset role');
    });
    await db.exec('set role service_role');
    const key='a'.repeat(64);
    async function reserve(deliveryKey=key,limit=90,payload={safe:'snapshot'}){
      const result=await db.query<{reservation:{state:string;lease:string;payload:unknown}}>(
        'select public.reserve_email_delivery($1,$2,$3,$4,$5::jsonb,$6) as reservation',
        [deliveryKey,quote,'MANUAL','customer@example.invalid',JSON.stringify(payload),limit]);
      return result.rows[0].reservation;
    }
    await t.test('claim leases prevent simultaneous duplicate delivery and preserve first payload',async()=>{
      const first=await reserve();assert.equal(first.state,'ready');
      const duplicate=await reserve(key,90,{safe:'changed'});assert.equal(duplicate.state,'busy');
      const wrong=await db.query<{ok:boolean}>('select public.finish_email_delivery($1,$2,true,$3) as ok',[key,owner,'provider-id']);
      assert.equal(wrong.rows[0].ok,false);
      await db.query('select public.finish_email_delivery($1,$2,true,$3)',[key,first.lease,'provider-id']);
      assert.equal((await reserve()).state,'sent');
    });
    await t.test('daily limit is enforced by an atomic counter',async()=>{
      assert.equal((await reserve('b'.repeat(64),1)).state,'quota');
    });
    await t.test('retry retrieves immutable persisted payload, not newly rendered input',async()=>{
      const retryKey='d'.repeat(64);const first=await reserve(retryKey);
      await db.exec('reset role');
      await db.query(`update private.email_deliveries set lease_until=now()-interval '1 second' where delivery_key=$1`,[retryKey]);
      await db.exec('set role service_role');
      const retry=await reserve(retryKey,90,{safe:'changed'});
      assert.equal(first.state,'ready');assert.equal(retry.state,'ready');assert.deepEqual(retry.payload,{safe:'snapshot'});
    });
    await t.test('ambiguous sends older than 23 hours require review instead of resending',async()=>{
      const other='c'.repeat(64);assert.equal((await reserve(other)).state,'ready');
      await db.exec('reset role');
      await db.query(`update private.email_deliveries set first_attempt_at=now()-interval '25 hours',lease_until=now()-interval '1 hour' where delivery_key=$1`,[other]);
      await db.exec('set role service_role');
      assert.equal((await reserve(other)).state,'review');
    });
  } finally { await db.close(); }
});
