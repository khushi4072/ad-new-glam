# Storefront ↔ Supabase integration guide

**For:** the storefront team (The Graceful Glamourr, Nuxt 4, `galmour-` repo)
**From:** the admin portal (`ad-new-glam`)
**Goal:** replace the in-memory dummy APIs (`server/api/*`, `server/utils/dummy*.ts`) with the Supabase database that the admin portal already manages. When this is done, a product edited in the admin shows up in the store straight away, and an order placed in the store shows up in the admin.

The database was designed around the storefront's existing data shapes (`price_was`, `origin`, `shape`, `color`, `image`, `gallery`, cart, wishlist), so the UI components don't need to change. Only the composables do.

---

## 0. At a glance

| Storefront today | Replace with |
|---|---|
| `GET /api/products`, `/api/products/[id]` | `supabase.from('products')` (public read) |
| `GET /api/categories` | `supabase.from('categories')` (public read) |
| `/api/auth/*` + `gg_session` cookie | `supabase.auth.*` (handled by `@nuxtjs/supabase`) |
| `/api/cart` | `supabase.from('cart')` (rows owned by the signed-in user) |
| `/api/wishlist` | `supabase.from('wishlist')` |
| *(no checkout yet)* | `supabase.rpc('place_order', …)` |
| *(no coupons yet)* | `supabase.rpc('apply_coupon', …)` |

`@nuxtjs/supabase@2.1.0` is **already installed** in the storefront's `package.json`. It just isn't switched on yet.

---

## 1. Setup

### 1.1 Environment variables

