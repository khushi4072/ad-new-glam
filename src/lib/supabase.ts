import { createClient } from "@supabase/supabase-js";

// Only the PUBLISHABLE key belongs in a browser app. Everything it can do is
// limited by the row-level security policies in supabase/schema.sql.
// Never put the secret (sb_secret_…) key in a VITE_ variable: Vite ships every
// VITE_ variable to the browser.
const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error("Missing VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY. Copy .env.example to .env.local.");
}
if (key.startsWith("sb_secret_")) {
  throw new Error("A secret key was put in VITE_SUPABASE_PUBLISHABLE_KEY. Use the publishable key here.");
}

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true },
});

export const IMAGE_BUCKET = "product-images";
