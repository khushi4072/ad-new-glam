# DevOps, learned on this project

A hands-on path through DevOps using the Glamourr admin portal and storefront. Each chapter covers one idea, points to the real file in this repo that shows it, and ends with an exercise.

```
 code ──► git push ──► CI (tests) ──► build ──► deploy ──► monitor
   ▲                                                         │
   └──────────────── fix, roll back, learn ◄─────────────────┘
```

| # | Chapter | Files in this repo |
|---|---|---|
| 1 | Secrets and environments | `.env.example`, `.env.local`, `src/lib/supabase.ts` |
| 2 | Git workflow | `.gitignore` |
| 3 | Database as code | `supabase/schema.sql`, `supabase/seed.sql` |
| 4 | Automated tests | `supabase/tests/*`, `scripts/db-test.sh` |
| 5 | Continuous integration | `.github/workflows/ci.yml` |
| 6 | Containers | `Dockerfile`, `.dockerignore`, `deploy/nginx.conf` |
| 7 | Deploying | (this doc) |
| 8 | Monitoring, backups, rollback | (this doc) |
| 9 | Security checklist | (this doc) |

---

## 1. Secrets and environments

**Idea:** code is the same everywhere; *configuration* (URLs, keys) changes per environment and lives outside the code. This is the "Config" rule of the [Twelve-Factor App](https://12factor.net/config).

Supabase gives you two kinds of key:

| Key | Prefix | Can do | Lives in |
|---|---|---|---|
| Publishable | `sb_publishable_` | Only what the RLS policies allow | Browser apps (admin and storefront) |
| Secret | `sb_secret_` | **Everything**: skips RLS, reads every row, deletes anything | Server code only (Edge Functions, webhooks, CI jobs that migrate the DB) |

In this repo:
- `.env.example` is committed. It has names and placeholders, so a new developer knows what to set.
- `.env.local` is git-ignored. It has the real values for your machine.
- `src/lib/supabase.ts` **refuses to start** if someone puts a secret key in the publishable slot. That's a guard rail, not just a comment.

> **Vite rule:** every variable starting with `VITE_` is pasted into the JavaScript the browser downloads, and anyone can read it with DevTools. So `VITE_` variables must only ever hold public values.

### ⚠️ Your secret key needs rotating
The secret key for project `tqkijbzcjeljcjtsnsqx` was pasted into a chat. Treat any secret that has left a password manager as leaked:

1. Supabase Dashboard → Project Settings → **API Keys** → create a new secret key.
2. Update the places that use it (none in this repo; it deliberately isn't stored anywhere here).
3. **Delete** the old key.

Rotating keys regularly, and right after a leak, is a core DevOps habit.

**Exercise 1:** Make a second Supabase project called `glamourr-staging`. Create `.env.staging.local` with its keys and run `npx vite --mode staging`. You now have two environments running the same code.

---

## 2. Git workflow

The repo's remote is GitHub (`khushi4072/ad-new-glam`). A simple, professional flow:

```bash
git switch -c feat/order-export      # 1. a branch per change
# …edit…
git add -p                           # 2. review what you stage, hunk by hunk
git commit -m "feat(orders): export orders as CSV"
git push -u origin feat/order-export # 3. open a Pull Request on GitHub
# 4. CI runs (chapter 5). Merge only when it's green.
```

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`, `docs:`, `chore:`, `ci:`. Later, tools can generate changelogs from them.

**Protect `main`:** GitHub → Settings → Branches → add a rule for `main`: require a pull request, and require the `CI` checks to pass. Now nobody (including you on a tired day) can push broken code straight to production.

**Exercise 2:** Turn on branch protection, then try `git push origin main` directly and watch it get rejected.

---

## 3. Database as code

**Idea:** the database structure is code. It's versioned in git, reviewed in PRs and applied the same way every time. Nobody clicks around the dashboard making changes that exist nowhere else.

`supabase/schema.sql` is written to be **idempotent**: running it twice gives the same result as running it once. Every statement is `create … if not exists`, `create or replace`, or "drop then create". That's why it could upgrade your project from the old admin schema without losing data.

Read it in this order; each section teaches a database idea:

| Section | Idea |
|---|---|
| 2. Tables | constraints (`check`, `unique`, foreign keys) as the last line of defence for data quality |
| 3. `place_order()` | **business logic in the database**: price, stock and coupon checks happen where the browser can't tamper with them; `for update` row locks stop two shoppers buying the last item |
| 4. RLS policies | **authorisation**: which *rows* each user can see |
| 4b. Grants | **access**: which *tables* each role can touch at all. New Supabase projects need these explicitly; that's why the storefront got "permission denied" before |
| 5. Storage | file uploads with the same admin check |

### Next level: migrations with the Supabase CLI
One big idempotent file is a great way to learn. Teams usually move to **migrations**: numbered files that each make one change and run once, in order.

```bash
npx supabase init                                   # creates supabase/config.toml
npx supabase link --project-ref tqkijbzcjeljcjtsnsqx
npx supabase db pull                                # snapshot the live schema as migration #1
npx supabase migration new add_reviews_table        # new empty migration file
npx supabase db push                                # apply pending migrations to the linked project
npx supabase start                                  # full local Supabase in Docker (needs Docker)
```

**Exercise 3:** Add a `reviews` table (product_id, user_id, rating 1–5, body). Customers insert their own; everyone reads. Write the policies, then add checks for it to `supabase/tests/10_security_and_checkout.sql`.

---

## 4. Automated tests

`supabase/tests/10_security_and_checkout.sql` proves the things that would be expensive to get wrong:

- visitors can't see draft products or coupons
- a customer can't make themselves an admin, insert fake orders or change prices
- checkout produces the right total, takes stock off and empties the cart
- admins can see everything

`00_supabase_stub.sql` fakes the bits of Supabase that plain Postgres doesn't have (`auth.uid()`, the `anon` and `authenticated` roles, the storage tables). With those in place, the tests run anywhere Postgres runs.

```bash
brew install postgresql@17 && brew services start postgresql@17
PGHOST=localhost PGUSER=$USER npm run db:test
```

**A test you haven't seen fail proves nothing.** When these tests were written, the role guard was deleted on purpose and the suite went red with `FAIL customer self-promoted`. Do the same whenever you add a test.

**Exercise 4:** Break something on purpose, for example change `free_shipping_at` in `place_order` to `5000`. Run `npm run db:test` and read the failure. Then undo it.

---

## 5. Continuous integration (CI)

`.github/workflows/ci.yml` runs on every push and PR. It has three jobs, and they run in parallel:

| Job | What it proves |
|---|---|
| `app` | TypeScript compiles, the production build works, and no `sb_secret_…` string is in the bundle |
| `database` | starts a real Postgres container, applies the schema **twice** (re-runnable), loads the seed, runs the security and checkout tests |
| `secrets` | [gitleaks](https://github.com/gitleaks/gitleaks) scans the **whole git history** for committed keys |

Concepts to notice in the file:
- `services: postgres`: GitHub starts a database container just for this job.
- `cache: npm`: dependencies are cached between runs, so CI stays fast.
- `upload-artifact`: the built `dist/` is saved. A later deploy job can ship *exactly* what was tested.

**Exercise 5:** Push a branch with a type error. Open the PR, watch CI fail and read the log. Fix it and watch it go green.

---

## 6. Containers

**Idea:** a container image packs the app together with everything it needs to run, so "works on my machine" becomes "works on every machine".

`Dockerfile` is a **multi-stage build**:

1. `node:22-alpine` installs dependencies and runs `vite build`. That image is about 400 MB and is thrown away.
2. `nginx:1.27-alpine` copies in only `dist/` plus the nginx config. The final image is about 50 MB.

```bash
docker build -t glamourr-admin \
  --build-arg VITE_SUPABASE_URL=https://tqkijbzcjeljcjtsnsqx.supabase.co \
  --build-arg VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_... .
docker run --rm -p 8080:80 glamourr-admin
open http://localhost:8080
curl -I http://localhost:8080          # look at the security headers
```

Things worth understanding:
- **Layer caching:** `package*.json` is copied and `npm ci` is run *before* `COPY . .`, so editing code doesn't reinstall dependencies.
- **Build-time vs run-time config:** Vite bakes `VITE_*` values in at build time, so they're `--build-arg`, not `docker run -e`. One image per environment. (Nuxt, the storefront, reads `runtimeConfig` at *run* time, so one image can serve every environment.)
- `deploy/nginx.conf`: index.html is `no-cache`, hashed `/assets/*` are cached for a year, and `/healthz` is there for health checks.
- `deploy/security-headers.conf`: CSP, `X-Frame-Options` and others, kept in a separate file because nginx drops server-level `add_header` lines inside any `location` that sets its own.
- `.dockerignore`: keeps `node_modules`, `.git` and **`.env*` files** out of the image.

**Exercise 6:** Build the image, run it, then `docker history glamourr-admin` to see the layers. Change one line in `src/` and rebuild: notice which steps say `CACHED`.

---

## 7. Deploying

The admin is a static site (HTML, JS and CSS that talk to Supabase), so it can be hosted almost anywhere.

### Option A: static host (easiest)
**Vercel / Netlify / Cloudflare Pages:**
1. Import the GitHub repo.
2. Build command `npm run build`, output folder `dist`.
3. Add the env vars `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` and `VITE_STOREFRONT_URL`.
4. Every PR gets its own **preview URL**, and merging to `main` deploys to production. That's continuous deployment (CD).

### Option B: your container on a server
Push the image to a registry (GitHub Container Registry: `ghcr.io/<user>/glamourr-admin`) and run it on any VPS, Fly.io, Render or Google Cloud Run. Put it behind HTTPS (Caddy or a cloud load balancer).

### The storefront is different
The Nuxt storefront does server-side rendering, so it needs a **Node server** (`node .output/server/index.mjs`), not just static files. It deploys well to Vercel and Netlify, or to a Node container. The same CI ideas apply.

### After any deploy
- In Supabase → Authentication → URL Configuration, add the production URLs of **both** apps to the redirect allow-list, so sign-up emails link back correctly.
- Keep the admin **unlisted**: `index.html` already has `noindex`. For extra safety, put it on its own sub-domain (`admin.example.com`) and optionally behind your host's password or IP protection.

**Exercise 7:** Deploy the admin to a free Netlify or Vercel account. Open a PR that changes a heading and find its preview URL.

---

## 8. Monitoring, backups and rollback

| Question | Where to look |
|---|---|
| Is the site up? | A free uptime monitor (UptimeRobot, Better Stack) pinging `/healthz` or the home page |
| Why did a request fail? | Supabase → Logs → API / Postgres / Auth |
| Is my database set up safely? | Supabase → **Advisors** → Security and Performance (flags missing RLS, slow queries, missing indexes) |
| JavaScript errors in users' browsers | [Sentry](https://sentry.io) (free tier) |

**Backups:** Supabase takes daily backups on paid plans. On the free plan, take your own before risky changes:

```bash
npx supabase db dump --linked -f backup-$(date +%F).sql          # schema
npx supabase db dump --linked --data-only -f data-$(date +%F).sql # rows
```

**A backup you have never restored is a hope, not a backup.** Restore one into your staging project to prove it works.

**Rollback:** static hosts keep every deploy, so "Rollback" is one click back to the last good one. With containers, tag images by git commit (`glamourr-admin:8fab6e8`) and run the previous tag. Database changes are harder to undo, which is why chapter 3 tests them *before* they reach production.

**Exercise 8:** Take a dump, delete a test product in staging, restore it from the dump.

---

## 9. Security checklist

- [ ] Secret key rotated after it was shared (chapter 1)
- [ ] `.env*` files are git-ignored; `git log -p | grep sb_secret` finds nothing
- [ ] RLS is enabled on every table (`schema.sql` section 4; Supabase Advisors confirms it)
- [ ] Grants give `anon` read access to `products` and `categories` only
- [ ] New sign-ups are customers; only an admin (or the SQL Editor) can promote
- [ ] Prices, stock and coupons are checked in `place_order()`, never trusted from the browser
- [ ] Payment webhooks (when you add online payments) run on a server with the secret key and verify the provider's signature
- [ ] Supabase Auth: email confirmation on, a sensible minimum password length, and leaked-password protection on (Authentication → Policies)
- [ ] Security headers are served (`curl -I` your deployed admin)
- [ ] `main` is protected and CI must pass before merging
- [ ] Dependencies are kept up to date: turn on **Dependabot** (GitHub → Settings → Code security)

---

## Where to go next

1. **Infrastructure as Code:** manage the Supabase project, DNS and hosting with Terraform.
2. **Kubernetes:** run the container on a local cluster (`kind` or `minikube`) with a Deployment, a Service and an Ingress.
3. **Observability:** structured logs, metrics and traces with OpenTelemetry.
4. **Release automation:** semantic versioning and changelogs from Conventional Commits (`release-please`).
