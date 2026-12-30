// The admin portal's door to Delhivery. The API token stays here, on the server.
// Every database call runs as the signed-in admin, so row-level security applies.
//   { action: "book",   order_id, weight }        → { waybill, env }
//   { action: "label",  order_id }                → { url }
//   { action: "cancel", order_id }                → { ok }
//   { action: "sync",   order_id }                → { status }
//   { action: "pickup", date, time, packages }    → { pickup_id }
import { createClient } from "@supabase/supabase-js";
import {
  call, checkAddress, codAmount, type Config, orderRef, readConfig, readScan, reason, serviceable, shipmentBody, UserError,
} from "../_shared/delhivery.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

const adminDb = (req: Request) =>
  createClient(Deno.env.get("SUPABASE_URL")!, req.headers.get("apikey") ?? "", {
    global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
type Db = ReturnType<typeof adminDb>;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  try {
    const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!jwt || !req.headers.get("apikey")) return json({ error: "Please sign in" }, 401);
    const db = adminDb(req);
    const { data: { user } } = await db.auth.getUser(jwt);
    if (!user) return json({ error: "Please sign in again" }, 401);
    const { data: me } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
    if (me?.role !== "admin") return json({ error: "Admins only" }, 403);

    const body = await req.json().catch(() => ({}));
    const cfg = readConfig((name) => Deno.env.get(name));
    switch (body.action) {
      case "book": return json(await book(db, cfg, body));
      case "label": return json(await label(db, cfg, body));
      case "cancel": return json(await cancel(db, cfg, body));
      case "sync": return json(await sync(db, cfg, body));
      case "pickup": return json(await pickup(cfg, body));
      default: return json({ error: "Unknown action" }, 400);
    }
  } catch (e) {
    if (e instanceof UserError) return json({ error: e.message }, 400);
    console.error(e);
    return json({ error: "Something went wrong. See the function logs in Supabase." }, 500);
  }
});

async function getOrder(db: Db, id: unknown) {
  const { data, error } = await db.from("orders")
    .select("*, order_items(name, quantity, hsn_code), payments(status)").eq("id", String(id)).maybeSingle();
  if (error) throw new UserError(error.message);
  if (!data) throw new UserError("Order not found");
  return data;
}

async function getBooked(db: Db, id: unknown) {
  const order = await getOrder(db, id);
  if (!order.delhivery_waybill) throw new UserError("This order has no Delhivery shipment");
  return order;
}

async function book(db: Db, cfg: Config, body: { order_id?: string; weight?: number }) {
  const order = await getOrder(db, body.order_id);
  if (order.delhivery_waybill) throw new UserError(`Already booked: AWB ${order.delhivery_waybill}`);
  if (order.status !== "processing") throw new UserError("Only an order in processing can be booked");
  const weight = Math.round(Number(body.weight));
  if (!(weight > 0 && weight <= 50_000)) throw new UserError("Enter the packed weight in grams (1 to 50,000)");

  const address = checkAddress(order.shipping_address);
  const paid = order.payments.some((p: { status: string }) => p.status === "succeeded");
  const cod = codAmount(order.payment_method, Number(order.amount), paid);

  const area = serviceable(await call(cfg, `/c/api/pin-codes/json/?filter_codes=${address.pincode}`), address.pincode);
  if (area && !area.prepaid && !area.cod) throw new UserError(`Delhivery doesn't deliver to pincode ${address.pincode}`);
  if (area && cod > 0 && !area.cod) throw new UserError(`Delhivery has no cash on delivery at pincode ${address.pincode}`);

  const ref = orderRef(order.number, order.delhivery_attempt);
  const res = await call(cfg, "/api/cmu/create.json", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: shipmentBody(cfg, { ref, address, items: order.order_items, amount: Number(order.amount), cod, weight, placedAt: order.created_at }),
  });
  const pkg = res.packages?.[0];
  let waybill = "";
  if (pkg?.status === "Success" && pkg.waybill) waybill = String(pkg.waybill);
  // An earlier try reached Delhivery but its answer never got back to us: adopt that shipment.
  else if (/duplicate/i.test(reason(res))) waybill = await findByRef(cfg, ref);
  if (!waybill) {
    console.error("booking refused", ref, JSON.stringify(res).slice(0, 800));
    throw new UserError(`Delhivery refused the booking: ${reason(res) || "no reason given"}`);
  }

  const { data: saved, error } = await db.from("orders").update({
    delhivery_waybill: waybill,
    courier: "Delhivery",
    tracking_number: waybill,
    tracking_url: `https://www.delhivery.com/track/package/${encodeURIComponent(waybill)}`,
    courier_status: "Booked",
    courier_status_at: null,
  }).eq("id", order.id).eq("status", "processing").is("delhivery_waybill", null).select("id");
  if (error || !saved?.length) {
    console.error("booked but not saved", ref, waybill, error);
    throw new UserError(`Delhivery booked AWB ${waybill}, but it could not be saved on the order. Refresh and try again.`);
  }
  return { waybill, env: cfg.env };
}

