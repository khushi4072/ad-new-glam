// Delhivery B2C API: request building and response reading.
// Docs: https://delhivery-express-api-doc.readme.io/reference

/** An error whose message is safe and useful to show to the admin. */
export class UserError extends Error {}

// deno-lint-ignore no-explicit-any
type Json = any;

export type Config = { env: string; token: string; pickup: string; sellerName: string; gstin: string };
export type Address = { name?: string; line1?: string; line2?: string; city?: string; state?: string; pincode?: string; phone?: string };
export type Item = { name: string; quantity: number; hsn_code: string | null };
export type Scan = { waybill: string; status: string; type: string; at: string };

export function readConfig(get: (name: string) => string | undefined): Config {
  const need = (name: string) => {
    const v = get(name)?.trim();
    if (!v) throw new UserError(`${name} is not set. Add it with "supabase secrets set".`);
    return v;
  };
  const env = need("DELHIVERY_ENV");
  if (env !== "staging" && env !== "production") throw new UserError('DELHIVERY_ENV must be "staging" or "production"');
  return {
    env,
    token: need("DELHIVERY_TOKEN"),
    pickup: need("DELHIVERY_PICKUP_LOCATION"),
    sellerName: get("DELHIVERY_SELLER_NAME")?.trim() ?? "",
    gstin: get("DELHIVERY_SELLER_GSTIN")?.trim() ?? "",
  };
}

export async function call(cfg: Config, path: string, init: RequestInit = {}): Promise<Json> {
  const base = cfg.env === "production" ? "https://track.delhivery.com" : "https://staging-express.delhivery.com";
  let res: Response;
  try {
    res = await fetch(base + path, {
      ...init,
      headers: { Accept: "application/json", ...init.headers, Authorization: `Token ${cfg.token}` },
      signal: AbortSignal.timeout(25_000),
    });
  } catch {
    throw new UserError("Delhivery did not respond. Try again in a minute.");
  }
  const text = await res.text();
  if (res.status === 401 || res.status === 403) throw new UserError(`Delhivery rejected the API token (${cfg.env}).`);
  let body: Json;
  try { body = JSON.parse(text); } catch { body = null; }
  if (!res.ok || body === null) {
    console.error("delhivery", path.split("?")[0], res.status, text.slice(0, 500));
    throw new UserError(`Delhivery error ${res.status}: ${reason(body) || text.slice(0, 150) || "empty response"}`);
  }
  return body;
}

/** Digs the human-readable reason out of Delhivery's differently shaped errors. */
export function reason(body: Json): string {
  const p = body?.packages?.[0];
  for (const v of [p?.remarks, body?.rmk, body?.remark, body?.error, body?.message, body?.detail, body?.Error]) {
    const text = (Array.isArray(v) ? v : [v]).filter((x) => typeof x === "string" && x.trim()).join("; ");
    if (text) return text;
  }
  return "";
}

/** 10-digit Indian mobile, or "" if it isn't one. */
export function phone10(raw: string | undefined): string {
  const digits = (raw ?? "").replace(/\D/g, "").replace(/^(?:0{0,2}91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : "";
}

// Delhivery rejects these characters even inside valid JSON
const clean = (s: string | undefined, max = 250) => (s ?? "").replace(/[&#%;\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);

export function checkAddress(a: Address | null): Required<Address> {
  const out = {
    name: clean(a?.name), line1: clean(a?.line1), line2: clean(a?.line2), city: clean(a?.city), state: clean(a?.state),
    pincode: (a?.pincode ?? "").replace(/\s/g, ""), phone: phone10(a?.phone),
  };
  const missing = [
    !out.name && "name", !out.line1 && "address line 1", !out.city && "city", !out.state && "state",
    !/^[1-9]\d{5}$/.test(out.pincode) && "6-digit pincode", !out.phone && "10-digit mobile number",
  ].filter(Boolean);
  if (missing.length) throw new UserError(`Fix the delivery address first. Missing or invalid: ${missing.join(", ")}.`);
  return out;
}

/** What the courier collects at the door. An unpaid online order must not ship as prepaid. */
export function codAmount(method: string | null, amount: number, paid: boolean): number {
  if (paid) return 0;
  if ((method ?? "").trim().toLowerCase() !== "cod") {
    throw new UserError("This online order isn't paid yet. Mark the payment received before booking.");
  }
  return amount;
}

export const orderRef = (number: number, attempt: number) => (attempt > 1 ? `GG-${number}-${attempt}` : `GG-${number}`);

export function shipmentBody(cfg: Config, o: {
  ref: string; address: Required<Address>; items: Item[]; amount: number; cod: number; weight: number; placedAt: string;
}): string {
  const payload = {
    pickup_location: { name: cfg.pickup },
    shipments: [{
      order: o.ref,
      name: o.address.name,
      add: [o.address.line1, o.address.line2].filter(Boolean).join(", "),
      city: o.address.city,
      state: o.address.state,
      country: "India",
      pin: o.address.pincode,
      phone: o.address.phone,
      payment_mode: o.cod > 0 ? "COD" : "Prepaid",
      cod_amount: o.cod,
      total_amount: o.amount,
      order_date: o.placedAt,
      products_desc: clean(o.items.map((i) => `${i.name} x${i.quantity}`).join(", ")),
      hsn_code: [...new Set(o.items.map((i) => i.hsn_code).filter(Boolean))].join(","),
      quantity: String(o.items.reduce((n, i) => n + i.quantity, 0)),
      weight: o.weight, // grams
      shipping_mode: "Surface",
      seller_name: clean(cfg.sellerName),
      seller_gst_tin: cfg.gstin,
    }],
  };
  // Delhivery wants the literal "format=json&data=" in front of the JSON
  return `format=json&data=${encodeURIComponent(JSON.stringify(payload))}`;
}

/** null when Delhivery's answer can't be read: then the booking itself decides. */
export function serviceable(body: Json, pincode: string): { prepaid: boolean; cod: boolean } | null {
  if (!Array.isArray(body?.delivery_codes)) return null;
  const hit = body.delivery_codes.map((c: Json) => c?.postal_code).find((c: Json) => String(c?.pin) === pincode);
  if (!hit) return { prepaid: false, cod: false };
  const yes = (v: unknown) => String(v ?? "Y").toUpperCase() !== "N";
  return { prepaid: yes(hit.pre_paid), cod: yes(hit.cod) };
}

/** Delhivery sends India time without a zone. */
export function toIso(at: unknown): string | null {
  if (typeof at !== "string" || !at) return null;
  const d = new Date(/(?:Z|[+-]\d\d:?\d\d)$/.test(at) ? at : `${at.replace(" ", "T")}+05:30`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** Reads { Shipment: { AWB, Status: {…} } }: the webhook's shape and the tracking API's. */
export function readScan(entry: Json): Scan | null {
  const s = entry?.Shipment;
  const at = toIso(s?.Status?.StatusDateTime);
  if (!s?.AWB || !s.Status?.Status || !at) return null;
  return { waybill: String(s.AWB), status: String(s.Status.Status), type: String(s.Status.StatusType ?? ""), at };
}