Create `galmour-/.env` (it is already git-ignored by Nuxt's default `.gitignore`; check before committing anything):

```bash
SUPABASE_URL=https://tqkijbzcjeljcjtsnsqx.supabase.co
SUPABASE_KEY=sb_publishable_C6G9oADIjPxly8z22F7MAg_ddcVACse
```

| Key | Where it may live | Why |
|---|---|---|
| `SUPABASE_URL` | anywhere | Not a secret. |
| `SUPABASE_KEY` (publishable, `sb_publishable_…`) | browser + server | Safe to ship. It can only do what the row-level security (RLS) policies allow. |
| `SUPABASE_SECRET_KEY` (`sb_secret_…`) | **server only, and only if you really need it** | It skips every RLS rule. The storefront does **not** need it for anything in this guide. If you add it later (for example for a payment webhook), it must never be read in a component, composable or `public` runtime config. |

> Ask the admin team for the keys over a private channel. Never paste the secret key into chat, tickets or commits.

### 1.2 Switch the module on

`nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['@nuxtjs/supabase'],

  supabase: {
    // IMPORTANT: the module's default is `redirect: true`, which sends every
    // signed-out visitor to /login. A shop must be browsable without an account.
    redirect: false,
    // Generated types (see 1.3). Set to false until you generate them.
    types: '~/types/database.types.ts',
  },

  // …the rest of the existing config stays as it is
})
```

### 1.3 Typed queries (recommended)

```bash
npx supabase login
npx supabase gen types typescript --project-id tqkijbzcjeljcjtsnsqx > types/database.types.ts
```

Re-run it whenever the admin team tells you the schema changed.

---

## 2. Data contract

The admin team owns the schema (`ad-new-glam/supabase/schema.sql`). These are the parts you read and write.

### 2.1 `categories` (public read)

| Column | Type | Notes |
|---|---|---|
| `id` | uuid | Database id, used in `products.category_id`. |
| `slug` | text, unique | **The storefront's category id** (`'skincare'`, `'makeup'`, …). |
| `name` | text | |
| `description` | text \| null | Tagline for category tiles. |
| `image` | text \| null | URL or Unsplash id. |
| `sort_order` | int | Lower comes first. |

### 2.2 `products` (public read: only `status = 'active'`)

| Column | Type | Storefront field |
|---|---|---|
| `id` | uuid | Use this for cart and wishlist writes. |
| `slug` | text, unique | **The storefront's product id** (`'rose-dew'`), used in `/products/[id]` URLs. |
| `name` | text | `name` |
| `description` | text \| null | `description` |
| `category_id` | uuid \| null | Join `categories.slug` to get the storefront's `category_id`. |
| `origin` | text \| null | `origin` |
| `price` | numeric (₹) | `price` |
| `price_was` | numeric \| null | `price_was` |
| `rating` | numeric 0–5 | `rating` |
| `shape` | `'drop' \| 'jar' \| 'tube' \| 'perf' \| 'lip'` | `shape` |
| `color` | `#rrggbb` | `color` |
| `image` | text | `image`: a **full URL** (Supabase Storage or Unsplash). See 3.1. |
| `gallery` | text[] | `gallery`: full URLs. |
| `stock` | int | New. Show "Sold out" when it is 0. |
| `featured` | boolean | New. Use it for "Best sellers" or the hero. |
| `sku` | text, unique | New. Stock code, always set (auto `GG-<SLUG>`). |
| `hsn_code` | text \| null | New. HSN for GST invoices (4/6/8 digits). |
| `gst_rate` | numeric | New. GST % **included** in `price`. |
| `barcode` | text \| null | New. EAN/UPC. |
| `weight_grams` | int \| null | New. Packed weight for shipping. |

Full field reference, REST/`curl` examples, SKU/barcode lookups and GST maths: **[`PRODUCT_API.md`](PRODUCT_API.md)**.

Draft products are hidden from you by the database. You don't need to filter `status` yourself.

### 2.3 Customer-owned tables

| Table | Columns you use | Rules |
|---|---|---|
| `profiles` | `id`, `full_name`, `email`, `phone`, `avatar_url` | Read and update **your own** row only. `role` cannot be changed by a customer: the database rejects it. The row is created automatically on sign-up from `options.data.full_name`. |
| `cart` | `user_id`, `product_id` (uuid), `quantity` (>0) | Own rows only. Unique on `(user_id, product_id)`, so use `upsert`. |
| `wishlist` | `user_id`, `product_id` (uuid) | Own rows only. Unique on `(user_id, product_id)`. |
| `orders` | `id`, `number`, `status`, `subtotal`, `discount`, `shipping`, `amount`, `coupon_code`, `payment_method`, `shipping_address`, `courier`, `tracking_number`, `tracking_url`, `shipped_at`, `delivered_at`, `cancelled_at`, `cancel_reason`, `created_at` | **Read-only** for customers. Created only by `place_order()`. |
| `order_events` | `order_id`, `status`, `note`, `created_at` | Read-only order timeline, one row per status change. |
| `order_items` | `order_id`, `name`, `image`, `price`, `quantity` | Read-only. A snapshot taken at purchase time. |
| `payments` | `order_id`, `amount`, `status`, `method` | Read-only. |

`orders.status` goes `pending` → `processing` → `shipped` → `delivered`, or `cancelled` before delivery. The admin sets it. Older orders may still say `completed`: show it as delivered. Full flow, tracking and timeline: `PRODUCT_API.md` §7.

### 2.4 Database functions (RPC)

| Function | Who | Returns | Errors (shown in `error.message`) |
|---|---|---|---|
| `apply_coupon(p_code text, p_subtotal numeric)` | anyone | discount in ₹ (number) | `This coupon is not valid`, `…has expired`, `…not active yet`, `…has been fully used`, `Add ₹N more to use this coupon` |
| `place_order(p_payment_method text = 'cod', p_coupon text = null, p_shipping_address jsonb = null)` | signed-in | new order `uuid` | `Please sign in first`, `Your bag is empty`, `<Product> is out of stock`, plus any coupon error |

`place_order` reads the customer's **cart table** and works out prices, stock, the coupon and shipping **inside the database**. The browser cannot change a total. Shipping is free from **₹2999** (the same as `FREE_SHIPPING_AT` in `useShop.ts`), and ₹99 below that. If you change one, tell the admin team so they change the other.

`p_shipping_address` shape. The database accepts gaps, but the courier does not: make everything except `line2` **required** at checkout, with a 6-digit `pincode` and a 10-digit mobile `phone`.

```json
{ "name": "", "line1": "", "line2": "", "city": "", "state": "", "pincode": "", "phone": "" }
```

---

## 3. Code changes, file by file

### 3.1 `utils/img.ts`: accept full URLs

The database stores full URLs (uploads from the admin go to Supabase Storage). Keep the Unsplash sizing for Unsplash links, and pass other URLs through:

```ts
export const img = (src: string, w = 800, h?: number) => {
  if (src.startsWith('http')) {
    if (!src.includes('images.unsplash.com')) return src            // Supabase Storage etc.
    const base = src.split('?')[0]
    return `${base}?auto=format&fit=crop&w=${w}${h ? `&h=${h}` : ''}&q=80`
  }
  // legacy: bare Unsplash photo id (the editorial `photos` map still uses these)
  return `https://images.unsplash.com/photo-${src}?auto=format&fit=crop&w=${w}${h ? `&h=${h}` : ''}&q=80`
}
```

`srcset()` calls `img()`, so it keeps working unchanged.

### 3.2 `composables/useCatalog.ts`

Keep the **same return shape**, so `ProductCard`, `shop.vue`, `[id].vue` and `QuickView` don't change. The only addition is `uuid` on each product.

```ts
export type Product = {
  id: string          // slug, e.g. 'rose-dew' (unchanged meaning for the UI and URLs)
  uuid: string        // database id: use it for cart / wishlist writes
  name: string
  category_id: string // category slug, e.g. 'skincare' (unchanged meaning)
  origin: string
  price: number
  price_was?: number
  rating: number
  shape: 'drop' | 'jar' | 'tube' | 'perf' | 'lip'
  color: string
  description: string
  image: string
  gallery: string[]
  stock: number
  featured: boolean
  sku: string
  hsn_code: string | null
  gst_rate: number
  barcode: string | null
  weight_grams: number | null
}
export type Category = { id: string; name: string; description?: string; image?: string }

