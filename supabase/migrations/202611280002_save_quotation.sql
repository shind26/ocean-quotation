-- Atomic header + item save, with owner RLS and optimistic concurrency.
begin;
create function public.save_quotation(
  p_values jsonb,
  p_id uuid default null,
  p_expected_updated_at timestamptz default null
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  q public.quotations;
  saved_id uuid;
  previous_updated_at timestamptz;
  saved_updated_at timestamptz;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if jsonb_typeof(p_values->'items') is distinct from 'array' then raise exception 'Items must be an array'; end if;
  if jsonb_array_length(p_values->'items') < 1 or jsonb_array_length(p_values->'items') > 200 then
    raise exception 'Expected between 1 and 200 items';
  end if;
  q := jsonb_populate_record(null::public.quotations,
    p_values || jsonb_build_object('etd', nullif(p_values->>'etd', '')));
  if q.shipment_type = 'FCL' then
    q.packages := null; q.gross_weight_kg := null; q.volume_cbm := null;
  else
    q.container_type := null; q.container_qty := null; q.dem_det_free_days := null;
  end if;
  if q.public_enabled and (q.status not in ('APPROVED', 'SENT', 'ACCEPTED')
      or q.valid_until < (now() at time zone 'Asia/Ho_Chi_Minh')::date) then
    raise exception 'Only approved, valid quotations can be shared';
  end if;

  if p_id is null then
    insert into public.quotations (
      owner_id, customer_name, customer_email, sales_person, shipment_type, incoterm,
      pol, pod, pickup_address, commodity, carrier, etd, transit_time, valid_until,
      container_type, container_qty, dem_det_free_days, packages, gross_weight_kg, volume_cbm,
      currency, exchange_rate, show_vat_included, payment_term, status, public_enabled, remarks, exclusions
    ) values (
      auth.uid(), q.customer_name, q.customer_email, q.sales_person, q.shipment_type, q.incoterm,
      q.pol, q.pod, q.pickup_address, q.commodity, q.carrier, q.etd, q.transit_time, q.valid_until,
      q.container_type, q.container_qty, q.dem_det_free_days, q.packages, q.gross_weight_kg, q.volume_cbm,
      q.currency, q.exchange_rate, q.show_vat_included, q.payment_term, q.status, q.public_enabled, q.remarks, q.exclusions
    ) returning id, updated_at into saved_id, saved_updated_at;
  else
    select updated_at into previous_updated_at from public.quotations
      where id = p_id and owner_id = auth.uid() for update;
    if not found then raise exception 'Quotation not found' using errcode = '42501'; end if;
    if p_expected_updated_at is distinct from previous_updated_at then raise exception 'QUOTE_CONFLICT'; end if;
    update public.quotations set
      customer_name = q.customer_name, customer_email = q.customer_email, sales_person = q.sales_person,
      shipment_type = q.shipment_type, incoterm = q.incoterm, pol = q.pol, pod = q.pod,
      pickup_address = q.pickup_address, commodity = q.commodity, carrier = q.carrier, etd = q.etd,
      transit_time = q.transit_time, valid_until = q.valid_until, container_type = q.container_type,
      container_qty = q.container_qty, dem_det_free_days = q.dem_det_free_days, packages = q.packages,
      gross_weight_kg = q.gross_weight_kg, volume_cbm = q.volume_cbm, currency = q.currency,
      exchange_rate = q.exchange_rate, show_vat_included = q.show_vat_included, payment_term = q.payment_term,
      status = q.status, public_enabled = q.public_enabled, remarks = q.remarks, exclusions = q.exclusions
    where id = p_id returning id, updated_at into saved_id, saved_updated_at;
    delete from public.quotation_items where quotation_id = saved_id;
  end if;

  insert into public.quotation_items (
    quotation_id, position, charge_group, charge_name, unit, qty, is_at_cost,
    buying_unit_price, selling_unit_price, vat_rate
  ) select saved_id, (item.ordinality - 1)::integer,
    (item.value->>'charge_group')::public.charge_group, item.value->>'charge_name',
    (item.value->>'unit')::public.charge_unit, (item.value->>'qty')::numeric,
    (item.value->>'is_at_cost')::boolean, (item.value->>'buying_unit_price')::numeric,
    (item.value->>'selling_unit_price')::numeric, (item.value->>'vat_rate')::smallint
  from jsonb_array_elements(p_values->'items') with ordinality as item(value, ordinality);
  return jsonb_build_object('id', saved_id, 'updated_at', saved_updated_at);
end;
$$;
revoke all on function public.save_quotation(jsonb, uuid, timestamptz) from public, anon, authenticated;
grant execute on function public.save_quotation(jsonb, uuid, timestamptz) to authenticated;
commit;
