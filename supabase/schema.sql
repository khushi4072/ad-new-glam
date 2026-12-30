-- =============================================================================
-- The Graceful Glamourr: one Supabase schema for the storefront AND the admin
-- -----------------------------------------------------------------------------
-- Run the whole file in Supabase → SQL Editor. It is safe to run again: every
-- statement is "create if missing" or "replace", so it also upgrades a project
-- that already has the older admin or storefront schema.
--
--   Storefront (anon / customer)        Admin portal (role = 'admin')
--   - read active products, categories  - full read/write on everything
--   - own profile, cart, wishlist       - order + payment status
--   - place_order() / apply_coupon()    - product image uploads (Storage)
--
-- After running this, run seed.sql to load the storefront's catalogue.
-- =============================================================================

set client_min_messages = warning;
create extension if not exists "pgcrypto";

-- 1. ENUMS -------------------------------------------------------------------
do $$ begin create type public.user_role      as enum ('admin', 'customer');                              exception when duplicate_object then null; end $$;
do $$ begin create type public.product_status as enum ('active', 'draft');                                exception when duplicate_object then null; end $$;
do $$ begin create type public.order_status   as enum ('pending', 'processing', 'completed', 'cancelled'); exception when duplicate_object then null; end $$;
-- order lifecycle: pending → processing → shipped → delivered (or cancelled).
-- 'completed' is the old final step, kept so existing rows stay valid.
-- New enum values must not be USED in this file: the SQL editor runs it as one
-- transaction, and Postgres refuses a value added in the same transaction.
alter type public.order_status add value if not exists 'shipped'   after 'processing';
alter type public.order_status add value if not exists 'delivered' after 'shipped';
do $$ begin create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'refunded');     exception when duplicate_object then null; end $$;

-- 2. TABLES --------------------------------------------------------------------

-- profiles: one row per auth user, created by the trigger below
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade
);
alter table public.profiles add column if not exists full_name  text;
alter table public.profiles add column if not exists email      text;
alter table public.profiles add column if not exists phone      text;
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists role       public.user_role not null default 'customer';
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz not null default now();

-- categories: `slug` is what the storefront uses as the category id ('skincare')
create table if not exists public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null
);
alter table public.categories add column if not exists slug        text;
alter table public.categories add column if not exists description text;
alter table public.categories add column if not exists image       text;
alter table public.categories add column if not exists sort_order  integer not null default 0;
alter table public.categories add column if not exists created_at  timestamptz not null default now();
update public.categories
   set slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
 where slug is null;
alter table public.categories alter column slug set not null;
create unique index if not exists categories_slug_key on public.categories (slug);

-- products: field names follow the storefront (`price_was`, `image`, `gallery`)
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  price numeric(12,2) not null check (price >= 0)
);
-- upgrade path from the first admin schema
do $$ begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'compare_at_price')
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'price_was') then
    alter table public.products rename column compare_at_price to price_was;
  end if;
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'image_url')
     and not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'products' and column_name = 'image') then
    alter table public.products rename column image_url to image;
  end if;
end $$;
alter table public.products add column if not exists slug        text;
alter table public.products add column if not exists description text;
alter table public.products add column if not exists category_id uuid references public.categories(id) on delete set null;
alter table public.products add column if not exists origin      text;
alter table public.products add column if not exists price_was   numeric(12,2) check (price_was is null or price_was >= 0);
alter table public.products add column if not exists rating      numeric(2,1) not null default 0 check (rating between 0 and 5);
alter table public.products add column if not exists shape       text check (shape in ('drop', 'jar', 'tube', 'perf', 'lip'));
alter table public.products add column if not exists color       text check (color ~ '^#[0-9a-fA-F]{6}$');
alter table public.products add column if not exists image       text;
alter table public.products add column if not exists gallery     text[] not null default '{}';
alter table public.products add column if not exists stock       integer not null default 0 check (stock >= 0);
alter table public.products add column if not exists status      public.product_status not null default 'active';
alter table public.products add column if not exists featured    boolean not null default false;
alter table public.products add column if not exists created_at  timestamptz not null default now();
alter table public.products add column if not exists updated_at  timestamptz not null default now();
update public.products
   set slug = trim(both '-' from regexp_replace(lower(name), '[^a-z0-9]+', '-', 'g'))
 where slug is null;
alter table public.products alter column slug set not null;
create unique index if not exists products_slug_key on public.products (slug);
create index if not exists products_category_idx on public.products (category_id);

