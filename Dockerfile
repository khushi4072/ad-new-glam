# ---- 1. build: Node compiles the React app into static files -------------
FROM node:22-alpine AS build
WORKDIR /app

# Copy only the lockfile first: Docker caches this layer, so `npm ci` reruns
# only when dependencies change, not on every code edit.
COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Vite bakes VITE_* values into the JavaScript AT BUILD TIME.
# Pass them with --build-arg. Only public values: never the secret key.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_STOREFRONT_URL
RUN npm run build

# ---- 2. serve: a tiny nginx image with only the built files -------------
FROM nginx:1.27-alpine
COPY deploy/nginx.conf /etc/nginx/conf.d/default.conf
COPY deploy/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost/healthz || exit 1
