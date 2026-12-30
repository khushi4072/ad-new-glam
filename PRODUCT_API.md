# Product Data API: frontend guide

How any frontend or backend reads product data managed in the Glamourr admin: names, prices, images, **SKU, HSN, GST, barcode, weight** and stock. §7 covers orders: the **pending → processing → shipped → delivered** flow, tracking and the order timeline.

There is no custom server to deploy. Supabase turns every table into a REST API automatically (PostgREST). You call it with `fetch`, with `curl`, or through the `supabase-js` client. The same rules apply everywhere: the database's row-level security decides what each caller can see.

> Related docs: `CLIENT_INTEGRATION.md` (full storefront migration: auth, cart, checkout) and `supabase/schema.sql` (source of truth).

---

## 1. Connection

| | Value |
|---|---|
| Base URL | `https://tqkijbzcjeljcjtsnsqx.supabase.co/rest/v1` |
| Key header | `apikey: sb_publishable_C6G9oADIjPxly8z22F7MAg_ddcVACse` |
| Format | JSON |

The publishable key is **safe in browser code**. It can only read live products and categories. Never use the secret key (`sb_secret_…`) in a frontend; see §8 for when a server may need it.

```bash
export SB=https://tqkijbzcjeljcjtsnsqx.supabase.co/rest/v1
export KEY=sb_publishable_C6G9oADIjPxly8z22F7MAg_ddcVACse
```

---

## 2. Product fields

Visitors see only products with `status = 'active'`. Drafts never appear in the API.

| Field | Type | Example | Notes |
|---|---|---|---|
| `id` | uuid | `"6f1c…"` | Database id. Use it for cart and wishlist writes. |
| `slug` | string, unique | `"rose-dew"` | URL id: `/products/rose-dew`. |
| `sku` | string, unique, **always set** | `"GG-ROSE-DEW"` | Stock-keeping unit, upper-case. Blank in the admin → auto `GG-<SLUG>`. |
| `hsn_code` | string \| null | `"330499"` | HSN code, 4/6/8 digits. Needed on GST invoices. `null` = not filled in yet. |
| `gst_rate` | number | `18` | GST % **already included** in `price`. |
| `barcode` | string \| null | `"8901234567890"` | EAN-8/13, UPC or GTIN-14 (8–14 digits). |
| `weight_grams` | integer \| null | `120` | Packed weight for shipping rates. |
| `name` | string | `"Rose Dew Face Serum"` | |
| `description` | string \| null | | |
| `price` | number (₹) | `1890` | Selling price, **GST inclusive**. |
| `price_was` | number \| null | `2290` | Strike-through / MRP-style price. Show a discount only if it's greater than `price`. |
| `stock` | integer | `50` | 0 = sold out. |
| `category_id` | uuid \| null | | Embed `categories(slug,name)` to get readable values (§3.3). |
| `origin` | string \| null | `"South Korea"` | Country of origin. |
| `rating` | number 0–5 | `4.8` | |
| `shape` | `drop` \| `jar` \| `tube` \| `perf` \| `lip` | | Drives the storefront's bottle illustration. |
| `color` | `#rrggbb` | `"#c84d72"` | Brand colour. |
| `image` | string (URL) | | Main photo. Supabase Storage or Unsplash URL. |
| `gallery` | string[] | | Extra photos; the first one is the hover image. |
| `featured` | boolean | | For "Best sellers" or the hero. |
| `created_at`, `updated_at` | ISO timestamp | | |

### Working out GST from a price
`price` includes GST, so split it like this (same formula the admin shows):

```ts
const taxable = price / (1 + gst_rate / 100)   // 1890 / 1.18 = 1601.69
const gst     = price - taxable                // 288.31
// intra-state sale: CGST = SGST = gst / 2 · inter-state sale: IGST = gst
```

Round only for display (`toFixed(2)`). Keep full precision in calculations.

---

## 3. Fetching products: REST (`fetch` / `curl`)

Every request needs the `apikey` header. Query syntax: `?column=operator.value`.

### 3.1 All products (catalogue page)
```bash
curl "$SB/products?select=id,slug,sku,name,price,price_was,image,stock&order=created_at.desc" \
  -H "apikey: $KEY"
```

