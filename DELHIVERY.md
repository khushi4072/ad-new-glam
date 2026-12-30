# Delhivery integration

The admin books, labels and cancels shipments from the order drawer. Delhivery then moves the order to **shipped** and **delivered** by itself.

```
Admin drawer ──▶ Edge Function "delhivery" ──▶ Delhivery API
                        (holds the token)            │ every scan
orders table ◀── Edge Function "delhivery-webhook" ◀─┘
```

## Setup (staging first)

1. **From Delhivery:** a B2C account with KYC done, a registered pickup location (the name is case-sensitive), and an API token. Staging and production tokens are different.
2. **Database:** run `supabase/schema.sql` again in the SQL Editor.
3. **Secrets:** copy `supabase/functions/.env.example` to `supabase/functions/.env` and fill it in (it is git-ignored).
4. **Deploy:**
   ```bash
   supabase login
   supabase secrets set --env-file supabase/functions/.env --project-ref <project-ref>
   supabase functions deploy delhivery delhivery-webhook --project-ref <project-ref>
   ```
5. **Webhook:** ask Delhivery support to turn on **Scan Push** with
   - URL: `https://<project-ref>.supabase.co/functions/v1/delhivery-webhook`
   - Header: `Authorization: Bearer <DELHIVERY_WEBHOOK_SECRET>`
   - Payload: their standard one

   Their docs quote 5–6 working days. Until then, use **Refresh status** in the drawer.
6. **Go live:** set `DELHIVERY_ENV=production` and the production token, then run `secrets set` again.

## Daily use

1. *Accept and start packing* → check the weight → **Book with Delhivery** → **Print label**.
2. Once a day: **Request pickup** at the top of Orders.
3. The order turns **shipped** when the parcel is picked up, and **delivered** on delivery.

## Rules worth knowing

- COD collects the order total. Online orders ship as prepaid, and only once their payment is *received*.
- Booking needs name, line 1, city, state, 6-digit pincode and a 10-digit mobile. Fix gaps with **Edit address**.
- A returned parcel shows `RTO…` and is **not** marked delivered. Cancel the order and restock by hand.
- COD payments stay *pending* on delivery: mark them received when Delhivery remits the money.
- Other couriers still work through *Use another courier*.

## Code

| File | What |
|---|---|
| `supabase/functions/_shared/delhivery.ts` | request building, response reading |
| `supabase/functions/delhivery/` | book, label, cancel, sync, pickup (admins only) |
| `supabase/functions/delhivery-webhook/` | receives scans |
| `apply_courier_scan()` in `schema.sql` | which scan moves an order where |
| `src/components/Delhivery.tsx` | the admin UI |

Tests: `npm run functions:test` and `npm run db:test`.