-- Compliance & logistics fields (India GST invoicing, warehouse, shipping)
alter table public.products add column if not exists sku          text;
alter table public.products add column if not exists hsn_code     text check (hsn_code ~ '^[0-9]{4}([0-9]{2}){0,2}$');  -- 4, 6 or 8 digits
alter table public.products add column if not exists gst_rate     numeric(5,2) not null default 18 check (gst_rate between 0 and 40);  -- % included in price
alter table public.products add column if not exists barcode      text check (barcode ~ '^[0-9]{8,14}$');                -- EAN-8/13, UPC, GTIN-14
alter table public.products add column if not exists weight_grams integer check (weight_grams is null or weight_grams > 0);
-- a blank SKU becomes GG-<SLUG>, so every product always has one
create or replace function public.default_sku()
returns trigger language plpgsql as $$
begin
  if new.sku is null or trim(new.sku) = '' then new.sku := 'GG-' || upper(new.slug); end if;
  new.sku := upper(trim(new.sku));
  return new;
end;
$$;
drop trigger if exists products_default_sku on public.products;
create trigger products_default_sku before insert or update on public.products for each row execute procedure public.default_sku();
update public.products set sku = null where sku is null;  -- fires the trigger for existing rows
alter table public.products alter column sku set not null;
create unique index if not exists products_sku_key on public.products (sku);

create table if not exists public.coupons (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_type text not null check (discount_type in ('percent', 'fixed')),
  discount_value numeric(12,2) not null check (discount_value >= 0),
  min_order_amount numeric(12,2) not null default 0,
  max_uses integer check (max_uses is null or max_uses > 0),
  used_count integer not null default 0,
  starts_at timestamptz,
  expires_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.cart (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  quantity integer not null default 1 check (quantity > 0),
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

create table if not exists public.wishlist (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, product_id)
);

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null,
  status public.order_status not null default 'pending',
  payment_method text,
  payment_reference text,
  created_at timestamptz not null default now()
);
alter table public.orders add column if not exists number           bigint generated always as identity;
alter table public.orders add column if not exists subtotal         numeric(12,2) not null default 0;
alter table public.orders add column if not exists discount         numeric(12,2) not null default 0;
alter table public.orders add column if not exists shipping         numeric(12,2) not null default 0;
alter table public.orders add column if not exists coupon_code      text;
alter table public.orders add column if not exists shipping_address jsonb;
alter table public.orders add column if not exists updated_at       timestamptz not null default now();
-- fulfilment: courier + tracking, and when each step happened (set by a trigger)
alter table public.orders add column if not exists courier          text;
alter table public.orders add column if not exists tracking_number  text;
alter table public.orders add column if not exists tracking_url     text;
alter table public.orders add column if not exists shipped_at       timestamptz;
alter table public.orders add column if not exists delivered_at     timestamptz;
alter table public.orders add column if not exists cancelled_at     timestamptz;
alter table public.orders add column if not exists cancel_reason    text;
-- Delhivery booking (supabase/functions/delhivery). delhivery_waybill is set only
-- when the shipment was booked through the API; hand-typed AWBs leave it null.
alter table public.orders add column if not exists delhivery_waybill text;
alter table public.orders add column if not exists delhivery_attempt integer not null default 1;  -- Delhivery refuses a reused order id, so a re-booking needs a new one
alter table public.orders add column if not exists courier_status    text;                        -- latest scan, e.g. 'Dispatched' or 'RTO: In Transit'
alter table public.orders add column if not exists courier_status_at timestamptz;
create unique index if not exists orders_delhivery_waybill_key on public.orders (delhivery_waybill);
create index if not exists orders_status_idx on public.orders (status, created_at desc);
create index if not exists orders_user_idx on public.orders (user_id, created_at desc);

-- order_items: a snapshot of name and price, so later price edits don't rewrite history
create table if not exists public.order_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  image text,
  price numeric(12,2) not null,
  quantity integer not null check (quantity > 0)
);
create index if not exists order_items_order_idx on public.order_items (order_id);
-- tax snapshot for invoices: later product edits must not change past orders
alter table public.order_items add column if not exists sku      text;
alter table public.order_items add column if not exists hsn_code text;
alter table public.order_items add column if not exists gst_rate numeric(5,2);

-- order_events: the order's timeline, one row per status change (written by a trigger)
create table if not exists public.order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  status public.order_status not null,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists order_events_order_idx on public.order_events (order_id, created_at);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null,
  status public.payment_status not null default 'pending',
  method text not null,
  provider_reference text,
  created_at timestamptz not null default now()
);

-- every existing auth user gets a profile row (needed before the FKs below)
insert into public.profiles (id, full_name, email)
select u.id, coalesce(u.raw_user_meta_data ->> 'full_name', split_part(u.email, '@', 1)), u.email
  from auth.users u