export const useCatalog = async () => {
  const supabase = useSupabaseClient()

  // Start both requests before awaiting (same reason as before: Nuxt loses
  // its context after the first await).
  const productsReq = useAsyncData('catalog-products', async () => {
    const { data, error } = await supabase
      .from('products')
      .select('id, slug, sku, hsn_code, gst_rate, barcode, weight_grams, name, description, origin, price, price_was, rating, shape, color, image, gallery, stock, featured, categories(slug)')
      .order('created_at')
    if (error) throw error
    return data.map((p): Product => ({
      id: p.slug,
      uuid: p.id,
      name: p.name,
      category_id: p.categories?.slug ?? '',
      origin: p.origin ?? '',
      price: Number(p.price),
      price_was: p.price_was ? Number(p.price_was) : undefined,
      rating: Number(p.rating),
      shape: (p.shape ?? 'drop') as Product['shape'],
      color: p.color ?? '#c84d72',
      description: p.description ?? '',
      image: p.image ?? '',
      gallery: p.gallery ?? [],
      stock: p.stock,
      featured: p.featured,
      sku: p.sku,
      hsn_code: p.hsn_code,
      gst_rate: Number(p.gst_rate),
      barcode: p.barcode,
      weight_grams: p.weight_grams,
    }))
  }, { default: () => [] })

  const categoriesReq = useAsyncData('catalog-categories', async () => {
    const { data, error } = await supabase
      .from('categories').select('slug, name, description, image').order('sort_order')
    if (error) throw error
    return data.map((c): Category => ({ id: c.slug, name: c.name, description: c.description ?? undefined, image: c.image ?? undefined }))
  }, { default: () => [] })

  const [{ data: products }, { data: categories }] = await Promise.all([productsReq, categoriesReq])

  const byId = (id: string) => products.value.find(p => p.id === id)
  const byUuid = (uuid: string) => products.value.find(p => p.uuid === uuid)
  const categoryName = (id: string) => categories.value.find(c => c.id === id)?.name ?? ''

  return { products, categories, byId, byUuid, categoryName }
}
```

`discountOf()` stays as it is.

### 3.3 `composables/useAuth.ts`

Keep the same `AuthUser` shape so the header and the account page keep working:

```ts
export type AuthUser = { id: string; email: string; fullName: string }

export const useAuth = () => {
  const supabase = useSupabaseClient()
  const claims = useSupabaseUser()      // v2: JWT claims, so the id is `sub`, NOT `id`
  const loading = useState('auth-loading', () => false)

  const user = computed<AuthUser | null>(() => claims.value && {
    id: claims.value.sub,
    email: claims.value.email ?? '',
    fullName: (claims.value.user_metadata?.full_name as string) ?? claims.value.email ?? '',
  })

  const run = async <T>(fn: () => Promise<T>) => {
    loading.value = true
    try { return await fn() } finally { loading.value = false }
  }

  const login = (email: string, password: string) => run(async () => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) throw createError({ statusCode: 401, statusMessage: error.message })
  })

  const signup = (email: string, password: string, fullName: string) => run(async () => {
    const { data, error } = await supabase.auth.signUp({
      email, password,
      options: { data: { full_name: fullName }, emailRedirectTo: `${location.origin}/confirm` },
    })
    if (error) throw createError({ statusCode: 400, statusMessage: error.message })
    // If email confirmation is on (the Supabase default), there is no session yet:
    return { needsConfirmation: !data.session }
  })

  const logout = () => run(async () => { await supabase.auth.signOut() })

  // No loadSession() needed: the module restores the session from cookies on the server.
  const loadSession = async () => {}

  return { user, loading, loadSession, login, signup, logout }
}
```

Notes:
- Add a `pages/confirm.vue` that simply runs `navigateTo('/account')` once `useSupabaseUser()` has a value. The module uses `/confirm` as the email-link callback.
- In Supabase → Authentication → URL Configuration, add `http://localhost:3000/confirm` and your production URL to the **Redirect URLs**.
- `account.vue` should show "Check your inbox to confirm your email" when `needsConfirmation` is true.