### 3.2 One product by slug (product page)
```bash
curl "$SB/products?slug=eq.rose-dew&select=*,categories(slug,name)" \
  -H "apikey: $KEY" -H "Accept: application/vnd.pgrst.object+json"
```
The `Accept` header returns a single object instead of an array. If nothing matches, the API answers **406**: treat that as your 404 page.

### 3.3 Products with their category
```bash
curl "$SB/products?select=slug,name,price,categories(slug,name)" -H "apikey: $KEY"
# → [{ "slug": "rose-dew", "name": "...", "price": 1890, "categories": { "slug": "skincare", "name": "Skincare" } }]
```

### 3.4 Lookups by SKU, HSN or barcode
```bash
curl "$SB/products?sku=eq.GG-ROSE-DEW&select=*"         -H "apikey: $KEY"   # exact SKU
curl "$SB/products?barcode=eq.8901234567890&select=*"   -H "apikey: $KEY"   # barcode scanner
curl "$SB/products?hsn_code=eq.330499&select=sku,name"  -H "apikey: $KEY"   # everything under one HSN
curl "$SB/products?sku=in.(GG-ROSE-DEW,GG-VELVET-PETAL)&select=sku,price,stock" -H "apikey: $KEY"  # several at once
```

### 3.5 Filter, search, sort, paginate

| Need | Query |
|---|---|
| One category | `products?select=*,categories!inner(slug)&categories.slug=eq.skincare` |
| Price range | `products?price=gte.1000&price=lte.2500` |
| In stock only | `products?stock=gt.0` |
| On sale | `products?price_was=not.is.null` |
| Featured | `products?featured=is.true` |
| Search by name | `products?name=ilike.*serum*` |
| Search name **or** SKU | `products?or=(name.ilike.*rose*,sku.ilike.*rose*)` |
| Sort | `order=price.asc` · `order=rating.desc,name.asc` |
| Page 2, 12 per page | `limit=12&offset=12` |
| Total count | add the header `Prefer: count=exact`; read `Content-Range: 12-23/57` |

### 3.6 Categories
```bash
curl "$SB/categories?select=slug,name,description,image&order=sort_order" -H "apikey: $KEY"
```

### 3.7 Plain `fetch` (any framework, or no framework)
```ts
const SB = 'https://tqkijbzcjeljcjtsnsqx.supabase.co/rest/v1'
const KEY = 'sb_publishable_C6G9oADIjPxly8z22F7MAg_ddcVACse'

export async function getProduct(slug: string) {
  const res = await fetch(
    `${SB}/products?slug=eq.${encodeURIComponent(slug)}&select=*,categories(slug,name)`,
    { headers: { apikey: KEY, Accept: 'application/vnd.pgrst.object+json' } },
  )
  if (res.status === 406) return null           // not found or not live
  if (!res.ok) throw new Error((await res.json()).message)
  return (await res.json()) as Product
}
```

---

## 4. Fetching products: `supabase-js` (recommended in JS/TS apps)

```ts
import { createClient } from '@supabase/supabase-js'
const supabase = createClient(
  'https://tqkijbzcjeljcjtsnsqx.supabase.co',
  'sb_publishable_C6G9oADIjPxly8z22F7MAg_ddcVACse',
)
// In Nuxt with @nuxtjs/supabase: const supabase = useSupabaseClient()

// catalogue
const { data: products, error } = await supabase
  .from('products')
  .select('id, slug, sku, hsn_code, gst_rate, barcode, weight_grams, name, price, price_was, stock, image, gallery, categories(slug, name)')
  .order('created_at', { ascending: false })

// one product (maybeSingle → null instead of an error when missing)
const { data: product } = await supabase
  .from('products').select('*, categories(slug, name)').eq('slug', 'rose-dew').maybeSingle()

// by SKU / barcode
await supabase.from('products').select('*').eq('sku', 'GG-ROSE-DEW').maybeSingle()
await supabase.from('products').select('*').eq('barcode', '8901234567890').maybeSingle()

// category page, in stock, cheapest first, page 1 with a total count
const { data, count } = await supabase
  .from('products')
  .select('*, categories!inner(slug)', { count: 'exact' })
  .eq('categories.slug', 'skincare')
  .gt('stock', 0)
  .order('price')
  .range(0, 11)

// search name or SKU
await supabase.from('products').select('*').or('name.ilike.%rose%,sku.ilike.%rose%')
```