on conflict (id) do nothing;

-- Extra foreign keys to profiles so the API can embed the customer:
--   supabase.from('orders').select('*, profiles(full_name, email)')
do $$ begin
  alter table public.orders   add constraint orders_profile_fk   foreign key (user_id) references public.profiles(id) on delete cascade;
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.payments add constraint payments_profile_fk foreign key (user_id) references public.profiles(id) on delete cascade;
exception when duplicate_object then null; end $$;

-- 3. FUNCTIONS & TRIGGERS ---------------------------------------------------

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

-- new auth user → profile row (role always starts as 'customer')
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', split_part(new.email, '@', 1)), new.email)
  on conflict (id) do nothing;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- backfill email for profiles created before the email column existed
update public.profiles p set email = u.email from auth.users u where u.id = p.id and p.email is null;

-- keep updated_at honest
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute procedure public.touch_updated_at();
drop trigger if exists orders_touch on public.orders;
create trigger orders_touch before update on public.orders for each row execute procedure public.touch_updated_at();
-- Order status rules. Moves only forward along
--   pending → processing → shipped → delivered   (steps may be skipped)
-- and can be cancelled until it is delivered. delivered, completed and
-- cancelled are final. Shipping needs a tracking number. Statuses are compared
-- as text so this function never touches a freshly added enum value.
create or replace function public.order_status_flow()
returns trigger language plpgsql set search_path = public as $$
declare
  flow constant text[] := array['pending', 'processing', 'shipped', 'delivered'];
  old_s text := old.status::text;
  new_s text := new.status::text;
begin
  if new_s = old_s then return new; end if;
  if old_s in ('delivered', 'completed', 'cancelled') then
    raise exception 'Order #% is % and can no longer change status', old.number, old_s;
  end if;
  if new_s = 'completed' then
    raise exception 'Use delivered instead of completed for order #%', old.number;
  end if;
  if new_s = 'cancelled' then
    new.cancelled_at := coalesce(new.cancelled_at, now());
    return new;
  end if;
  if array_position(flow, new_s) < array_position(flow, old_s) then
    raise exception 'Order #% cannot go back from % to %', old.number, old_s, new_s;
  end if;
  if new_s in ('shipped', 'delivered') then
    if coalesce(trim(new.tracking_number), '') = '' or coalesce(trim(new.courier), '') = '' then
      raise exception 'Add the courier and tracking number before shipping order #%', old.number;
    end if;
    new.shipped_at := coalesce(new.shipped_at, now());
  end if;
  if new_s = 'delivered' then new.delivered_at := coalesce(new.delivered_at, now()); end if;
  return new;
end;
$$;
drop trigger if exists orders_status_flow on public.orders;
create trigger orders_status_flow before update of status on public.orders
  for each row execute procedure public.order_status_flow();

-- every new order and every status change lands in order_events
create or replace function public.log_order_event()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status = old.status then return new; end if;
  insert into public.order_events (order_id, status, note, created_by)
  values (new.id, new.status,
          case new.status::text
            when 'shipped'   then concat_ws(' · ', new.courier, new.tracking_number)
            when 'cancelled' then nullif(trim(new.cancel_reason), '')
          end,
          auth.uid());
  return new;
end;
$$;
drop trigger if exists orders_log_event on public.orders;
create trigger orders_log_event after insert or update of status on public.orders
  for each row execute procedure public.log_order_event();

-- One Delhivery scan → the order. Called by the webhook (service_role) and by
-- the admin's "Refresh" button. Not security definer on purpose: RLS then limits
-- signed-in callers to admins. Scans can arrive late or twice, so older ones are
-- ignored. A parcel on its way back (RT, or DL + RTO) never counts as delivered.
create or replace function public.apply_courier_scan(
  p_waybill text, p_status text, p_status_type text, p_at timestamptz
) returns text language plpgsql set search_path = public as $$
declare
  o public.orders;
  st text := lower(trim(p_status));
  ty text := upper(trim(coalesce(p_status_type, '')));
  returning_home boolean := ty = 'RT' or st = 'rto';
  next_s text;
begin
  select * into o from public.orders where delhivery_waybill = p_waybill for update;
  if not found then return 'unknown'; end if;
  if o.courier_status_at is not null and p_at < o.courier_status_at then return 'stale'; end if;

  if not returning_home then
    if ty = 'DL' and st = 'delivered' then next_s := 'delivered';
    elsif ty = 'UD' and st in ('in transit', 'pending', 'dispatched') and o.status::text in ('pending', 'processing') then next_s := 'shipped';
    end if;
  end if;
  if o.status::text in ('delivered', 'completed', 'cancelled') then next_s := null; end if;

  update public.orders set
    courier_status    = case when returning_home and st <> 'rto' then 'RTO: ' || trim(p_status) else trim(p_status) end,
    courier_status_at = p_at
  where id = o.id;
  if next_s is not null then
    update public.orders set status = next_s::public.order_status, courier = 'Delhivery', tracking_number = p_waybill where id = o.id;
  end if;
  return coalesce(next_s, 'noted');
