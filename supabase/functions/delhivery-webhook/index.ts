// Delhivery "Scan Push": called on every parcel scan, moves the order along.
// Give Delhivery this function's URL and the header
//   Authorization: Bearer <DELHIVERY_WEBHOOK_SECRET>
import { createClient } from "@supabase/supabase-js";
import { readScan } from "../_shared/delhivery.ts";

const reply = (text: string, status = 200) => new Response(text, { status });

// comparing hashes takes the same time however much of the secret was right
async function same(a: string, b: string) {
  const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
  const [x, y] = await Promise.all([hash(a), hash(b)]);
  return x.reduce((diff, v, i) => diff | (v ^ y[i]), 0) === 0;
}

function serverKey(): string {
  const keys = Deno.env.get("SUPABASE_SECRET_KEYS"); // new-style keys, as {"default":"sb_secret_…"}
  return (keys && JSON.parse(keys).default) || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return reply("POST only", 405);
  const secret = Deno.env.get("DELHIVERY_WEBHOOK_SECRET")?.trim();
  if (!secret) { console.error("DELHIVERY_WEBHOOK_SECRET is not set"); return reply("Not configured", 503); }
  const given = (req.headers.get("Authorization") ?? "").replace(/^(Bearer|Token)\s+/i, "").trim();
  if (!(await same(given, secret))) return reply("Unauthorized", 401);

  const body = await req.json().catch(() => null);
  if (!body) return reply("Bad JSON", 400);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, serverKey(), { auth: { persistSession: false, autoRefreshToken: false } });
  for (const entry of Array.isArray(body) ? body : [body]) {
    const scan = readScan(entry);
    if (!scan) { console.error("unreadable scan", JSON.stringify(entry)?.slice(0, 500)); continue; }
    const { data, error } = await db.rpc("apply_courier_scan", {
      p_waybill: scan.waybill, p_status: scan.status, p_status_type: scan.type, p_at: scan.at,
    });
    // a 500 makes Delhivery send the scan again
    if (error) { console.error(scan.waybill, error.message); return reply("Try again", 500); }
    console.log(scan.waybill, scan.type, scan.status, "→", data);
  }
  return reply("OK"); // unknown waybills too: sending them again won't help
});