### Nuxt (SSR) pattern
```ts
const route = useRoute()
const supabase = useSupabaseClient()
const { data: product } = await useAsyncData(`product-${route.params.id}`, async () => {
  const { data } = await supabase.from('products').select('*, categories(slug, name)').eq('slug', route.params.id as string).maybeSingle()
  if (!data) throw createError({ statusCode: 404, statusMessage: 'Product not found' })
  return data
})
```

---

## 5. TypeScript type

Copy this, or generate exact types with
`npx supabase gen types typescript --project-id tqkijbzcjeljcjtsnsqx > types/database.types.ts`.

```ts
export type Product = {
  id: string
  slug: string
  sku: string
  hsn_code: string | null
  gst_rate: number
  barcode: string | null
  weight_grams: number | null
  name: string
  description: string | null
  price: number
  price_was: number | null
  stock: number
  category_id: string | null
  origin: string | null
  rating: number
  shape: 'drop' | 'jar' | 'tube' | 'perf' | 'lip' | null
  color: string | null
  image: string | null
  gallery: string[]
  featured: boolean
  status: 'active'          // the API only returns live products to visitors
  created_at: string
  updated_at: string
  categories?: { slug: string; name: string } | null   // when embedded
}
```

`numeric` columns (`price`, `price_was`, `gst_rate`, `rating`) arrive as JSON numbers. Wrap them in `Number()` if a library hands you strings.

---

## 6. Sample response

`GET /products?slug=eq.rose-dew&select=*,categories(slug,name)` with the single-object header:

```json
{
  "id": "6f1c2d1e-…",
  "slug": "rose-dew",
  "sku": "GG-ROSE-DEW",
  "hsn_code": "330499",
  "gst_rate": 18,
  "barcode": null,
  "weight_grams": 120,
  "name": "Rose Dew Face Serum",
  "description": "A dewy rose serum with hyaluronic acid for calm, bouncy skin.",
  "price": 1890,
  "price_was": 2290,
  "stock": 50,
  "category_id": "a3b9…",
  "origin": "South Korea",
  "rating": 4.8,
  "shape": "drop",
  "color": "#c84d72",
  "image": "https://images.unsplash.com/photo-1576426863848-c21f53c60b19",
  "gallery": ["https://images.unsplash.com/photo-1620916297397-a4a5402a3c6c", "…"],
  "featured": true,
  "status": "active",
  "created_at": "2026-12-20T11:42:10.123Z",
  "updated_at": "2026-12-20T11:42:10.123Z",
  "categories": { "slug": "skincare", "name": "Skincare" }
}
```

---

## 7. Orders: status, shipping and delivery

### 7.1 The order lifecycle

```
            admin accepts       admin ships            admin confirms
 pending ───────────────▶ processing ───────────▶ shipped ───────────▶ delivered
    │                         │                      │
    └─────────────────────────┴──────────────────────┴──▶ cancelled
```

| Step | `status` | Who moves it | What happens | Stamped |
|---|---|---|---|---|
| 1. Placed | `pending` | Customer, through `place_order()` | Stock is reserved, the cart is emptied, a `pending` payment is recorded. | `created_at` |
| 2. Packing | `processing` | Admin: *Accept and start packing* | The order is confirmed and being packed. | — |
| 3. Shipped | `shipped` | Admin: *Mark shipped* | Courier and tracking (AWB) number are **required**. The tracking link is optional. | `shipped_at` |
| 4. Delivered | `delivered` | Admin: *Mark delivered* | Final. For cash on delivery, also mark the payment *received* in Payments. | `delivered_at` |
| — Cancelled | `cancelled` | Admin, any time before delivery | Optional `cancel_reason` is shown to the customer. Stock is **not** put back automatically. | `cancelled_at` |

The database enforces these rules (trigger `order_status_flow` in `schema.sql`), so no client can break them:

- A status only moves **forward**. Steps may be skipped (for example `processing` → `delivered` for a hand delivery), but never undone.
- `shipped` and `delivered` need `courier` and `tracking_number`.
- `delivered`, `cancelled` and the legacy `completed` are **final**.
- Customers can't change an order at all. Only an admin can, so a cancel request from the store goes to support, not to an API call.

`completed` is the old final step from before shipping was tracked. Older orders may still carry it: **show it the same as `delivered`**.