end;
$$;
revoke all on function public.apply_courier_scan(text, text, text, timestamptz) from public, anon;
grant execute on function public.apply_courier_scan(text, text, text, timestamptz) to authenticated, service_role;

-- orders placed before order_events existed get a starting entry
insert into public.order_events (order_id, status, created_at)
select o.id, o.status, o.created_at from public.orders o
 where not exists (select 1 from public.order_events e where e.order_id = o.id);

drop trigger if exists profiles_touch on public.profiles;
create trigger profiles_touch before update on public.profiles for each row execute procedure public.touch_updated_at();

-- Customers may edit their own profile, but never their own role.
-- Not security definer on purpose: current_user is then the caller, so API
-- users ('authenticated') are checked while the SQL Editor (postgres) is not.
create or replace function public.guard_profile_role()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.role is distinct from old.role and current_user in ('anon', 'authenticated') and not public.is_admin() then
    raise exception 'Only an admin can change roles';
  end if;
  return new;
end;
$$;
drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role before update on public.profiles for each row execute procedure public.guard_profile_role();

-- Checks a coupon without exposing the coupons table. Returns the discount in ₹.
create or replace function public.apply_coupon(p_code text, p_subtotal numeric)
returns numeric language plpgsql stable security definer set search_path = public as $$
declare c public.coupons;
begin
  select * into c from public.coupons where code = upper(trim(p_code));
  if not found or not c.active then raise exception 'This coupon is not valid'; end if;
  if c.starts_at is not null and c.starts_at > now() then raise exception 'This coupon is not active yet'; end if;
  if c.expires_at is not null and c.expires_at < now() then raise exception 'This coupon has expired'; end if;
  if c.max_uses is not null and c.used_count >= c.max_uses then raise exception 'This coupon has been fully used'; end if;
  if p_subtotal < c.min_order_amount then raise exception 'Add ₹% more to use this coupon', c.min_order_amount - p_subtotal; end if;
  if c.discount_type = 'percent' then
    return round(p_subtotal * least(c.discount_value, 100) / 100, 2);
  end if;
  return least(c.discount_value, p_subtotal);
end;
$$;

