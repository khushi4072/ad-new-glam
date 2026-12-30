# Glamourr Admin

The admin portal for **The Graceful Glamourr** storefront (`../../Learnings/galmour-`).
React 19 + Vite + Supabase. Both apps share **one Supabase database** and **one design system**.

| Doc | For |
|---|---|
| `README.md` (this file) | running the admin, how it's built |
| [`PRODUCT_API.md`](PRODUCT_API.md) | any frontend or backend: fetching products (SKU, HSN, GST, barcode, stock) over REST or supabase-js |
| [`CLIENT_INTEGRATION.md`](CLIENT_INTEGRATION.md) | the storefront team: connecting the store to the same database |
| [`DELHIVERY.md`](DELHIVERY.md) | booking shipments with Delhivery: setup, daily use, rules |
| [`DEVOPS.md`](DEVOPS.md) | learning DevOps on this project: secrets, CI, Docker, deploys, backups |

## Setup

```bash
npm install
cp .env.example .env.local        # fill in URL + publishable key (never the secret key)
```

**Database**, in Supabase → SQL Editor:

1. Run `supabase/schema.sql`. It's safe to run again, and it also upgrades the older schema in place.
2. Run `supabase/seed.sql`. This loads the storefront's 14 products, 4 categories and a test coupon, `WELCOME10`.
3. Start the app with `npm run dev`, then create an account on the sign-in page.
4. Make that account an admin:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```
5. Sign in. Promote any further admins from **Customers → Make admin**.

| Command | |
|---|---|
| `npm run dev` | dev server on http://localhost:5173 |
| `npm run typecheck` | TypeScript only |
| `npm run build` | production build into `dist/` |
| `npm run db:test` | schema + security + checkout tests against a local Postgres (see DEVOPS.md §4) |

## What the admin does

| Page | Features |
|---|---|
| **Dashboard** | revenue, orders, pending orders, products and customers (each card links to its page); 14-day revenue chart; low-stock list; recent orders |
| **Products** | SKU (auto if blank), HSN with suggestions, GST rate with a live tax split, barcode, weight; every storefront field (price / was-price, origin, rating, bottle shape, brand colour, gallery); photo upload to Supabase Storage; live/draft toggle from the table; **bulk upload** from a CSV with photos (`#/products?bulk=1`); filters for status, category and low stock |
| **Categories** | slug = the storefront's category id; tagline, tile image, sort order; product counts |
| **Coupons** | percent or fixed; minimum order, usage limit, start and end dates; state (active / scheduled / expired / used up); click to copy |
| **Orders** | fulfilment flow pending → processing → shipped → delivered (or cancelled, with a reason); courier + AWB + tracking link when shipping; order timeline; line items, totals, address and payments; mark cash-on-delivery as received |
| **Payments** | received vs waiting totals; change status inline |
| **Customers** | orders and spend per person; grant or remove admin |

## Project structure

```
src/
  App.tsx                 auth gate (admins only) + shell: sidebar, glass top bar, routes
  index.css               design system: tokens copied from the storefront
  types.ts                row types for the shared schema
  lib/
    supabase.ts           client (refuses a secret key)
    router.ts             hash router + URL-synced filters
    format.ts             money, dates, slugs, image URLs (same rule as storefront img())
  components/
    ui.tsx                toasts, confirm dialog, drawer, table, segmented control, switch, theme
    CommandPalette.tsx    ⌘K
    nav.ts                sidebar items
  pages/                  one file per screen
supabase/
  schema.sql              tables, functions, RLS, grants, storage: the single source of truth
  seed.sql                storefront catalogue (generated from galmour-/server/utils/dummyData.ts)
  tests/                  database tests run by CI
deploy/                   nginx config for the Docker image
.github/workflows/ci.yml  type-check, build, DB tests, secret scan
```

## UI techniques (a companion to the storefront's `UI_TECHNIQUES.md`)

Same brand, adapted for a dense working tool.

| Technique | Where |
|---|---|
| **Shared design tokens** (OKLCH, `color-mix()`, fluid `clamp()` type, `--ease-expo`, `--ease-spring`) | `index.css` §1, copied from the storefront's `main.css` |
| **Dark mode with circular reveal** (View Transitions API), no-flash inline script | `components/ui.tsx` `useTheme()`, `index.html` |
| **⌘K command palette** with keyboard navigation, highlighted matches and product search | `components/CommandPalette.tsx` |
| **URL-synced filters** (shareable links, survive refresh) | `lib/router.ts` `useParam()`; try `#/products?status=draft` |
| **Slide-over drawers** with focus trap, Esc to close, scroll lock and focus return | `ui.tsx` `Overlay` |
| **Promise-based confirm dialog** (`await confirm({...})`) | `ui.tsx` `UiProvider` |
| **Toasts** with an action and `aria-live` | `ui.tsx` |
| **Glass top bar** once you scroll | `App.tsx` `Shell` + `.topbar.glass` |
| **Scroll progress bar** in pure CSS (`animation-timeline: scroll()`) | `.progress` |
| **Skeleton rows** while loading, plus empty and error states with retry | `ui.tsx` `DataTable` |
| **Split-screen sign-in** with floating labels and a `grid-template-rows: 0fr → 1fr` height animation | `pages/Auth.tsx` |
| **Spring switch** (a real `<input type=checkbox role=switch>`) | `ui.tsx` `Switch` |
| **CSS bar chart** driven by one custom property (`--h`) | `pages/Dashboard.tsx` `.bars` |
| **Staggered entrance** with `--d` | `.reveal` |
| **Skip link, `aria-current`, `role=radiogroup`, `:focus-visible`, reduced motion** | throughout |