### 7.2 Order fields

| Field | Type | Notes |
|---|---|---|
| `id` | uuid | |
| `number` | integer | Human order number: show it as `#1042`. |
| `status` | `pending` \| `processing` \| `shipped` \| `delivered` \| `cancelled` \| `completed` | See §7.1. |
| `subtotal`, `discount`, `shipping`, `amount` | number (₹) | `amount = subtotal − discount + shipping`. |
| `coupon_code` | string \| null | |
| `payment_method` | string \| null | e.g. `cod`, `upi`, `card`. |
| `shipping_address` | object \| null | `{ name, line1, line2, city, state, pincode, phone }` |
| `courier` | string \| null | e.g. `"Delhivery"`. Set when shipped. |
| `tracking_number` | string \| null | AWB / consignment number. |
| `tracking_url` | string \| null | Courier tracking page. Link to it if present. |
| `courier_status`, `courier_status_at` | string, ISO timestamp \| null | Latest Delhivery scan, e.g. `"Dispatched"`, or `"RTO: In Transit"` when the parcel is coming back. |
| `shipped_at`, `delivered_at`, `cancelled_at` | ISO timestamp \| null | Set by the database when that step happens. |
| `cancel_reason` | string \| null | |
| `created_at`, `updated_at` | ISO timestamp | |

`order_events` is the order's **timeline**: one row per status change, written by the database (trigger `log_order_event`).

| Field | Type | Notes |
|---|---|---|
| `order_id` | uuid | |
| `status` | order status | The status the order moved to. |
| `note` | string \| null | `"Delhivery · DL123"` for shipped, the reason for cancelled. |
| `created_at` | ISO timestamp | When it happened. |

### 7.3 Customer: "My orders" list

A signed-in customer can read **only their own** orders and timeline rows. A signed-out visitor gets an empty list.

```ts
const { data: orders } = await supabase
  .from('orders')
  .select('id, number, status, amount, created_at, shipped_at, delivered_at, courier, tracking_number, tracking_url, order_items(name, image, price, quantity)')
  .order('created_at', { ascending: false })

// "Open orders" tab:    .in('status', ['pending', 'processing', 'shipped'])
// "Delivered" tab:      .in('status', ['delivered', 'completed'])
```

### 7.4 Customer: order detail with tracking and timeline

```ts
const { data: order } = await supabase
  .from('orders')
  .select('*, order_items(name, image, sku, hsn_code, gst_rate, price, quantity), order_events(status, note, created_at)')
  .eq('number', 1042)
  .order('created_at', { referencedTable: 'order_events' })
  .maybeSingle()                         // null → show your 404
```

```bash
curl "$SB/orders?number=eq.1042&select=*,order_events(status,note,created_at)&order_events.order=created_at" \
  -H "apikey: $KEY" -H "Authorization: Bearer $CUSTOMER_ACCESS_TOKEN" \
  -H "Accept: application/vnd.pgrst.object+json"
```

Orders need the customer's **access token** in `Authorization`. `supabase-js` sends it for you once they are signed in.

### 7.5 Showing the status in the store

```ts
export const ORDER_STEPS = ['pending', 'processing', 'shipped', 'delivered'] as const

export const ORDER_LABEL: Record<string, string> = {
  pending: 'Order placed',
  processing: 'Packing',
  shipped: 'On its way',
  delivered: 'Delivered',
  completed: 'Delivered',        // legacy value
  cancelled: 'Cancelled',
}

// index of the last step reached, for a progress bar (−1 = cancelled)
export function stepIndex(status: string) {
  if (status === 'cancelled') return -1
  if (status === 'completed') return ORDER_STEPS.length - 1
  return ORDER_STEPS.indexOf(status as (typeof ORDER_STEPS)[number])
}
```

Suggested UI:
- A 4-step bar **Placed → Packing → On its way → Delivered**, with `created_at`, `shipped_at` and `delivered_at` under the steps.
- When `status = 'shipped'`: show `courier` and `tracking_number`, and a **Track package** button to `tracking_url` (open in a new tab).
- When `status = 'cancelled'`: a notice with `cancel_reason` if present, instead of the bar.
- The `order_events` list as a "History" section.

### 7.6 Live status updates (optional)

The order page can update itself when the admin ships it. The admin team first adds `orders` to the Realtime publication (Database → Publications → `supabase_realtime`). RLS still applies, so each customer only receives their own orders.

