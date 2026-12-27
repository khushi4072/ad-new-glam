-- Bulk product upload: storage bucket + admin-only write access.
-- Safe to run again. Needs supabase/schema.sql to have been run first (it
-- creates public.is_admin()). These lines are also part of schema.sql.
insert into storage.buckets (id, name, public)
values ('product-images', 'product-images', true)
on conflict (id) do update set public = true;

drop policy if exists "product-images: public read" on storage.objects;
drop policy if exists "product-images: admin write" on storage.objects;
create policy "product-images: public read" on storage.objects for select using (bucket_id = 'product-images');
create policy "product-images: admin write" on storage.objects for all
  using (bucket_id = 'product-images' and public.is_admin())
  with check (bucket_id = 'product-images' and public.is_admin());

-- Only an admin can upload. Check that your account is listed here:
select email, role from public.profiles where role = 'admin';
