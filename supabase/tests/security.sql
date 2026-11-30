-- Run after the migration, as postgres in Supabase SQL Editor.
-- Fixtures and all edits are rolled back, even when used on an existing project.
begin;

insert into auth.users (id, email) values
('b46ffadc-f332-4f50-a28f-001000000001', 'quotation-test-a@example.invalid'),
('b46ffadc-f332-4f50-a28f-001000000002', 'quotation-test-b@example.invalid');

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b46ffadc-f332-4f50-a28f-001000000001', true);

insert into public.quotations (
  id, public_token, customer_name, customer_email, sales_person,
  shipment_type, incoterm, pol, pod, valid_until, container_type, container_qty, exchange_rate
) values (
  'b46ffadc-f332-4f50-a28f-002000000001', 'b46ffadc-f332-4f50-a28f-003000000001',
  'Test customer', 'test@example.invalid', 'Test sales', 'FCL', 'FOB', 'Shanghai', 'Cat Lai',
  (now() at time zone 'Asia/Ho_Chi_Minh')::date + 7, '40HC', 2, 25000
);
insert into public.quotation_items(quotation_id, charge_group, charge_name, unit, buying_unit_price, selling_unit_price)
values ('b46ffadc-f332-4f50-a28f-002000000001', 'DESTINATION_LOCAL_CHARGES', 'THC', 'CONT', 80, 100);

do $$
begin
  assert (select qty = 2 and vat_rate = 8 from public.quotation_items
    where quotation_id = 'b46ffadc-f332-4f50-a28f-002000000001'), 'Defaults incorrect';
  assert (select quote_code ~ '^QT-[0-9]{4}-[0-9]{4,}$' from public.quotations
    where id = 'b46ffadc-f332-4f50-a28f-002000000001'), 'Code not generated';
  assert public.get_public_quotation('b46ffadc-f332-4f50-a28f-003000000001') is null, 'Draft exposed';
end;
$$;

-- Another authenticated user cannot read/write another owner's data.
select set_config('request.jwt.claim.sub', 'b46ffadc-f332-4f50-a28f-001000000002', true);
do $$
declare changed integer;
begin
  assert not exists (select 1 from public.quotations where id = 'b46ffadc-f332-4f50-a28f-002000000001'), 'Quotation RLS failed';
  assert not exists (select 1 from public.quotation_items where quotation_id = 'b46ffadc-f332-4f50-a28f-002000000001'), 'Item RLS failed';
  update public.quotations set customer_name = 'Unauthorized' where id = 'b46ffadc-f332-4f50-a28f-002000000001';
  get diagnostics changed = row_count;
  assert changed = 0, 'Other owner updated quotation';
  begin
    insert into public.email_schedules(owner_id, quotation_id, mode, recipients, internal_reminder_email, next_run_at)
    values ('b46ffadc-f332-4f50-a28f-001000000002', 'b46ffadc-f332-4f50-a28f-002000000001',
      'AUTO_FOLLOW_UP', array['customer@example.invalid'], 'sales@example.invalid', now());
    raise exception 'Cross-owner schedule accepted';
  exception when foreign_key_violation then null;
  end;
end;
$$;

select set_config('request.jwt.claim.sub', 'b46ffadc-f332-4f50-a28f-001000000001', true);
update public.quotations set status = 'APPROVED', public_enabled = true
where id = 'b46ffadc-f332-4f50-a28f-002000000001';

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
do $$
declare payload jsonb;
begin
  begin
    perform buying_unit_price from public.quotation_items limit 1;
    raise exception 'Anonymous direct read accepted';
  exception when insufficient_privilege then null;
  end;
  payload := public.get_public_quotation('b46ffadc-f332-4f50-a28f-003000000001');
  assert payload is not null, 'Approved public quotation missing';
  assert (payload->'items'->0->>'selling_unit_price')::numeric = 100, 'Selling price missing';
  assert payload::text !~ '"(buying_[^"]*|profit_[^"]*|margin_[^"]*|owner_id|customer_email|public_token)"\s*:', 'Internal field exposed';
  assert public.get_public_quotation('b46ffadc-f332-4f50-a28f-003000000099') is null, 'Invalid token accepted';
end;
$$;

set local role authenticated;
select set_config('request.jwt.claim.sub', 'b46ffadc-f332-4f50-a28f-001000000001', true);
update public.quotations set public_enabled = false where id = 'b46ffadc-f332-4f50-a28f-002000000001';
do $$ begin
  assert public.get_public_quotation('b46ffadc-f332-4f50-a28f-003000000001') is null, 'Revoked token accessible';
end; $$;
update public.quotations set public_enabled = true,
  valid_until = (now() at time zone 'Asia/Ho_Chi_Minh')::date - 1
where id = 'b46ffadc-f332-4f50-a28f-002000000001';
do $$ begin
  assert public.get_public_quotation('b46ffadc-f332-4f50-a28f-003000000001') is null, 'Expired quotation accessible';
end; $$;

rollback;
