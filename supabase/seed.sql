-- Seed data: the storefront's catalogue (generated from galmour-/server/utils/dummyData.ts).
-- Safe to re-run: rows are matched on slug and updated.

insert into public.categories (slug, name, sort_order) values
  ('skincare', 'Skincare', 0),
  ('makeup', 'Makeup', 1),
  ('fragrance', 'Fragrance', 2),
  ('haircare', 'Haircare', 3)
on conflict (slug) do update set name = excluded.name, sort_order = excluded.sort_order;

insert into public.products (slug, name, category_id, origin, price, price_was, rating, shape, color, description, image, gallery, stock, status, featured)
select v.slug, v.name, c.id, v.origin, v.price, v.price_was, v.rating, v.shape, v.color, v.description, v.image, v.gallery, 50, 'active', v.featured
from (values
  ('rose-dew', 'Rose Dew Face Serum', 'skincare', 'South Korea', 1890, 2290::numeric, 4.8, 'drop', '#c84d72', 'A dewy rose serum with hyaluronic acid for calm, bouncy skin.', 'https://images.unsplash.com/photo-1576426863848-c21f53c60b19', array['https://images.unsplash.com/photo-1620916297397-a4a5402a3c6c', 'https://images.unsplash.com/photo-1600428877878-1a0fd85beda8']::text[], true),
  ('camellia-cloud', 'Camellia Cloud Cream', 'skincare', 'Japan', 2490, null::numeric, 4.7, 'jar', '#d7a1a8', 'A cushiony daily cream that seals in moisture without heaviness.', 'https://images.unsplash.com/photo-1599305090598-fe179d501227', array['https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19', 'https://images.unsplash.com/photo-1590439471364-192aa70c0b53']::text[], true),
  ('rice-water', 'Rice Water Gentle Cleanser', 'skincare', 'South Korea', 1290, null::numeric, 4.6, 'tube', '#d8c8ad', 'A low-foam cleanser that leaves skin clean and comfortably soft.', 'https://images.unsplash.com/photo-1631729371254-42c2892f0e6e', array['https://images.unsplash.com/photo-1590439471364-192aa70c0b53', 'https://images.unsplash.com/photo-1586201375761-83865001e31c']::text[], true),
  ('velvet-petal', 'Velvet Petal Lipstick', 'makeup', 'France', 1590, 1890::numeric, 4.9, 'lip', '#8d1d3d', 'A satin lipstick with rich pigment and a soft, plush finish.', 'https://images.unsplash.com/photo-1625093742435-6fa192b6fb10', array['https://images.unsplash.com/photo-1487412947147-5cebf100ffc2', 'https://images.unsplash.com/photo-1596462502278-27bfdc403348']::text[], true),
  ('peony-bloom', 'Peony Bloom Eau de Parfum', 'fragrance', 'France', 3290, null::numeric, 4.8, 'perf', '#e5a3b3', 'A bright blend of peony, pear and soft musk.', 'https://images.unsplash.com/photo-1588405748880-12d1d2a59f75', array['https://images.unsplash.com/photo-1615634260167-c8cdede054de', 'https://images.unsplash.com/photo-1518895949257-7621c3c786d7']::text[], false),
  ('argan-gloss', 'Argan Gloss Hair Oil', 'haircare', 'Morocco', 1790, null::numeric, 4.7, 'drop', '#9a6036', 'A lightweight finishing oil for shine, softness and flyaway control.', 'https://images.unsplash.com/photo-1608571423902-eed4a5ad8108', array['https://images.unsplash.com/photo-1522337360788-8b13dee7a37e', 'https://images.unsplash.com/photo-1560869713-7d0a29430803']::text[], false),
  ('midnight-repair', 'Midnight Repair Night Oil', 'skincare', 'France', 2890, 3390::numeric, 4.9, 'drop', '#5b2a4a', 'A night oil with bakuchiol and squalane that wakes skin up smooth.', 'https://images.unsplash.com/photo-1515377905703-c4788e51af15', array['https://images.unsplash.com/photo-1617897903246-719242758050', 'https://images.unsplash.com/photo-1631730359585-38a4935cbec4']::text[], false),
  ('cherry-tint', 'Cherry Gloss Lip Tint', 'makeup', 'South Korea', 990, null::numeric, 4.6, 'tube', '#c2183f', 'A juicy, buildable tint that stays glossy for hours.', 'https://images.unsplash.com/photo-1643185539104-3622eb1f0ff6', array['https://images.unsplash.com/photo-1616683693504-3ea7e9ad6fec', 'https://images.unsplash.com/photo-1631214540553-ff044a3ff1d4']::text[], false),
  ('nude-satin', 'Nude Satin Lipstick', 'makeup', 'Italy', 1490, null::numeric, 4.7, 'lip', '#b46a5e', 'An everyday your-lips-but-better nude with a soft satin finish.', 'https://images.unsplash.com/photo-1487412947147-5cebf100ffc2', array['https://images.unsplash.com/photo-1625093742435-6fa192b6fb10', 'https://images.unsplash.com/photo-1503236823255-94609f598e71']::text[], false),
  ('silk-veil', 'Silk Veil Setting Balm', 'makeup', 'Japan', 1990, null::numeric, 4.5, 'jar', '#ead2c6', 'A blurring balm that sets make-up with a soft-focus finish.', 'https://images.unsplash.com/photo-1601049541289-9b1b7bbbfe19', array['https://images.unsplash.com/photo-1503236823255-94609f598e71', 'https://images.unsplash.com/photo-1599305090598-fe179d501227']::text[], false),
  ('oud-noir', 'Oud Noir Eau de Parfum', 'fragrance', 'United Arab Emirates', 4590, 5290::numeric, 4.9, 'perf', '#3b1d2a', 'Smoky oud, saffron and rose for long winter evenings.', 'https://images.unsplash.com/photo-1631730359585-38a4935cbec4', array['https://images.unsplash.com/photo-1615634260167-c8cdede054de', 'https://images.unsplash.com/photo-1590439471364-192aa70c0b53']::text[], false),
  ('neroli-mist', 'Neroli Morning Body Mist', 'fragrance', 'Italy', 1690, null::numeric, 4.6, 'perf', '#f0c98c', 'Orange blossom and bergamot in a light, refreshing mist.', 'https://images.unsplash.com/photo-1615634260167-c8cdede054de', array['https://images.unsplash.com/photo-1611080626919-7cf5a9dbab5b', 'https://images.unsplash.com/photo-1588405748880-12d1d2a59f75']::text[], false),
  ('hibiscus-mask', 'Hibiscus Bond Hair Mask', 'haircare', 'India', 1390, null::numeric, 4.8, 'jar', '#a8324f', 'A rich weekly mask that repairs bonds and tames frizz.', 'https://images.unsplash.com/photo-1619451334792-150fd785ee74', array['https://images.unsplash.com/photo-1519699047748-de8e457a634e', 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e']::text[], false),
  ('scalp-tonic', 'Green Tea Scalp Tonic', 'haircare', 'Japan', 1190, null::numeric, 4.4, 'tube', '#7f9a6a', 'A cooling scalp tonic with green tea and rosemary.', 'https://images.unsplash.com/photo-1617897903246-719242758050', array['https://images.unsplash.com/photo-1560869713-7d0a29430803', 'https://images.unsplash.com/photo-1519699047748-de8e457a634e']::text[], false)
) as v(slug, name, category_slug, origin, price, price_was, rating, shape, color, description, image, gallery, featured)
join public.categories c on c.slug = v.category_slug
on conflict (slug) do update set
  name = excluded.name, category_id = excluded.category_id, origin = excluded.origin,
  price = excluded.price, price_was = excluded.price_was, rating = excluded.rating,
  shape = excluded.shape, color = excluded.color, description = excluded.description,
  image = excluded.image, gallery = excluded.gallery;

-- HSN (6-digit) and GST by category. Check codes and rates with your CA before
-- issuing real invoices: rates change with GST Council notifications.
update public.products p set hsn_code = v.hsn, gst_rate = 18, weight_grams = coalesce(p.weight_grams, v.grams)
from (values
  ('skincare',  '330499', 120),   -- beauty / skin-care preparations
  ('makeup',    '330410', 40),    -- lip make-up preparations
  ('fragrance', '330300', 250),   -- perfumes and toilet waters
  ('haircare',  '330590', 200)    -- other hair preparations
) as v(cat, hsn, grams)
join public.categories c on c.slug = v.cat
where p.category_id = c.id and p.hsn_code is null;
update public.products set hsn_code = '340130' where slug = 'rice-water' ;  -- skin-washing preparations

-- A sample coupon to test the checkout flow
insert into public.coupons (code, discount_type, discount_value, min_order_amount)
values ('WELCOME10', 'percent', 10, 999)
on conflict (code) do nothing;
