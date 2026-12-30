import { useEffect, useMemo, useState } from "react";
import { ExternalLink, MapPin, Truck } from "lucide-react";
import { supabase } from "../lib/supabase";
import { date, errorText, imgUrl, money } from "../lib/format";
import { useParam } from "../lib/router";
import { ORDER_FLOW, ORDER_STATUSES, type Order, type OrderEvent, type OrderItem, type OrderStatus, type Payment } from "../types";
import { delhivery } from "../lib/delhivery";
import { AddressForm, DelhiveryShipment, PickupDialog } from "../components/Delhivery";
import { DataTable, Field, Overlay, PageHeader, Segmented, Status, Toolbar, useRows, useUi } from "../components/ui";

export function OrdersPage() {
  const [q, setQ] = useParam("q");
  const [status, setStatus] = useParam("status", "all");
  const [openId, setOpenId] = useParam("open");
  const { rows, loading, error, reload } = useRows<Order>(
    () => supabase.from("orders").select("*, profiles(full_name, email)").order("created_at", { ascending: false }),
  );

  const filtered = useMemo(() => rows.filter((o) =>
    (status === "all" || o.status === status) &&
    (!q || `${o.number} ${o.profiles?.full_name ?? ""} ${o.profiles?.email ?? ""} ${o.coupon_code ?? ""} ${o.tracking_number ?? ""}`.toLowerCase().includes(q.toLowerCase().replace("#", ""))),
  ), [rows, q, status]);
  const open = rows.find((o) => o.id === openId);
  const [pickup, setPickup] = useState(false);
  const ready = rows.filter((o) => o.status === "processing" && o.delhivery_waybill).length;

  return (
    <div className="page">
      <PageHeader eyebrow="Sales" title="Orders" subtitle="Pending → processing → shipped → delivered. Customers see each step on their order page.">
        <button className="btn ghost" onClick={() => setPickup(true)}><Truck size={16} /> Request pickup{ready > 0 && ` (${ready})`}</button>
      </PageHeader>
      <section className="panel">
        <Toolbar search={q} onSearch={setQ} placeholder="Order #, customer, email, coupon or AWB…">
          <Segmented label="Status" value={status} onChange={setStatus} options={[
            { value: "all", label: "All", count: rows.length },
            ...ORDER_STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1), count: rows.filter((o) => o.status === s).length })),
          ]} />
        </Toolbar>
        <DataTable headers={["Order", "Customer", "Total", "Payment", "Status", "Placed"]} loading={loading} error={error} onRetry={reload} empty={filtered.length === 0}>
          {filtered.map((o) => (
            <tr key={o.id} className="clickable" tabIndex={0} onClick={() => setOpenId(o.id)} onKeyDown={(e) => e.key === "Enter" && setOpenId(o.id)}>
              <td><strong>#{o.number}</strong>{o.coupon_code && <small>{o.coupon_code}</small>}</td>
              <td><strong>{o.profiles?.full_name ?? "Customer"}</strong><small>{o.profiles?.email}</small></td>
              <td><strong>{money(o.amount)}</strong>{o.discount > 0 && <small>−{money(o.discount)} discount</small>}</td>
              <td className="upper">{o.payment_method ?? "—"}</td>
              <td><Status value={o.status} />{o.courier_status && <small>{o.courier_status}</small>}</td>
              <td>{date(o.created_at, true)}</td>
            </tr>
          ))}
        </DataTable>
      </section>
      {open && <OrderDrawer order={open} onClose={() => setOpenId("")} onChanged={reload} />}
      {pickup && <PickupDialog ready={ready} onClose={() => setPickup(false)} />}
    </div>
  );
}