async function findByRef(cfg: Config, ref: string): Promise<string> {
  const res = await call(cfg, `/api/v1/packages/json/?ref_ids=${encodeURIComponent(ref)}`);
  const hit = (res.ShipmentData ?? []).map((d: { Shipment?: { AWB?: unknown; ReferenceNo?: unknown } }) => d.Shipment)
    .find((s?: { AWB?: unknown; ReferenceNo?: unknown }) => s?.AWB && String(s.ReferenceNo) === ref);
  return hit ? String(hit.AWB) : "";
}

async function label(db: Db, cfg: Config, body: { order_id?: string }) {
  const order = await getBooked(db, body.order_id);
  const res = await call(cfg, `/api/p/packing_slip?wbns=${encodeURIComponent(order.delhivery_waybill)}&pdf=true`);
  const url = res.packages?.[0]?.pdf_download_link;
  if (typeof url !== "string" || !url.startsWith("https://")) {
    console.error("label", JSON.stringify(res).slice(0, 500));
    throw new UserError("Delhivery gave no label PDF for this AWB. Print it from the Delhivery dashboard.");
  }
  return { url }; // a temporary link, so it is not stored
}

async function cancel(db: Db, cfg: Config, body: { order_id?: string }) {
  const order = await getBooked(db, body.order_id);
  const res = await call(cfg, "/api/p/edit", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ waybill: order.delhivery_waybill, cancellation: "true" }),
  });
  if (!["true", "success"].includes(String(res.status).toLowerCase())) {
    throw new UserError(`Delhivery did not cancel: ${reason(res) || "no reason given"}`);
  }
  // Not picked up yet: free the order for a new booking. Already on the road:
  // keep the AWB, because the parcel is now coming back and is still scanned.
  if (order.status === "processing") {
    const { error } = await db.from("orders").update({
      delhivery_waybill: null, delhivery_attempt: order.delhivery_attempt + 1,
      courier: null, tracking_number: null, tracking_url: null, courier_status: null, courier_status_at: null,
    }).eq("id", order.id);
    if (error) throw new UserError(`Cancelled at Delhivery, but the order was not updated: ${error.message}`);
  }
  return { ok: true };
}

async function sync(db: Db, cfg: Config, body: { order_id?: string }) {
  const order = await getBooked(db, body.order_id);
  const res = await call(cfg, `/api/v1/packages/json/?waybill=${encodeURIComponent(order.delhivery_waybill)}`);
  const scan = readScan(res.ShipmentData?.[0]);
  if (!scan || scan.waybill !== order.delhivery_waybill) throw new UserError("Delhivery has no tracking for this AWB yet");
  const { error } = await db.rpc("apply_courier_scan", {
    p_waybill: scan.waybill, p_status: scan.status, p_status_type: scan.type, p_at: scan.at,
  });
  if (error) throw new UserError(error.message);
  return { status: scan.status };
}

async function pickup(cfg: Config, body: { date?: string; time?: string; packages?: number }) {
  const packages = Math.round(Number(body.packages));
  if (!/^\d{4}-\d\d-\d\d$/.test(body.date ?? "") || !/^\d\d:\d\d$/.test(body.time ?? "")) throw new UserError("Choose a pickup date and time");
  if (!(packages > 0)) throw new UserError("Enter how many packages are ready");
  const res = await call(cfg, "/fm/request/new/", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      pickup_location: cfg.pickup, pickup_date: body.date, pickup_time: `${body.time}:00`, expected_package_count: packages,
    }),
  });
  if (!res.pickup_id) throw new UserError(`Delhivery refused the pickup: ${reason(res) || JSON.stringify(res).slice(0, 150)}`);
  return { pickup_id: res.pickup_id };
}
