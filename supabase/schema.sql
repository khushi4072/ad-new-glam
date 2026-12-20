create extension if not exists "pgcrypto";

create type public.user_role as enum ('admin', 'customer');
create type public.product_status as enum ('active', 'draft');
create type public.order_status as enum ('pending', 'processing', 'completed', 'cancelled');
create type public.payment_status as enum ('pending', 'succeeded', 'failed', 'refunded');

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  role public.user_role not null default 'customer',
  created_at timestamptz not null default now()
);

create table public.categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  description text,
  price numeric(12,2) not null check (price >= 0),
  compare_at_price numeric(12,2) check (compare_at_price is null or compare_at_price >= 0),
  image_url text,
  category_id uuid references public.categories(id) on delete set null,
  stock integer not null default 0 check (stock >= 0),
  status public.product_status not null default 'active',
  featured boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.coupons (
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

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null,
  status public.order_status not null default 'pending',
  payment_method text,
  payment_reference text,
  created_at timestamptz not null default now()
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  amount numeric(12,2) not null,
  status public.payment_status not null default 'pending',
  method text not null,
  provider_reference text,
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.email));
  return new;
end;
$$;

create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_user();

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.products enable row level security;
alter table public.coupons enable row level security;
alter table public.orders enable row level security;
alter table public.payments enable row level security;

create policy "Users can read own profile" on public.profiles for select
  using (id = auth.uid() or public.is_admin());
create policy "Admin can update profiles" on public.profiles for update
  using (public.is_admin()) with check (public.is_admin());

create policy "Public can read active products" on public.products for select
  using (status = 'active' or public.is_admin());
create policy "Admin manages products" on public.products for all
  using (public.is_admin()) with check (public.is_admin());

create policy "Public can read categories" on public.categories for select using (true);
create policy "Admin manages categories" on public.categories for all
  using (public.is_admin()) with check (public.is_admin());

create policy "Admin manages coupons" on public.coupons for all
  using (public.is_admin()) with check (public.is_admin());

create policy "Users read own orders" on public.orders for select
  using (user_id = auth.uid() or public.is_admin());
create policy "Admin manages orders" on public.orders for all
  using (public.is_admin()) with check (public.is_admin());

create policy "Users read own payments" on public.payments for select
  using (user_id = auth.uid() or public.is_admin());
create policy "Admin manages payments" on public.payments for all
  using (public.is_admin()) with check (public.is_admin());

-- Run once after creating your first account:
-- update public.profiles set role = 'admin' where id = '<auth-user-uuid>';