function OrderDrawer({ order, onClose, onChanged }: { order: Order; onClose: () => void; onChanged: () => void }) {
  const { toast, confirm } = useUi();
  const [items, setItems] = useState<OrderItem[] | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [events, setEvents] = useState<OrderEvent[]>([]);
  const [ship, setShip] = useState({ courier: order.courier ?? "", tracking_number: order.tracking_number ?? "", tracking_url: order.tracking_url ?? "" });
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState("");
  const [editAddress, setEditAddress] = useState(false);
  const booked = !!order.delhivery_waybill;

  // booking or cancelling with Delhivery changes the tracking behind this form
  useEffect(() => {
    setShip({ courier: order.courier ?? "", tracking_number: order.tracking_number ?? "", tracking_url: order.tracking_url ?? "" });
  }, [order.courier, order.tracking_number, order.tracking_url]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    Promise.all([
      supabase.from("order_items").select("*").eq("order_id", order.id),
      supabase.from("payments").select("*").eq("order_id", order.id).order("created_at"),
    ]).then(([i, p]) => { setItems(i.data ?? []); setPayments(p.data ?? []); });
  }, [order.id]);

  // the timeline changes with every status move
  useEffect(() => {
    supabase.from("order_events").select("*").eq("order_id", order.id).order("created_at")
      .then(({ data }) => setEvents(data ?? []));
  }, [order.id, order.status]);

  const save = async (patch: Partial<Order>, done: string) => {
    setBusy(true);
    const { error } = await supabase.from("orders").update(patch).eq("id", order.id);
    setBusy(false);
    if (error) { toast(errorText(error), { tone: "error" }); return false; }
    toast(done);
    onChanged();
    return true;
  };

  const tracking = () => ({
    courier: ship.courier.trim() || null,
    tracking_number: ship.tracking_number.trim() || null,
    tracking_url: ship.tracking_url.trim() || null,
  });

  const move = async (next: OrderStatus) => {
    if (next === "shipped" && (!ship.courier.trim() || !ship.tracking_number.trim())) {
      return toast("Add the courier and tracking number first", { tone: "error" });
    }
    if (next === "delivered" && !(await confirm({ title: `Mark order #${order.number} delivered?`, body: "This is the final step: the status can't change after this.", confirm: "Mark delivered" }))) return;
    await save(next === "shipped" ? { status: next, ...tracking() } : { status: next }, `Order #${order.number} marked ${next}`);
  };

  const cancel = async () => {
    if (!(await confirm({ title: `Cancel order #${order.number}?`, body: "The customer sees it as cancelled. Stock is not put back automatically: adjust it on the product if needed.", confirm: "Cancel order", danger: true }))) return;
    if (booked) {
      setBusy(true);
      try {
        await delhivery("cancel", { order_id: order.id });
      } catch (e) {
        if (!(await confirm({ title: "The Delhivery shipment wasn't cancelled", body: `${errorText(e)} If you go on, cancel it in the Delhivery dashboard, or the parcel may still be delivered.`, confirm: "Cancel order anyway", danger: true }))) return;
      } finally {
        setBusy(false);
      }
    }
    await save({ status: "cancelled", cancel_reason: reason.trim() || null }, `Order #${order.number} cancelled`);
    setCancelling(false);
  };

  const markPaid = async (p: Payment) => {
    const { error } = await supabase.from("payments").update({ status: "succeeded" }).eq("id", p.id);
    if (error) return toast(errorText(error), { tone: "error" });
    setPayments((list) => list.map((x) => (x.id === p.id ? { ...x, status: "succeeded" } : x)));
    toast("Payment recorded as received");
  };

  const a = order.shipping_address;
  return (
    <Overlay title={`Order #${order.number}`} subtitle={`Placed ${date(order.created_at, true)}`} onClose={onClose}>
      <div className="stack">
        <OrderProgress order={order} />

        {order.status === "pending" && (
          <div className="next-step">
            <button className="btn primary" disabled={busy} onClick={() => move("processing")}>Accept and start packing</button>
            <button className="btn ghost cancel" disabled={busy} onClick={() => setCancelling(true)}>Cancel order</button>
          </div>
        )}

        {(order.status === "processing" || order.status === "shipped") && (
          <section className="card">
            <h3><Truck size={13} /> Shipment</h3>
            {(booked || order.status === "processing") && <DelhiveryShipment order={order} onChanged={onChanged} />}
            {!booked && (
              <details open={order.status === "shipped" || !!order.tracking_number}>
                <summary className="muted">{order.status === "shipped" ? "Tracking" : "Use another courier"}</summary>
                <div className="ship-form">
                  <Field label="Courier"><input className="input" list="couriers" placeholder="Delhivery" value={ship.courier} onChange={(e) => setShip({ ...ship, courier: e.target.value })} /></Field>
                  <Field label="Tracking / AWB number"><input className="input mono" value={ship.tracking_number} onChange={(e) => setShip({ ...ship, tracking_number: e.target.value })} /></Field>
                  <Field label="Tracking link" hint="Optional. Shown to the customer." wide><input className="input" type="url" placeholder="https://…" value={ship.tracking_url} onChange={(e) => setShip({ ...ship, tracking_url: e.target.value })} /></Field>
                </div>
                <datalist id="couriers">{["Delhivery", "Blue Dart", "DTDC", "Ekart", "India Post", "Xpressbees", "Shadowfax", "Shiprocket"].map((c) => <option key={c} value={c} />)}</datalist>
              </details>
            )}
            <div className="next-step">
              {order.status === "processing"
                ? <button className="btn ghost" disabled={busy} onClick={() => move("shipped")}>Mark shipped</button>
                : <>
                    <button className="btn primary" disabled={busy} onClick={() => move("delivered")}>Mark delivered</button>
                    {!booked && <button className="btn ghost" disabled={busy} onClick={() => save(tracking(), "Tracking updated")}>Save tracking</button>}
                  </>}
              <button className="btn ghost cancel" disabled={busy} onClick={() => setCancelling(true)}>Cancel order</button>
            </div>
          </section>
        )}

        {cancelling && (
          <section className="card">
            <h3>Cancel order</h3>
            <Field label="Reason" hint="Optional. Shown to the customer in their order timeline."><input className="input" autoFocus value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Out of stock, customer request…" /></Field>
            <div className="next-step">
              <button className="btn danger" disabled={busy} onClick={cancel}>Cancel order</button>
              <button className="btn ghost" onClick={() => setCancelling(false)}>Keep it</button>
            </div>
          </section>
        )}

        {(order.status === "delivered" || order.status === "completed") && order.tracking_number && (
          <p className="track muted"><Truck size={14} /> {order.courier} · <code>{order.tracking_number}</code>
            {order.tracking_url && <> · <a href={order.tracking_url} target="_blank" rel="noreferrer">Track <ExternalLink size={12} /></a></>}</p>
        )}

        <section className="card">
          <h3>Items</h3>
          {!items ? <span className="skeleton" /> : (
            <ul className="line-items">
              {items.map((i) => (
                <li key={i.id}>
                  {i.image ? <img src={imgUrl(i.image, 96)} alt="" /> : <span className="thumb-blank" />}
                  <div><strong>{i.name}</strong><small>{money(i.price)} × {i.quantity}{i.sku ? ` · ${i.sku}` : ""}{i.hsn_code ? ` · HSN ${i.hsn_code}` : ""}{i.gst_rate != null ? ` · GST ${Number(i.gst_rate)}%` : ""}</small></div>
                  <strong>{money(i.price * i.quantity)}</strong>
                </li>
              ))}
              {items.length === 0 && <li className="muted">No line items recorded.</li>}
            </ul>
          )}
          <dl className="totals">
            <div><dt>Subtotal</dt><dd>{money(order.subtotal)}</dd></div>
            {order.discount > 0 && <div><dt>Discount {order.coupon_code && <code>{order.coupon_code}</code>}</dt><dd>−{money(order.discount)}</dd></div>}
            <div><dt>Shipping</dt><dd>{order.shipping > 0 ? money(order.shipping) : "Free"}</dd></div>
            <div className="grand"><dt>Total</dt><dd>{money(order.amount)}</dd></div>
          </dl>
        </section>

        <section className="card">
          <h3>Customer</h3>
          <p><strong>{order.profiles?.full_name ?? "Customer"}</strong><br /><span className="muted">{order.profiles?.email}</span></p>
          {editAddress ? (
            <AddressForm value={a} busy={busy} onClose={() => setEditAddress(false)}
              onSave={async (next) => { if (await save({ shipping_address: next }, "Address saved")) setEditAddress(false); }} />
          ) : a && (
            <p className="address"><MapPin size={14} />
              <span>{[a.name, a.line1, a.line2, [a.city, a.state, a.pincode].filter(Boolean).join(", "), a.phone].filter(Boolean).join("\n")}</span>
            </p>
          )}
          {!editAddress && !booked && (order.status === "pending" || order.status === "processing") && (
            <button className="btn ghost sm" onClick={() => setEditAddress(true)}>{a ? "Edit address" : "Add address"}</button>
          )}
        </section>

        <section className="card">
          <h3>Payments</h3>
          {payments.map((p) => (
            <div key={p.id} className="pay-row">
              <span className="upper">{p.method}</span>
              <span>{money(p.amount)}</span>
              <Status value={p.status} />
              {p.status === "pending" && <button className="btn ghost sm" onClick={() => markPaid(p)}>Mark received</button>}
            </div>
          ))}
          {payments.length === 0 && <p className="muted">No payment records.</p>}
        </section>

        <section className="card">
          <h3>Timeline</h3>
          <ul className="timeline">
            {events.map((e) => (
              <li key={e.id}>
                <Status value={e.status} />
                <span>{date(e.created_at, true)}</span>
                {e.note && <small>{e.note}</small>}
              </li>
            ))}
            {events.length === 0 && <li className="muted">No history yet.</li>}
          </ul>
        </section>
      </div>
    </Overlay>
  );
}

// pending → processing → shipped → delivered, with the time each step happened
function OrderProgress({ order }: { order: Order }) {
  const cancelled = order.status === "cancelled";
  const reached = order.status === "completed" ? ORDER_FLOW.length - 1 : ORDER_FLOW.indexOf(order.status as (typeof ORDER_FLOW)[number]);
  // a cancelled order shows how far it got before it stopped
  const last = cancelled ? (order.shipped_at ? 2 : 0) : reached;
  const when: Partial<Record<(typeof ORDER_FLOW)[number], string | null>> = {
    pending: order.created_at, shipped: order.shipped_at, delivered: order.delivered_at,
  };
  return (
    <div className="field">
      <span className="field-label">
        Status <Status value={order.status} />
        {cancelled && order.cancel_reason && <small className="muted"> · {order.cancel_reason}</small>}
      </span>
      <ol className={cancelled ? "flow cancelled" : "flow"}>
        {ORDER_FLOW.map((s, i) => (
          <li key={s} className={[i <= last && "done", i === last && !cancelled && "now"].filter(Boolean).join(" ")}>
            <span className="dot" />
            {s}
            {i <= last && when[s] && <small>{date(when[s]!)}</small>}
          </li>
        ))}
      </ol>
    </div>
  );
}
