import { useEffect, useState } from "react";
import { ExternalLink, Printer, RefreshCw } from "lucide-react";
import { supabase } from "../lib/supabase";
import { delhivery } from "../lib/delhivery";
import { date, errorText } from "../lib/format";
import type { Address, Order } from "../types";
import { Field, Overlay, useUi } from "./ui";

/** Book with Delhivery; once booked: label, live status, cancel. */
export function DelhiveryShipment({ order, onChanged }: { order: Order; onChanged: () => void }) {
  const { toast, confirm } = useUi();
  const [busy, setBusy] = useState(false);
  const [weight, setWeight] = useState("");
  const [unweighed, setUnweighed] = useState<string[]>([]);

  // suggest the weight from the products
  useEffect(() => {
    if (order.delhivery_waybill) return;
    let live = true;
    supabase.from("order_items").select("name, quantity, products(weight_grams)").eq("order_id", order.id)
      .returns<{ name: string; quantity: number; products: { weight_grams: number | null } | null }[]>()
      .then(({ data }) => {
        if (!live || !data) return;
        const total = data.reduce((sum, i) => sum + (i.products?.weight_grams ?? 0) * i.quantity, 0);
        setWeight((w) => w || (total ? String(total) : ""));
        setUnweighed(data.filter((i) => !i.products?.weight_grams).map((i) => i.name));
      });
    return () => { live = false; };
  }, [order.id, order.delhivery_waybill]);

  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    try {
      const done = await work();
      if (done) toast(done);
    } catch (e) {
      toast(errorText(e), { tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const book = () => run(async () => {
    const { waybill, env } = await delhivery("book", { order_id: order.id, weight: Number(weight) });
    onChanged();
    return `Booked with Delhivery${env === "staging" ? " (TEST, no real pickup)" : ""}: AWB ${waybill}`;
  });

  const label = () => {
    // opened before the request: browsers block a tab opened after an await
    const tab = window.open("", "_blank");
    if (tab) tab.opener = null;
    run(async () => {
      try {
        const { url } = await delhivery("label", { order_id: order.id });
        if (!tab) throw new Error("Allow pop-ups for this site to open the label");
        tab.location.href = url;
        return null;
      } catch (e) { tab?.close(); throw e; }
    });
  };

  const sync = () => run(async () => {
    const { status } = await delhivery("sync", { order_id: order.id });
    onChanged();
    return `Delhivery says: ${status}`;
  });

  const cancel = async () => {
    if (!(await confirm({ title: "Cancel the Delhivery shipment?", body: "The label stops working. The order stays in processing and can be booked again.", confirm: "Cancel shipment", danger: true }))) return;
    run(async () => { await delhivery("cancel", { order_id: order.id }); onChanged(); return "Shipment cancelled"; });
  };

  if (!order.delhivery_waybill) {
    return (
      <form className="stack" onSubmit={(e) => { e.preventDefault(); book(); }}>
        <Field label="Packed weight (g)" hint={unweighed.length ? `No weight saved for: ${unweighed.join(", ")}. Check the total.` : "Added up from the products. Include the box."}>
          <input className="input" type="number" min={1} max={50000} step={1} required value={weight} onChange={(e) => setWeight(e.target.value)} />
        </Field>
        <div className="next-step"><button className="btn primary" disabled={busy}>{busy ? "Booking…" : "Book with Delhivery"}</button></div>
      </form>
    );
  }
  return (
    <div className="stack">
      <p className="track">
        Delhivery · <code>{order.delhivery_waybill}</code>
        {order.tracking_url && <> · <a href={order.tracking_url} target="_blank" rel="noreferrer">Track <ExternalLink size={12} /></a></>}
        <br />
        <span className="muted">{order.courier_status ?? "Booked"}{order.courier_status_at && ` · ${date(order.courier_status_at, true)}`}</span>
      </p>
      <div className="next-step">
        {order.status === "processing" && <button className="btn primary" disabled={busy} onClick={label}><Printer size={15} /> Print label</button>}
        <button className="btn ghost" disabled={busy} onClick={sync}><RefreshCw size={15} /> Refresh status</button>
        {order.status === "processing" && <button className="btn ghost cancel" disabled={busy} onClick={cancel}>Cancel shipment</button>}
      </div>
    </div>
  );
}

/** One pickup per warehouse per day covers every booked parcel. */
export function PickupDialog({ ready, onClose }: { ready: number; onClose: () => void }) {
  const { toast } = useUi();
  const [day, setDay] = useState(() => new Date().toLocaleDateString("en-CA")); // yyyy-mm-dd, local
  const [time, setTime] = useState("16:00");
  const [packages, setPackages] = useState(String(ready || 1));
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    try {
      const { pickup_id } = await delhivery("pickup", { date: day, time, packages: Number(packages) });
      toast(`Pickup requested: #${pickup_id}`);
      onClose();
    } catch (e) {
      toast(errorText(e), { tone: "error" });
      setBusy(false);
    }
  };

  return (
    <Overlay title="Request a Delhivery pickup" variant="dialog" onClose={onClose}>
      <form className="dialog-body stack" onSubmit={(e) => { e.preventDefault(); submit(); }}>
        <p>One request a day covers all packed parcels. {ready} booked and waiting.</p>
        <Field label="Date"><input className="input" type="date" required min={new Date().toLocaleDateString("en-CA")} value={day} onChange={(e) => setDay(e.target.value)} /></Field>
        <Field label="Time"><input className="input" type="time" required value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Packages"><input className="input" type="number" min={1} required value={packages} onChange={(e) => setPackages(e.target.value)} /></Field>
        <div className="dialog-actions">
          <button type="button" className="btn ghost" onClick={onClose}>Close</button>
          <button className="btn primary" disabled={busy}>Request pickup</button>
        </div>
      </form>
    </Overlay>
  );
}

const ADDRESS_FIELDS: [keyof Address, string][] = [
  ["name", "Name"], ["phone", "Mobile"], ["line1", "Address line 1"], ["line2", "Address line 2"],
  ["city", "City"], ["state", "State"], ["pincode", "Pincode"],
];

/** Checkout doesn't force a full address, but a courier needs one. */
export function AddressForm({ value, busy, onSave, onClose }: { value: Address | null; busy: boolean; onSave: (a: Address) => void; onClose: () => void }) {
  const [a, setA] = useState<Address>(value ?? {});
  return (
    <form className="ship-form" onSubmit={(e) => { e.preventDefault(); onSave(a); }}>
      {ADDRESS_FIELDS.map(([key, label]) => (
        <Field key={key} label={label} wide={key.startsWith("line")}>
          <input className="input" required={key !== "line2"} value={a[key] ?? ""} onChange={(e) => setA({ ...a, [key]: e.target.value })}
            {...(key === "pincode" && { inputMode: "numeric", pattern: "[1-9][0-9]{5}", title: "6-digit pincode" })}
            {...(key === "phone" && { type: "tel" })} />
        </Field>
      ))}
      <div className="next-step wide">
        <button className="btn primary" disabled={busy}>Save address</button>
        <button type="button" className="btn ghost" onClick={onClose}>Close</button>
      </div>
    </form>
  );
}