```ts
supabase.channel(`order-${order.id}`)
  .on('postgres_changes',
      { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${order.id}` },
      () => refreshNuxtData(`order-${order.number}`))   // re-runs the §7.4 query
  .subscribe()
```

### 7.7 Admin / backend: moving an order

The admin portal does this from the order drawer. From your own server (warehouse, courier webhook) use the secret key (§8) and the same updates:

```ts
await admin.from('orders').update({ status: 'processing' }).eq('number', 1042)

await admin.from('orders')
  .update({ status: 'shipped', courier: 'Delhivery', tracking_number: 'DL123456789IN', tracking_url: 'https://www.delhivery.com/track/package/DL123456789IN' })
  .eq('number', 1042)

await admin.from('orders').update({ status: 'delivered' }).eq('number', 1042)

await admin.from('orders').update({ status: 'cancelled', cancel_reason: 'Out of stock' }).eq('number', 1042)
```

A rule break comes back as an error with a readable message, for example
`Add the courier and tracking number before shipping order #1042` or `Order #1042 is delivered and can no longer change status`.

### 7.8 Invoices

When an order is placed, each line in `order_items` **copies** `sku`, `hsn_code` and `gst_rate` from the product. A later edit in the admin never changes an issued invoice.

Tax per invoice line: `taxable = price * quantity / (1 + gst_rate/100)`, and `gst = price * quantity - taxable`.

---

## 8. Using it from your own backend

| Use case | Key | Why |
|---|---|---|
| Server rendering, a product feed, a sitemap | **publishable** | Live products are public; nothing extra needed. |
| Exporting **drafts** or every product to an ERP, warehouse or marketplace | **secret**, server only | It skips RLS. Keep it in a server env var (`SUPABASE_SECRET_KEY`), never in a `VITE_` or `NUXT_PUBLIC_` variable, never in git. |

```ts
// Node / Nuxt server route: full catalogue including drafts
import { createClient } from '@supabase/supabase-js'
const admin = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false },
})
const { data } = await admin.from('products').select('sku, hsn_code, gst_rate, barcode, stock, status')
```

---

## 9. Errors

| HTTP | Code | Meaning / fix |
|---|---|---|
| 401 | — | Missing or wrong `apikey` header. |
| 400 | `P0001` | An order rule was broken (§7.1), e.g. shipping without a tracking number. Show `message`. |
| 401 / 403 | `42501` | "permission denied": the schema grants aren't applied. Run `supabase/schema.sql`. |
| 404 | `PGRST205` | Table not found: schema not applied, or a typo in the table name. |
| 400 | `PGRST100` | Bad filter syntax, e.g. `price=1000` instead of `price=eq.1000`. |
| 400 | `42703` | Unknown column in `select`: check §2 for the exact names. |
| 406 | `PGRST116` | Single-object request found 0 (or more than 1) rows: show your 404. |

---

## 10. Performance and caching

- **Select only what you need.** `select=slug,name,price,image` for grids; `*` only on product pages.
- **Images:** Unsplash URLs accept `?auto=format&fit=crop&w=600&q=80`. Supabase Storage URLs can be used as they are (or with Supabase image transformations on paid plans).
- **Cache** catalogue responses on your server or CDN for 30–60 s. Admin edits then show up within a minute.
- **Live stock:** subscribe to `products` updates with Supabase Realtime (see `CLIENT_INTEGRATION.md` §4).

## 11. Change policy

The admin team announces any rename or removal of a field before it ships. New fields may appear at any time, so write your code to ignore fields it doesn't know.

| Date | Change |
|---|---|
| 2026-12-31 | Orders: `courier_status`, `courier_status_at`. `tracking_number` can now be set while an order is still `processing` (booked, not yet picked up). |
| 2026-12-20 | Orders: new statuses `shipped` and `delivered` (`completed` kept for old orders); fields `courier`, `tracking_number`, `tracking_url`, `shipped_at`, `delivered_at`, `cancelled_at`, `cancel_reason`; new `order_events` timeline. |
| 2026-12-20 | Added `sku` (unique, auto-filled), `hsn_code`, `gst_rate`, `barcode`, `weight_grams` on products; `sku`, `hsn_code`, `gst_rate` on order lines. |
