-- Run once on a fresh Supabase project as postgres (SQL Editor or CLI).
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create type public.shipment_type as enum ('FCL', 'LCL');
create type public.incoterm as enum ('FOB', 'EXW', 'CIF', 'CFR', 'DDP');
create type public.quote_status as enum ('DRAFT', 'APPROVED', 'SENT', 'ACCEPTED', 'EXPIRED');
create type public.quote_currency as enum ('USD', 'VND');
create type public.charge_group as enum ('OCEAN_FREIGHT', 'DESTINATION_LOCAL_CHARGES', 'ORIGIN_EXW_CHARGES');
create type public.charge_unit as enum ('CONT', 'CBM', 'BILL', 'SET', 'TRUCK');
create type public.schedule_mode as enum ('RATE_UPDATE', 'AUTO_FOLLOW_UP');
create type public.schedule_cadence as enum ('WEEKLY', 'MONTHLY');

create table private.quote_counters (
  year integer primary key,
  last_number bigint not null check (last_number > 0)
);

create table public.terms_templates (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid references auth.users(id) on delete cascade,
  name text not null check (btrim(name) <> ''),
  route_scope text not null,
  shipment_type public.shipment_type,
  incoterm public.incoterm,
  remarks text not null default '',
  exclusions text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.quotations (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  quote_code text not null unique,
  public_token uuid not null default gen_random_uuid() unique,
  public_enabled boolean not null default false,
  customer_name text not null check (btrim(customer_name) <> ''),
  customer_email text not null check (customer_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'),
  sales_person text not null,
  shipment_type public.shipment_type not null,
  incoterm public.incoterm not null,
  pol text not null check (btrim(pol) <> ''),
  pod text not null check (btrim(pod) <> ''),
  pickup_address text,
  commodity text not null default '',
  carrier text not null default '',
  etd date,
  transit_time text,
  valid_until date not null,
  container_type text,
  container_qty integer,
  dem_det_free_days text,
  packages integer,
  gross_weight_kg numeric(14,4),
  volume_cbm numeric(12,4),
  chargeable_cbm numeric(12,4) generated always as
    (case when shipment_type = 'LCL' then greatest(1::numeric, volume_cbm) else null end) stored,
  -- All item prices are USD; currency is the preferred display currency.
  currency public.quote_currency not null default 'USD',
  exchange_rate numeric(18,6) not null check (exchange_rate > 0 and exchange_rate <> 'NaN'::numeric),
  show_vat_included boolean not null default false,
  payment_term text not null default '',
  status public.quote_status not null default 'DRAFT',
  terms_template_id uuid references public.terms_templates(id) on delete set null,
  -- Snapshot terms into each quotation so template edits cannot change sent terms.
  remarks text not null default '',
  exclusions text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, owner_id),
  constraint exw_requires_pickup check (incoterm <> 'EXW' or nullif(btrim(pickup_address), '') is not null),
  constraint shipment_dimensions check (
    (shipment_type = 'FCL' and nullif(btrim(container_type), '') is not null
      and container_qty is not null and container_qty > 0
      and packages is null and gross_weight_kg is null and volume_cbm is null)
    or
    (shipment_type = 'LCL' and packages is not null and packages > 0
      and gross_weight_kg is not null and gross_weight_kg >= 0 and gross_weight_kg <> 'NaN'::numeric
      and volume_cbm is not null and volume_cbm >= 0 and volume_cbm <> 'NaN'::numeric
      and container_type is null and container_qty is null and dem_det_free_days is null)
  )
);

create table public.quotation_items (
  id uuid primary key default gen_random_uuid(),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  position integer not null default 0 check (position >= 0),
  charge_group public.charge_group not null,
  charge_name text not null check (btrim(charge_name) <> ''),
  unit public.charge_unit not null,
  -- Trigger fills qty from shipment if omitted; explicit overrides are supported.
  qty numeric(12,4) not null check (qty > 0 and qty <> 'NaN'::numeric),
  is_at_cost boolean not null default false,
  buying_unit_price numeric(16,4) not null default 0 check (buying_unit_price >= 0 and buying_unit_price <> 'NaN'::numeric),
  selling_unit_price numeric(16,4) not null default 0 check (selling_unit_price >= 0 and selling_unit_price <> 'NaN'::numeric),
  vat_rate smallint not null check (vat_rate in (0, 8, 10)),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.email_schedules (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  quotation_id uuid not null,
  mode public.schedule_mode not null,
  cadence public.schedule_cadence,
  recipients text[] not null check (cardinality(recipients) > 0 and array_position(recipients, null) is null),
  internal_reminder_email text not null,
  enabled boolean not null default false,
  next_run_at timestamptz not null,
  last_sent_at timestamptz,
  -- Records which rate period the selected quotation was approved for.
  rate_period_start date,
  last_sent_period_start date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (quotation_id, owner_id) references public.quotations(id, owner_id) on delete cascade,
  check ((mode = 'RATE_UPDATE' and cadence is not null and rate_period_start is not null)
    or (mode = 'AUTO_FOLLOW_UP' and cadence is null and rate_period_start is null))
);
comment on table public.email_schedules is
  'Storage only. Future cron must check current-period APPROVED before rate emails; otherwise remind sales. Follow-up at valid_until - 2 days, excluding ACCEPTED, DRAFT and EXPIRED. Recheck immediately before sending and deduplicate deliveries.';

create index quotations_owner_idx on public.quotations(owner_id);
create index quotations_validity_idx on public.quotations(valid_until, status);
create index quotation_items_quote_idx on public.quotation_items(quotation_id, position, id);
create index terms_templates_owner_idx on public.terms_templates(owner_id);
create index email_schedules_owner_idx on public.email_schedules(owner_id);
create index email_schedules_quote_idx on public.email_schedules(quotation_id, owner_id);
create index email_schedules_due_idx on public.email_schedules(next_run_at) where enabled;

create function private.set_quote_code() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  quote_year integer := extract(year from now() at time zone 'Asia/Ho_Chi_Minh');
  serial_number bigint;
begin
  if tg_op = 'UPDATE' then
    if new.quote_code is distinct from old.quote_code or new.owner_id is distinct from old.owner_id then
      raise exception 'quote_code and owner_id are immutable';
    end if;
    return new;
  end if;
  insert into private.quote_counters as c (year, last_number) values (quote_year, 1)
  on conflict (year) do update set last_number = c.last_number + 1
  returning last_number into serial_number;
  new.quote_code := 'QT-' || quote_year || '-' ||
    lpad(serial_number::text, greatest(4, length(serial_number::text)), '0');
  return new;
end;
$$;
create trigger quotations_code before insert or update on public.quotations
for each row execute function private.set_quote_code();

create function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
create trigger quotations_updated before update on public.quotations for each row execute function private.touch_updated_at();
create trigger quotation_items_updated before update on public.quotation_items for each row execute function private.touch_updated_at();
create trigger terms_templates_updated before update on public.terms_templates for each row execute function private.touch_updated_at();
create trigger email_schedules_updated before update on public.email_schedules for each row execute function private.touch_updated_at();

create function private.default_item_values() returns trigger
language plpgsql set search_path = '' as $$
declare shipment public.quotations;
begin
  select * into shipment from public.quotations where id = new.quotation_id;
  if not found then raise exception 'Quotation not found or not accessible'; end if;
  if (new.unit = 'CONT' and shipment.shipment_type <> 'FCL')
    or (new.unit = 'CBM' and shipment.shipment_type <> 'LCL') then
    raise exception 'Unit incompatible with shipment type';
  end if;
  if new.qty is null then
    new.qty := case new.unit when 'CONT' then shipment.container_qty
      when 'CBM' then shipment.chargeable_cbm else 1 end;
  end if;
  if new.vat_rate is null then
    new.vat_rate := case when new.charge_group = 'DESTINATION_LOCAL_CHARGES' then 8 else 0 end;
  end if;
  return new;
end;
$$;
create trigger quotation_items_defaults before insert or update on public.quotation_items
for each row execute function private.default_item_values();

alter table public.quotations enable row level security;
alter table public.quotation_items enable row level security;
alter table public.terms_templates enable row level security;
alter table public.email_schedules enable row level security;

-- Authenticated accounts can operate only on their own internal records.
create policy quotations_owner on public.quotations for all to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy quotation_items_owner on public.quotation_items for all to authenticated
using (exists (select 1 from public.quotations q where q.id = quotation_id and q.owner_id = (select auth.uid())))
with check (exists (select 1 from public.quotations q where q.id = quotation_id and q.owner_id = (select auth.uid())));
create policy terms_read on public.terms_templates for select to authenticated
using (owner_id is null or owner_id = (select auth.uid()));
create policy terms_insert on public.terms_templates for insert to authenticated
with check (owner_id = (select auth.uid()));
create policy terms_update on public.terms_templates for update to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy terms_delete on public.terms_templates for delete to authenticated
using (owner_id = (select auth.uid()));
create policy schedules_owner on public.email_schedules for all to authenticated
using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on public.quotations, public.quotation_items, public.terms_templates, public.email_schedules from public, anon, authenticated;
grant select, insert, update, delete on public.quotations, public.quotation_items, public.terms_templates, public.email_schedules to authenticated, service_role;

-- This is the ONLY anonymous read entry point. No SELECT *, cost, profit or margin.
-- UUID token is a bearer secret. Disabled, draft, expired and invalid tokens return NULL.
create function public.get_public_quotation(p_token uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'quote_code', q.quote_code, 'customer_name', q.customer_name, 'sales_person', q.sales_person,
    'shipment_type', q.shipment_type, 'incoterm', q.incoterm, 'pol', q.pol, 'pod', q.pod,
    'pickup_address', q.pickup_address, 'commodity', q.commodity, 'carrier', q.carrier,
    'etd', q.etd, 'transit_time', q.transit_time, 'valid_until', q.valid_until,
    'container_type', q.container_type, 'container_qty', q.container_qty,
    'dem_det_free_days', q.dem_det_free_days, 'packages', q.packages,
    'gross_weight_kg', q.gross_weight_kg, 'volume_cbm', q.volume_cbm, 'chargeable_cbm', q.chargeable_cbm,
    'currency', q.currency, 'exchange_rate', q.exchange_rate, 'show_vat_included', q.show_vat_included,
    'payment_term', q.payment_term, 'status', q.status, 'remarks', q.remarks, 'exclusions', q.exclusions,
    'items', coalesce((
      select jsonb_agg(jsonb_build_object(
        'position', i.position, 'charge_group', i.charge_group, 'charge_name', i.charge_name,
        'unit', i.unit, 'qty', i.qty, 'is_at_cost', i.is_at_cost,
        'selling_unit_price', case when i.is_at_cost then null else i.selling_unit_price end,
        'vat_rate', i.vat_rate
      ) order by i.position, i.id)
      from public.quotation_items i where i.quotation_id = q.id
    ), '[]'::jsonb)
  )
  from public.quotations q
  where q.public_token = p_token and q.public_enabled
    and q.status in ('APPROVED', 'SENT', 'ACCEPTED')
    and q.valid_until >= (now() at time zone 'Asia/Ho_Chi_Minh')::date;
$$;
revoke all on function public.get_public_quotation(uuid) from public, anon, authenticated;
grant execute on function public.get_public_quotation(uuid) to anon, authenticated, service_role;
revoke all on all functions in schema private from public, anon, authenticated;

insert into public.terms_templates(name, route_scope, shipment_type, incoterm, remarks, exclusions) values
('Asia Inbound FCL', 'ASIA_INBOUND', 'FCL', 'FOB',
 'Rates subject to space and equipment availability. Free time as stated in this quotation.',
 'Excludes import duty, import VAT, customs inspection, storage, demurrage and detention unless expressly quoted.'),
('Asia Inbound LCL EXW', 'ASIA_INBOUND', 'LCL', 'EXW',
 'Minimum chargeable volume: 1 CBM. Subject to final measured volume. Pickup address must be confirmed.',
 'Excludes import duty, import VAT, inspection, storage and services not expressly quoted.'),
('US/EU Inbound', 'US_EU_INBOUND', null, null,
 'Confirm origin country, routing and applicable origin formalities before approval.',
 'Excludes duties, import VAT, inspections and storage unless quoted. US-only items such as MPF, HMF or FDA apply only where relevant to the actual US shipment; never apply automatically to EU or Asia routes.');

commit;
