// npm run functions:test: runs the real function code in Node with a fake
// Delhivery, a fake Supabase API and a stand-in for Deno.
import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import { codAmount, phone10, readScan, toIso } from "../_shared/delhivery.ts";

const env: Record<string, string> = {
  SUPABASE_URL: "http://db.test", SUPABASE_SERVICE_ROLE_KEY: "service-key",
  DELHIVERY_ENV: "staging", DELHIVERY_TOKEN: "tok", DELHIVERY_PICKUP_LOCATION: "Main WH", DELHIVERY_WEBHOOK_SECRET: "s3cret",
};
type Handler = (req: Request) => Promise<Response>;
let last: Handler;
Object.assign(globalThis, { Deno: { env: { get: (k: string) => env[k] }, serve: (h: Handler) => { last = h; } } });
await import("../delhivery/index.ts"); const api = last!;
await import("../delhivery-webhook/index.ts"); const hook = last!;

type Any = any;
let role: string, order: Any, routes: Record<string, unknown>, calls: { url: string; method: string; body: string; auth: string }[];
beforeEach(() => {
  role = "admin";
  order = {
    id: "o1", number: 42, status: "processing", amount: 999, payment_method: "cod", delhivery_attempt: 1, delhivery_waybill: null,
    created_at: "2026-01-01T00:00:00Z", payments: [{ status: "pending" }],
    order_items: [{ name: "Rose & Dew", quantity: 2, hsn_code: "3304" }],
    shipping_address: { name: "Asha", line1: "1 MG Road #4", city: "Pune", state: "MH", pincode: "411001", phone: "+91 98765 43210" },
  };
  calls = [];
  routes = {
    "/c/api/pin-codes/json/": { delivery_codes: [{ postal_code: { pin: 411001, pre_paid: "Y", cod: "Y" } }] },
    "/api/cmu/create.json": { success: true, packages: [{ status: "Success", waybill: "WB9", remarks: [""] }] },
  };
});
globalThis.fetch = (async (input: Any, init: Any) => {
  const req = new Request(input, init);
  const url = new URL(req.url), body = await req.text();
  calls.push({ url: req.url, method: req.method, body, auth: req.headers.get("authorization") ?? "" });
  if (url.host !== "db.test") {
    assert.equal(url.host, "staging-express.delhivery.com");
    assert.ok(url.pathname in routes, `unexpected call ${url.pathname}`);
    return Response.json(routes[url.pathname]);
  }
  if (url.pathname === "/auth/v1/user") return Response.json({ id: "u1" });
  if (url.pathname === "/rest/v1/profiles") return Response.json([{ role }]);
  if (url.pathname === "/rest/v1/orders") return Response.json(req.method === "PATCH" ? [{ id: "o1" }] : [order]);
  if (url.pathname === "/rest/v1/rpc/apply_courier_scan") return Response.json("shipped");
  throw new Error(`unexpected ${req.url}`);
}) as typeof fetch;

const ask = async (body: unknown) => {
  const res = await api(new Request("http://fn", { method: "POST", headers: { Authorization: "Bearer jwt", apikey: "pub" }, body: JSON.stringify(body) }));
  return { status: res.status, body: await res.json() };
};
const patch = () => { const c = calls.find((x) => x.method === "PATCH"); return c && JSON.parse(c.body); };
const book = () => ask({ action: "book", order_id: "o1", weight: 350 });

test("books a COD order and saves the AWB", async () => {
  assert.deepEqual(await book(), { status: 200, body: { waybill: "WB9", env: "staging" } });
  const sent = calls.find((c) => c.url.includes("create.json"))!;
  assert.equal(sent.auth, "Token tok");
  assert.ok(sent.body.startsWith("format=json&data="));
  const { pickup_location, shipments: [s] } = JSON.parse(new URLSearchParams(sent.body).get("data")!);
  assert.equal(pickup_location.name, "Main WH");
  assert.deepEqual([s.order, s.payment_mode, s.cod_amount, s.weight, s.phone, s.add, s.products_desc],
    ["GG-42", "COD", 999, 350, "9876543210", "1 MG Road 4", "Rose Dew x2"]);
  assert.equal(patch().delhivery_waybill, "WB9");
  assert.equal(patch().status, undefined); // booked is not shipped
});

test("only admins get through", async () => {
  role = "customer";
  assert.equal((await book()).status, 403);
  assert.ok(!calls.some((c) => c.url.includes("delhivery.com")));
});

test("refuses bad addresses, unpaid online orders and unserved pincodes", async () => {
  order.shipping_address = { city: "Pune" };
  assert.match((await book()).body.error, /pincode.*mobile/);
  beforeEachReset();
  order.payment_method = "upi";
  assert.match((await book()).body.error, /isn't paid/);
  beforeEachReset();
  routes["/c/api/pin-codes/json/"] = { delivery_codes: [] };
  assert.match((await book()).body.error, /doesn't deliver/);
  assert.ok(!calls.some((c) => c.url.includes("create.json")));
});
function beforeEachReset() {
  order.payment_method = "cod";
  order.shipping_address = { name: "A", line1: "1", city: "Pune", state: "MH", pincode: "411001", phone: "9876543210" };
}

test("a duplicate order id adopts the shipment that already exists", async () => {
  routes["/api/cmu/create.json"] = { success: false, packages: [{ status: "Fail", waybill: "", remarks: ["Duplicate order id"] }] };
  routes["/api/v1/packages/json/"] = { ShipmentData: [{ Shipment: { AWB: "WB7", ReferenceNo: "GG-42" } }] };
  assert.equal((await book()).body.waybill, "WB7");
});

test("shows Delhivery's reason and saves nothing", async () => {
  routes["/api/cmu/create.json"] = { success: false, rmk: "ClientWarehouse matching query does not exist." };
  assert.match((await book()).body.error, /ClientWarehouse/);
  assert.equal(patch(), undefined);
});

test("cancel frees an unshipped order but keeps the AWB of one on the road", async () => {
  order.delhivery_waybill = "WB9";
  routes["/api/p/edit"] = { status: true };
  assert.equal((await ask({ action: "cancel", order_id: "o1" })).status, 200);
  assert.deepEqual([patch().delhivery_waybill, patch().delhivery_attempt], [null, 2]);
  calls = []; order.status = "shipped";
  assert.equal((await ask({ action: "cancel", order_id: "o1" })).status, 200);
  assert.equal(patch(), undefined);
});

const scan = { Shipment: { Status: { Status: "In Transit", StatusDateTime: "2026-01-09T17:10:42.767", StatusType: "UD" }, ReferenceNo: "GG-42", AWB: "WB9" } };
const push = (auth: string) => hook(new Request("http://fn", { method: "POST", headers: { Authorization: auth }, body: JSON.stringify(scan) }));

test("webhook needs the secret, then applies the scan", async () => {
  assert.equal((await push("Bearer wrong")).status, 401);
  assert.equal(calls.length, 0);
  assert.equal((await push("Bearer s3cret")).status, 200);
  assert.deepEqual(JSON.parse(calls[0].body), { p_waybill: "WB9", p_status: "In Transit", p_status_type: "UD", p_at: "2026-01-09T11:40:42.767Z" });
});

test("helpers", () => {
  assert.equal(phone10("09876543210"), "9876543210");
  assert.equal(phone10("12345"), "");
  assert.equal(codAmount("upi", 10, true), 0);
  assert.equal(toIso("2026-01-01T00:00:00Z"), "2026-01-01T00:00:00.000Z");
  assert.equal(readScan({}), null);
});
