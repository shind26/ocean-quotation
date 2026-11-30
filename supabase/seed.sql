-- Run in Supabase SQL Editor as postgres, AFTER all three migrations.
-- If Auth contains exactly one user, leave owner_email empty.
-- If Auth contains several users, enter the intended Sales login email below.
-- Rerunning preserves existing sample quotations and any edits made to them.
begin;

do $$
declare
  owner_email text := ''; -- Example: 'sales@yourcompany.com'
  owner_uuid uuid;
  user_count integer;
  fcl_uuid uuid;
  lcl_uuid uuid;
  inserted_uuid uuid;
  local_day date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  if nullif(btrim(owner_email), '') is null then
    select count(*) into user_count from auth.users;
    if user_count <> 1 then
      raise exception 'Có % tài khoản Auth. Hãy tạo tài khoản Sales trước, hoặc điền email đăng nhập vào owner_email ở đầu script.', user_count;
    end if;
    select id into owner_uuid from auth.users limit 1;
  else
    select id into owner_uuid from auth.users where lower(email) = lower(btrim(owner_email));
    if owner_uuid is null then
      raise exception 'Không tìm thấy tài khoản Auth có email %. Tạo tài khoản trong Authentication > Users trước.', owner_email;
    end if;
  end if;

  perform set_config('quotation_seed.owner_id', owner_uuid::text, true);
  fcl_uuid := md5(owner_uuid::text || ':sample-fcl-v1')::uuid;
  lcl_uuid := md5(owner_uuid::text || ':sample-lcl-exw-v1')::uuid;

  insert into public.quotations (
    id, owner_id, customer_name, customer_email, sales_person, shipment_type, incoterm,
    pol, pod, commodity, carrier, etd, transit_time, valid_until,
    container_type, container_qty, dem_det_free_days, currency, exchange_rate,
    show_vat_included, payment_term, status, public_enabled, remarks, exclusions
  ) values (
    fcl_uuid, owner_uuid, 'Công ty TNHH An Phát (Mẫu)', 'anphat@example.invalid', 'Sales mẫu', 'FCL', 'FOB',
    'Shanghai, China', 'Cát Lái, Việt Nam', 'Hàng tiêu dùng', 'Yang Ming', local_day + 5, '5–7 ngày', local_day + 14,
    '40''HC', 2, '14 DEM + 7 DET', 'USD', 25000,
    false, 'Thanh toán trước khi nhận D/O', 'DRAFT', false,
    E'DỮ LIỆU MẪU: giá và tỷ giá chỉ để kiểm tra giao diện.\nGiá phụ thuộc tình trạng chỗ và vỏ container khi đặt chỗ.',
    'Chưa gồm thuế nhập khẩu, VAT hàng nhập khẩu, kiểm hóa, lưu kho và lưu container ngoài thời gian miễn phí.'
  ) on conflict (id) do nothing returning id into inserted_uuid;

  if inserted_uuid is not null then
    insert into public.quotation_items (
      quotation_id, position, charge_group, charge_name, unit, qty, buying_unit_price, selling_unit_price, vat_rate, is_at_cost
    ) values
      (fcl_uuid, 0, 'OCEAN_FREIGHT', 'Ocean freight', 'CONT', 2, 330, 420, 0, false),
      (fcl_uuid, 1, 'DESTINATION_LOCAL_CHARGES', 'THC', 'CONT', 2, 110, 125, 8, false),
      (fcl_uuid, 2, 'DESTINATION_LOCAL_CHARGES', 'D/O & Documentation', 'BILL', 1, 30, 45, 8, false),
      (fcl_uuid, 3, 'DESTINATION_LOCAL_CHARGES', 'Cleaning fee', 'CONT', 2, 0, 0, 8, true);
  end if;

  inserted_uuid := null;
  insert into public.quotations (
    id, owner_id, customer_name, customer_email, sales_person, shipment_type, incoterm,
    pol, pod, pickup_address, commodity, carrier, etd, transit_time, valid_until,
    packages, gross_weight_kg, volume_cbm, currency, exchange_rate, show_vat_included,
    payment_term, status, public_enabled, remarks, exclusions
  ) values (
    lcl_uuid, owner_uuid, 'Công ty CP Minh Long (Mẫu)', 'minhlong@example.invalid', 'Sales mẫu', 'LCL', 'EXW',
    'Shenzhen, China', 'Hải Phòng, Việt Nam', 'Kho mẫu, Baoan District, Shenzhen, China',
    'Phụ kiện điện tử', 'Đại lý gom hàng mẫu', local_day + 7, '7–10 ngày', local_day + 14,
    3, 180, 0.65, 'VND', 25000, true,
    'Thanh toán trước khi giao hàng', 'DRAFT', false,
    E'DỮ LIỆU MẪU: giá và tỷ giá chỉ để kiểm tra giao diện.\nThể tích thực tế 0,65 CBM, áp dụng tối thiểu 1 CBM tính phí.\nXác nhận lại địa chỉ lấy hàng trước khi đặt dịch vụ.',
    'Chưa gồm thuế nhập khẩu, VAT hàng nhập khẩu, kiểm hóa, lưu kho và các dịch vụ ngoài bảng phí.'
  ) on conflict (id) do nothing returning id into inserted_uuid;

  if inserted_uuid is not null then
    insert into public.quotation_items (
      quotation_id, position, charge_group, charge_name, unit, qty, buying_unit_price, selling_unit_price, vat_rate, is_at_cost
    ) values
      (lcl_uuid, 0, 'OCEAN_FREIGHT', 'Ocean freight LCL', 'CBM', 1, 35, 55, 0, false),
      (lcl_uuid, 1, 'DESTINATION_LOCAL_CHARGES', 'CFS', 'CBM', 1, 0, 18, 8, false),
      (lcl_uuid, 2, 'DESTINATION_LOCAL_CHARGES', 'D/O & Handling', 'BILL', 1, 20, 30, 8, false),
      (lcl_uuid, 3, 'ORIGIN_EXW_CHARGES', 'Pick up', 'TRUCK', 1, 80, 100, 0, false),
      (lcl_uuid, 4, 'ORIGIN_EXW_CHARGES', 'Customs clearance', 'SET', 1, 0, 0, 0, true);
  end if;
end;
$$;

select q.quote_code, q.customer_name, q.shipment_type, q.incoterm, q.status,
  q.volume_cbm, q.chargeable_cbm, count(i.id) as fee_lines,
  '/quotes/' || q.id || '/edit' as editor_path
from public.quotations q
left join public.quotation_items i on i.quotation_id = q.id
where q.owner_id = current_setting('quotation_seed.owner_id')::uuid
  and q.id in (
    md5(q.owner_id::text || ':sample-fcl-v1')::uuid,
    md5(q.owner_id::text || ':sample-lcl-exw-v1')::uuid
  )
group by q.id
order by q.shipment_type;

commit;
