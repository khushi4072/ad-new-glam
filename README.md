# Portal Admin

Supabase-backed React admin portal for products, categories, coupons, orders, payments, customers and earnings.

## Setup

1. Run `npm install`.
2. Copy `.env.example` to `.env.local`.
3. In Supabase SQL Editor, run `supabase/schema.sql`.
4. Create an account from the portal signup page.
5. In Supabase SQL Editor, promote that account:

```sql
update public.profiles
set role = 'admin'
where id = '<auth-user-uuid>';
```

6. Run `npm run dev`.

The secret key is intentionally not used by this frontend. Only the publishable key belongs in Vite environment variables. Keep the secret key in a trusted server environment only.

## Admin features

- Dashboard metrics and recent orders
- Product and category management
- Coupon creation
- Orders, payments and customer visibility
- Supabase email/password authentication
- Row-level security for admin/customer access