### 3.4 `composables/useShop.ts`: cart and wishlist

The UI keeps working with **slugs** (`bag: Record<slug, qty>`, `wishlist: slug[]`). This composable converts to uuids only when it talks to the database. Guests keep using `localStorage`, exactly as they do now. On sign-in, the guest bag is merged into the account.

```ts
export const useShop = () => {
  const supabase = useSupabaseClient()
  const { user } = useAuth()
  const { toast, openDrawer } = useUi()
  const bag = useState<Record<string, number>>('bag', () => ({}))
  const wishlistIds = useState<string[]>('wishlist', () => [])
  const currency = useState('currency', () => 'INR')
  const wishlist = computed(() => new Set(wishlistIds.value))

  // slug <-> uuid via the cached catalogue
  const catalog = () => useNuxtData<Product[]>('catalog-products').data.value ?? []
  const uuidOf = (slug: string) => catalog().find(p => p.id === slug)?.uuid
  const slugOf = (uuid: string) => catalog().find(p => p.uuid === uuid)?.id

  const loadData = async () => {
    if (!user.value) {
      try {
        const saved = JSON.parse(localStorage.getItem('gg_data') || '{}')
        if (saved.bag) bag.value = saved.bag
        if (Array.isArray(saved.wishlist)) wishlistIds.value = saved.wishlist
      } catch (e) { console.error('Could not read saved shop data.', e) }
      return
    }
    await mergeGuestData()
    const [cart, wish] = await Promise.all([
      supabase.from('cart').select('product_id, quantity'),
      supabase.from('wishlist').select('product_id'),
    ])
    bag.value = Object.fromEntries((cart.data ?? []).flatMap(r => {
      const s = slugOf(r.product_id); return s ? [[s, r.quantity]] : []
    }))
    wishlistIds.value = (wish.data ?? []).map(r => slugOf(r.product_id)).filter(Boolean) as string[]
  }

  /** Move a guest's localStorage bag and wishlist into their account once, then clear it. */
  const mergeGuestData = async () => {
    const saved = JSON.parse(localStorage.getItem('gg_data') || '{}')
    const uid = user.value!.id
    const cartRows = Object.entries(saved.bag ?? {}).flatMap(([slug, qty]) => {
      const product_id = uuidOf(slug); return product_id ? [{ user_id: uid, product_id, quantity: Number(qty) }] : []
    })
    const wishRows = (saved.wishlist ?? []).flatMap((slug: string) => {
      const product_id = uuidOf(slug); return product_id ? [{ user_id: uid, product_id }] : []
    })
    if (cartRows.length) await supabase.from('cart').upsert(cartRows, { onConflict: 'user_id,product_id' })
    if (wishRows.length) await supabase.from('wishlist').upsert(wishRows, { onConflict: 'user_id,product_id', ignoreDuplicates: true })
    localStorage.removeItem('gg_data')
  }

  const saveGuest = () => {
    if (!user.value) localStorage.setItem('gg_data', JSON.stringify({ bag: bag.value, wishlist: wishlistIds.value }))
  }

  const updateBagQty = async (slug: string, qty: number) => {
    if (qty <= 0) return removeFromBag(slug)
    bag.value = { ...bag.value, [slug]: qty }                  // optimistic
    if (user.value) {
      const { error } = await supabase.from('cart').upsert(
        { user_id: user.value.id, product_id: uuidOf(slug)!, quantity: qty },
        { onConflict: 'user_id,product_id' })
      if (error) toast('Could not save your bag. Please try again.')
    }
    saveGuest()
  }

  const addToBag = async (slug: string, qty = 1, notify = true) => {
    await updateBagQty(slug, (bag.value[slug] || 0) + qty)
    if (notify) toast('Added to your bag', { label: 'View bag', run: () => openDrawer('bag') })
  }

  const removeFromBag = async (slug: string) => {
    const next = { ...bag.value }; delete next[slug]; bag.value = next
    if (user.value) await supabase.from('cart').delete().eq('product_id', uuidOf(slug)!)
    saveGuest()
  }

  const toggleWishlist = async (slug: string) => {
    const on = wishlist.value.has(slug)
    wishlistIds.value = on ? wishlistIds.value.filter(x => x !== slug) : [...wishlistIds.value, slug]
    if (user.value) {
      const product_id = uuidOf(slug)!
      on
        ? await supabase.from('wishlist').delete().eq('product_id', product_id)
        : await supabase.from('wishlist').insert({ user_id: user.value.id, product_id })
    }
    saveGuest()
  }

  // bagCount, wishlistCount, money, FREE_SHIPPING_AT: unchanged
  // …
}
```

