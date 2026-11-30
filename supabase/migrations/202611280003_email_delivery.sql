begin;
alter table public.quotations add column approved_at timestamptz;
update public.quotations set approved_at = updated_at where status in ('APPROVED', 'SENT', 'ACCEPTED');
create function private.track_quote_approval() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Saving APPROVED is an explicit approval of this persisted revision.
  if new.status = 'APPROVED' then new.approved_at := clock_timestamp();
  elsif tg_op = 'INSERT' then new.approved_at := null;
  else new.approved_at := old.approved_at;
  end if;
  return new;
end;
$$;
create trigger quotations_approval before insert or update on public.quotations
for each row execute function private.track_quote_approval();
revoke all on function private.track_quote_approval() from public, anon, authenticated;

create unique index email_schedules_quote_mode_unique on public.email_schedules(quotation_id, mode);
alter table public.email_schedules add constraint recipients_bounded check (cardinality(recipients) <= 10);

create table private.email_daily_counters (
  day date primary key,
  reserved integer not null check (reserved >= 0)
);
create table private.email_deliveries (
  delivery_key text primary key check (length(delivery_key) = 64),
  quotation_id uuid not null references public.quotations(id) on delete cascade,
  kind text not null check (kind in ('MANUAL','RATE_UPDATE','FOLLOW_UP','INTERNAL_REMINDER')),
  recipient text not null,
  -- Immutable, allowlisted customer DTO/template snapshot. Never store buying data.
  payload jsonb not null,
  state text not null default 'PENDING' check (state in ('PENDING','SENDING','SENT','FAILED','REVIEW')),
  lease_token uuid,
  lease_until timestamptz,
  first_attempt_at timestamptz,
  retry_after timestamptz,
  resend_id text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
revoke all on private.email_deliveries, private.email_daily_counters from public, anon, authenticated;
alter table private.email_deliveries enable row level security;
alter table private.email_daily_counters enable row level security;

create function public.reserve_email_delivery(
  p_key text, p_quotation_id uuid, p_kind text, p_recipient text, p_payload jsonb, p_daily_limit integer default 90
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  delivery private.email_deliveries;
  claimed uuid := gen_random_uuid();
  local_day date := (clock_timestamp() at time zone 'Asia/Ho_Chi_Minh')::date;
  day_count integer;
begin
  if p_daily_limit < 1 or p_daily_limit > 10000 then raise exception 'Invalid daily limit'; end if;
  insert into private.email_deliveries(delivery_key, quotation_id, kind, recipient, payload)
  values (p_key, p_quotation_id, p_kind, lower(p_recipient), p_payload) on conflict do nothing;
  select * into strict delivery from private.email_deliveries where delivery_key = p_key for update;
  if delivery.quotation_id <> p_quotation_id or delivery.kind <> p_kind or delivery.recipient <> lower(p_recipient) then
    raise exception 'Delivery key collision';
  end if;
  if delivery.state = 'SENT' then return jsonb_build_object('state', 'sent'); end if;
  if delivery.state = 'REVIEW' then return jsonb_build_object('state', 'review'); end if;
  if delivery.lease_until > clock_timestamp() or delivery.retry_after > clock_timestamp() then
    return jsonb_build_object('state', 'busy');
  end if;
  -- Resend keeps idempotency keys for 24h. Never automatically retry an ambiguous
  -- request after that window; leave a durable REVIEW record for the operator.
  if delivery.first_attempt_at < clock_timestamp() - interval '23 hours' then
    update private.email_deliveries set state = 'REVIEW', lease_token = null, lease_until = null where delivery_key = p_key;
    return jsonb_build_object('state', 'review');
  end if;
  if delivery.first_attempt_at is null then
    insert into private.email_daily_counters(day, reserved) values (local_day, 0) on conflict do nothing;
    update private.email_daily_counters set reserved = reserved + 1
      where day = local_day and reserved < p_daily_limit returning reserved into day_count;
    if not found then return jsonb_build_object('state', 'quota'); end if;
  end if;
  update private.email_deliveries set state = 'SENDING', lease_token = claimed,
    lease_until = clock_timestamp() + interval '5 minutes', retry_after = null,
    first_attempt_at = coalesce(first_attempt_at, clock_timestamp()) where delivery_key = p_key;
  return jsonb_build_object('state', 'ready', 'lease', claimed, 'payload', delivery.payload);
end;
$$;

create function public.finish_email_delivery(p_key text, p_lease uuid, p_success boolean, p_resend_id text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  update private.email_deliveries set state = case when p_success then 'SENT' else 'FAILED' end,
    resend_id = case when p_success then p_resend_id else resend_id end,
    sent_at = case when p_success then clock_timestamp() else sent_at end,
    lease_token = null, lease_until = null,
    retry_after = case when p_success then null else clock_timestamp() + interval '15 minutes' end
  where delivery_key = p_key and lease_token = p_lease and state = 'SENDING';
  return found;
end;
$$;
revoke all on function public.reserve_email_delivery(text,uuid,text,text,jsonb,integer) from public, anon, authenticated;
revoke all on function public.finish_email_delivery(text,uuid,boolean,text) from public, anon, authenticated;
grant execute on function public.reserve_email_delivery(text,uuid,text,text,jsonb,integer),
  public.finish_email_delivery(text,uuid,boolean,text) to service_role;
comment on table private.email_deliveries is 'Service-only outbox with immutable safe payloads, leases, daily reservations and manual-review fallback after 23 hours.';
comment on table public.email_schedules is 'Owner-managed rate update and follow-up schedules. Application Cron checks current-period approval, public sharing, validity and acceptance immediately before delivery.';
commit;
