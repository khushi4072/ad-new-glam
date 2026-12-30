-- Runs after schema.sql + seed.sql. Every check raises an error if it fails,
-- so CI goes red. Run locally with:  psql -v ON_ERROR_STOP=1 -f <this file>
\set ON_ERROR_STOP 1
insert into auth.users (id, email, raw_user_meta_data) values
  ('11111111-1111-1111-1111-111111111111', 'admin@test.local', '{"full_name":"Test Admin"}'),
  ('22222222-2222-2222-2222-222222222222', 'cust@test.local',  '{"full_name":"Test Customer"}');
-- promoting from the SQL editor (no JWT) must work
update public.profiles set role = 'admin' where email = 'admin@test.local';
update public.products set status = 'draft' where slug = 'scalp-tonic';

do $$
declare n int; total numeric; oid uuid;
begin
  -- anon: only live products, no coupons
  set local role anon;
  select count(*) into n from public.products where status = 'draft';
  if n <> 0 then raise exception 'FAIL anon can see drafts'; end if;
  begin perform 1 from public.coupons; raise exception 'FAIL anon can read coupons';
  exception when insufficient_privilege then null; end;
  reset role;

  -- customer
  perform set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
  set local role authenticated;
  begin update public.profiles set role = 'admin' where id = auth.uid(); raise exception 'FAIL customer self-promoted';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  begin insert into public.orders (user_id, amount) values (auth.uid(), 1); raise exception 'FAIL customer inserted an order';
  exception when insufficient_privilege then null; end;
  update public.products set price = 1 where slug = 'rose-dew';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL customer changed a price'; end if;

  insert into public.cart (user_id, product_id, quantity) select auth.uid(), id, 2 from public.products where slug = 'rose-dew';
  insert into public.cart (user_id, product_id, quantity) select auth.uid(), id, 1 from public.products where slug = 'velvet-petal';
  oid := public.place_order('cod', 'welcome10', '{"city":"Pune"}');
  select amount into total from public.orders where id = oid;
  -- 2 x 1890 + 1590 = 5370, minus 10% = 4833, free shipping over 2999
  if total <> 4833 then raise exception 'FAIL order total %, expected 4833', total; end if;
  select count(*) into n from public.cart;
  if n <> 0 then raise exception 'FAIL cart not emptied'; end if;
  -- tax snapshot copied onto order lines
  select count(*) into n from public.order_items where order_id = oid and sku is not null and hsn_code is not null and gst_rate = 18;
  if n <> 2 then raise exception 'FAIL order_items missing SKU/HSN/GST snapshot (% rows)', n; end if;
  reset role;

  select stock into n from public.products where slug = 'rose-dew';
  if n <> 48 then raise exception 'FAIL stock is %, expected 48', n; end if;
  select used_count into n from public.coupons where code = 'WELCOME10';
  if n <> 1 then raise exception 'FAIL coupon used_count %', n; end if;

  -- admin sees everything
  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  set local role authenticated;
  select count(*) into n from public.orders;
  if n <> 1 then raise exception 'FAIL admin sees % orders', n; end if;
  select count(*) into n from public.products where status = 'draft';
  if n <> 1 then raise exception 'FAIL admin cannot see drafts'; end if;
  reset role;

  -- SKU is auto-filled, unique, and HSN format is enforced
  select count(*) into n from public.products where sku is null or hsn_code is null;
  if n <> 0 then raise exception 'FAIL % products without SKU/HSN', n; end if;
  insert into public.products (name, slug, price) values ('Auto Sku', 'auto-sku', 10);
  perform 1 from public.products where slug = 'auto-sku' and sku = 'GG-AUTO-SKU';
  if not found then raise exception 'FAIL SKU not auto-generated'; end if;
  begin insert into public.products (name, slug, price, sku) values ('Dup', 'dup-sku', 10, 'gg-auto-sku'); raise exception 'FAIL duplicate SKU accepted';
  exception when unique_violation then null; end;
  begin update public.products set hsn_code = '12345' where slug = 'auto-sku'; raise exception 'FAIL bad HSN accepted';
  exception when check_violation then null; end;

  -- order lifecycle: pending → processing → shipped → delivered
  perform set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
  set local role authenticated;
  update public.orders set status = 'cancelled' where id = oid;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL customer changed an order status'; end if;
  reset role;

  perform set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
  set local role authenticated;
  update public.orders set status = 'processing' where id = oid;
  begin update public.orders set status = 'shipped' where id = oid; raise exception 'FAIL shipped without tracking';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  update public.orders set status = 'shipped', courier = 'Delhivery', tracking_number = 'DL123' where id = oid;
  begin update public.orders set status = 'processing' where id = oid; raise exception 'FAIL order moved backwards';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  update public.orders set status = 'delivered' where id = oid;
  perform 1 from public.orders where id = oid and shipped_at is not null and delivered_at is not null;
  if not found then raise exception 'FAIL shipped_at / delivered_at not stamped'; end if;
  begin update public.orders set status = 'cancelled' where id = oid; raise exception 'FAIL delivered order cancelled';
  exception when raise_exception then if sqlerrm like 'FAIL%' then raise; end if; end;
  reset role;

  -- the customer can read the timeline of their own order
  perform set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
  set local role authenticated;
  select count(*) into n from public.order_events where order_id = oid;
  if n <> 4 then raise exception 'FAIL expected 4 timeline events, got %', n; end if;
  perform 1 from public.order_events where order_id = oid and status = 'shipped' and note = 'Delhivery · DL123';
  if not found then raise exception 'FAIL shipped event missing tracking note'; end if;
  reset role;

  -- Delhivery scans: a booked order, moved by the webhook role
  insert into public.orders (user_id, amount, status, courier, tracking_number, delhivery_waybill)
  values ('22222222-2222-2222-2222-222222222222', 100, 'processing', 'Delhivery', 'WB1', 'WB1') returning id into oid;
  perform set_config('request.jwt.claim.sub', '', true);
  set local role service_role;
  if public.apply_courier_scan('NOPE', 'Delivered', 'DL', now()) <> 'unknown' then raise exception 'FAIL unknown waybill'; end if;
  if public.apply_courier_scan('WB1', 'Manifested', 'UD', '2026-01-01 10:00+05:30') <> 'noted' then raise exception 'FAIL manifested must not ship'; end if;
  if public.apply_courier_scan('WB1', 'In Transit', 'UD', '2026-01-02 10:00+05:30') <> 'shipped' then raise exception 'FAIL pickup did not ship'; end if;
  if public.apply_courier_scan('WB1', 'Delivered', 'DL', '2026-01-01 11:00+05:30') <> 'stale' then raise exception 'FAIL stale scan applied'; end if;
  if public.apply_courier_scan('WB1', 'In Transit', 'RT', '2026-01-03 10:00+05:30') <> 'noted' then raise exception 'FAIL return moved the order'; end if;
  if public.apply_courier_scan('WB1', 'RTO', 'DL', '2026-01-04 10:00+05:30') <> 'noted' then raise exception 'FAIL RTO counted as delivered'; end if;
  perform 1 from public.orders where id = oid and status::text = 'shipped' and courier_status = 'RTO';
  if not found then raise exception 'FAIL RTO state'; end if;
  reset role;
  -- a customer calling the function directly changes nothing
  perform set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
  set local role authenticated;
  if public.apply_courier_scan('WB1', 'Delivered', 'DL', now()) <> 'unknown' then raise exception 'FAIL customer applied a scan'; end if;
  reset role;
  perform set_config('request.jwt.claim.sub', '', true);
  set local role service_role;
  if public.apply_courier_scan('WB1', 'Delivered', 'DL', '2026-01-05 10:00+05:30') <> 'delivered' then raise exception 'FAIL delivered scan'; end if;
  reset role;

  raise notice 'All database checks passed';
end $$;