Call `loadData()` again whenever the user changes (for example `watch(() => user.value?.id, loadData)` in `layouts/default.vue`), so signing in pulls in the saved bag.

RLS already limits `.delete().eq('product_id', …)` to the signed-in user's own rows, but writes still need `user_id` set explicitly, as shown.

### 3.5 Checkout (new)

Suggested page: `pages/checkout.vue` (exercise 4 in `UI_TECHNIQUES.md`).

```ts
const supabase = useSupabaseClient()

// live coupon preview (the final check happens again inside place_order)
const discount = ref(0)
const couponError = ref('')
const checkCoupon = async (code: string, subtotal: number) => {
  const { data, error } = await supabase.rpc('apply_coupon', { p_code: code, p_subtotal: subtotal })
  discount.value = error ? 0 : Number(data)
  couponError.value = error?.message ?? ''
}

const placeOrder = async (form: { coupon?: string; address: Record<string, string>; method: 'cod' | 'upi' | 'card' }) => {
  const { data: orderId, error } = await supabase.rpc('place_order', {
    p_payment_method: form.method,
    p_coupon: form.coupon || null,
    p_shipping_address: form.address,
  })
  if (error) { toast(error.message); return }      // "Velvet Petal Lipstick is out of stock", etc.
  bag.value = {}                                     // the database already emptied the cart table
  await refreshNuxtData('catalog-products')          // stock changed
  navigateTo(`/account/orders/${orderId}`)
}
```

The customer must be signed in before they can check out. Send guests to `/account?next=/checkout` first; their bag is merged on sign-in (3.4).

**Payments:** `place_order` records a `payments` row with status `pending`. For cash on delivery, the admin marks it *received* in the portal. For online payments (Razorpay, Stripe), the provider's **webhook** must mark it `succeeded`. That has to run on a server (a Supabase Edge Function or a Nuxt `server/api` route using `SUPABASE_SECRET_KEY`), **never in the browser**. Talk to the admin team before building it.

### 3.6 Order history (new, for the account page)

```ts
const { data: orders } = await useAsyncData('my-orders', async () => {
  const { data } = await supabase
    .from('orders')
    .select('id, number, status, amount, discount, shipping, created_at, order_items(name, image, price, quantity)')
    .order('created_at', { ascending: false })
  return data ?? []
})
```

Show `#${order.number}` to customers. It is the same number the admin sees.

### 3.7 Remove the dummy backend

When 3.1–3.4 work, delete:

```
server/api/products.get.ts  server/api/products/[id].get.ts  server/api/categories.get.ts
server/api/cart.*.ts        server/api/wishlist.*.ts         server/api/auth/*
server/utils/dummyData.ts   server/utils/dummyStore.ts       server/utils/auth.ts
```

The catalogue in `dummyData.ts` has already been loaded into Supabase (`ad-new-glam/supabase/seed.sql`) with the same slugs, so links like `/products/rose-dew` keep working.

---

## 4. Optional: live stock

Realtime has to be enabled for the `products` table (Database → Publications) by the admin team. Then:

```ts
supabase.channel('stock')
  .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'products' },
      () => refreshNuxtData('catalog-products'))
  .subscribe()
```

---

## 5. Test checklist

- [ ] Signed out: home, shop, product pages load; no redirect to `/login`.
- [ ] Changing a price in the admin shows the new price after a refresh.
- [ ] Setting a product to *Draft* in the admin hides it from the store, and its URL shows your 404.
- [ ] Sign up → confirmation email → `/confirm` → signed in. A profile appears in admin → Customers.
- [ ] Guest bag + sign in → the bag is kept and saved to the account; it is there on another device.
- [ ] Wishlist survives a refresh and a sign-out/sign-in.
- [ ] Coupon `WELCOME10` on a ₹999+ bag gives 10% off. Under ₹999 it shows "Add ₹N more…".
- [ ] Checkout creates an order that appears in admin → Orders with the right items and totals; stock goes down.
- [ ] Ordering more than the stock shows "… is out of stock".
- [ ] Order history on the account page matches the admin.
- [ ] The secret key appears nowhere in `.output/public` after `npm run build` (`grep -r sb_secret .output/public` prints nothing).

## 6. Who to ask

Schema, RLS, coupons, shipping rules, Storage, Realtime: **admin team** (`ad-new-glam`).
Anything that changes a table or column is a breaking change: the admin team announces it and you regenerate types (1.3).