-- Turns the signed-in customer's cart into an order. Prices, stock and coupon
-- are checked here in the database, so the browser cannot change the total.
create or replace function public.place_order(
  p_payment_method text default 'cod',
  p_coupon text default null,
  p_shipping_address jsonb default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  v_order uuid;
  v_subtotal numeric(12,2);
  v_discount numeric(12,2) := 0;
  v_shipping numeric(12,2);
  short_item text;
  -- must match FREE_SHIPPING_AT in the storefront (composables/useShop.ts)
  free_shipping_at constant numeric := 2999;
  shipping_fee constant numeric := 99;
begin
  if uid is null then raise exception 'Please sign in first'; end if;
  if not exists (select 1 from public.cart where user_id = uid) then raise exception 'Your bag is empty'; end if;

  -- lock the product rows so two orders can't oversell the same stock
  perform 1 from public.products p join public.cart c on c.product_id = p.id where c.user_id = uid for update of p;

  select p.name into short_item
    from public.cart c join public.products p on p.id = c.product_id
   where c.user_id = uid and (p.status <> 'active' or p.stock < c.quantity)
   limit 1;
  if short_item is not null then raise exception '% is out of stock', short_item; end if;

  select sum(p.price * c.quantity) into v_subtotal
    from public.cart c join public.products p on p.id = c.product_id where c.user_id = uid;

  if p_coupon is not null and length(trim(p_coupon)) > 0 then
    v_discount := public.apply_coupon(p_coupon, v_subtotal);
    update public.coupons set used_count = used_count + 1 where code = upper(trim(p_coupon));
  end if;

  v_shipping := case when v_subtotal >= free_shipping_at then 0 else shipping_fee end;

  insert into public.orders (user_id, subtotal, discount, shipping, amount, coupon_code, payment_method, shipping_address)
  values (uid, v_subtotal, v_discount, v_shipping, v_subtotal - v_discount + v_shipping,
          nullif(upper(trim(p_coupon)), ''), p_payment_method, p_shipping_address)
  returning id into v_order;

  insert into public.order_items (order_id, product_id, name, image, price, quantity, sku, hsn_code, gst_rate)
  select v_order, p.id, p.name, p.image, p.price, c.quantity, p.sku, p.hsn_code, p.gst_rate
    from public.cart c join public.products p on p.id = c.product_id where c.user_id = uid;

  update public.products p set stock = p.stock - c.quantity
    from public.cart c where c.product_id = p.id and c.user_id = uid;

  insert into public.payments (order_id, user_id, amount, method)
  select v_order, uid, amount, p_payment_method from public.orders where id = v_order;

  delete from public.cart where user_id = uid;
  return v_order;
end;
$$;

revoke all on function public.place_order(text, text, jsonb) from public, anon;
grant execute on function public.place_order(text, text, jsonb) to authenticated;
grant execute on function public.apply_coupon(text, numeric) to anon, authenticated;

-- 4. ROW LEVEL SECURITY -------------------------------------------------------
alter table public.profiles    enable row level security;
alter table public.categories  enable row level security;
alter table public.products    enable row level security;
alter table public.coupons     enable row level security;
alter table public.cart        enable row level security;
alter table public.wishlist    enable row level security;
alter table public.orders      enable row level security;
alter table public.order_items enable row level security;
alter table public.order_events enable row level security;
alter table public.payments    enable row level security;

-- drop every policy we (or the older schemas) created, then recreate them
do $$ declare r record; begin
  for r in select policyname, tablename from pg_policies
           where schemaname = 'public'
             and tablename in ('profiles','categories','products','coupons','cart','wishlist','orders','order_items','order_events','payments')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

create policy "profiles: read own or admin"   on public.profiles for select using (id = auth.uid() or public.is_admin());
create policy "profiles: update own or admin" on public.profiles for update using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

create policy "categories: public read" on public.categories for select using (true);
create policy "categories: admin write" on public.categories for all using (public.is_admin()) with check (public.is_admin());

create policy "products: public read active" on public.products for select using (status = 'active' or public.is_admin());
create policy "products: admin write"        on public.products for all using (public.is_admin()) with check (public.is_admin());

create policy "coupons: admin only" on public.coupons for all using (public.is_admin()) with check (public.is_admin());

create policy "cart: own rows"     on public.cart     for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "cart: admin read"   on public.cart     for select using (public.is_admin());
create policy "wishlist: own rows" on public.wishlist for all using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "wishlist: admin read" on public.wishlist for select using (public.is_admin());

-- customers never insert orders directly: they call place_order()
create policy "orders: read own or admin" on public.orders for select using (user_id = auth.uid() or public.is_admin());
create policy "orders: admin write"       on public.orders for all using (public.is_admin()) with check (public.is_admin());

create policy "order_items: read own or admin" on public.order_items for select
  using (public.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
create policy "order_items: admin write" on public.order_items for all using (public.is_admin()) with check (public.is_admin());

create policy "order_events: read own or admin" on public.order_events for select
  using (public.is_admin() or exists (select 1 from public.orders o where o.id = order_id and o.user_id = auth.uid()));
create policy "order_events: admin write" on public.order_events for all using (public.is_admin()) with check (public.is_admin());

create policy "payments: read own or admin" on public.payments for select using (user_id = auth.uid() or public.is_admin());
create policy "payments: admin write"       on public.payments for all using (public.is_admin()) with check (public.is_admin());

-- 4b. GRANTS -----------------------------------------------------------------
-- New Supabase projects don't give the API roles access to tables made in SQL.
-- Grants decide WHICH TABLES a role may touch; the RLS policies above decide
-- WHICH ROWS. Both are needed.
grant usage on schema public to anon, authenticated;
grant select on public.categories, public.products to anon;
grant select, insert, update, delete on
  public.profiles, public.categories, public.products, public.coupons, public.cart,
  public.wishlist, public.orders, public.order_items, public.order_events, public.payments
  to authenticated;
grant usage, select on all sequences in schema public to authenticated;
-- the Delhivery webhook runs as service_role and touches nothing but orders
grant usage on schema public to service_role;
grant select, update on public.orders to service_role;

-- 5. STORAGE: product photos ------------------------------------------------
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do nothing;

drop policy if exists "product-images: public read" on storage.objects;
drop policy if exists "product-images: admin write" on storage.objects;
create policy "product-images: public read" on storage.objects for select using (bucket_id = 'product-images');
create policy "product-images: admin write" on storage.objects for all
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());

-- 6. FIRST ADMIN ----------------------------------------------------------------
-- Sign up once in the admin portal, then run:
--   update public.profiles set role = 'admin' where email = 'you@example.com';
