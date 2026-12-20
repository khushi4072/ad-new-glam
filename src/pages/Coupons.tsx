import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Copy, Pencil, Trash2 } from "lucide-react";
import { supabase } from "../lib/supabase";
import { date, errorText, money } from "../lib/format";
import { useParam } from "../lib/router";
import type { Coupon } from "../types";
import { DataTable, Field, Overlay, PageHeader, Segmented, Status, Switch, Toolbar, useRows, useUi } from "../components/ui";

type Draft = Omit<Coupon, "id" | "created_at" | "used_count"> & { id?: string };
const blank = (): Draft => ({ code: "", discount_type: "percent", discount_value: 10, min_order_amount: 0, max_uses: null, starts_at: null, expires_at: null, active: true });

const couponState = (c: Coupon) => {
  if (!c.active) return "inactive";
  if (c.expires_at && new Date(c.expires_at) < new Date()) return "expired";
  if (c.starts_at && new Date(c.starts_at) > new Date()) return "scheduled";
  if (c.max_uses && c.used_count >= c.max_uses) return "used up";
  return "active";
};
// <input type="datetime-local"> wants local time without a zone
const toLocal = (iso: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : "");

export function CouponsPage() {
  const { toast, confirm } = useUi();
  const [q, setQ] = useParam("q");
  const [tab, setTab] = useParam("state", "all");
  const [isNew, setIsNew] = useParam("new");
  const [editing, setEditing] = useState<Draft | null>(null);
  const { rows, loading, error, reload } = useRows<Coupon>(() => supabase.from("coupons").select("*").order("created_at", { ascending: false }));

  useEffect(() => { if (isNew) { setEditing(blank()); setIsNew(""); } }, [isNew, setIsNew]);
  const filtered = useMemo(() => rows.filter((c) => (tab === "all" || couponState(c) === tab) && (!q || c.code.toLowerCase().includes(q.toLowerCase()))), [rows, q, tab]);

  const remove = async (c: Coupon) => {
    if (!(await confirm({ title: `Delete ${c.code}?`, body: "Orders that already used it keep their discount.", confirm: "Delete", danger: true }))) return;
    const { error: err } = await supabase.from("coupons").delete().eq("id", c.id);
    if (err) return toast(errorText(err), { tone: "error" });
    toast("Coupon deleted"); reload();
  };

  return (
    <div className="page">
      <PageHeader eyebrow="Marketing" title="Coupons" subtitle="Shoppers enter these at checkout. The database checks every rule, not the browser." action="Add coupon" onAction={() => setEditing(blank())} />
      <section className="panel">
        <Toolbar search={q} onSearch={setQ} placeholder="Search codes…">
          <Segmented label="State" value={tab} onChange={setTab} options={[
            { value: "all", label: "All" }, { value: "active", label: "Active" }, { value: "scheduled", label: "Scheduled" }, { value: "expired", label: "Expired" }, { value: "inactive", label: "Off" },
          ]} />
        </Toolbar>
        <DataTable headers={["Code", "Discount", "Min. order", "Used", "Valid", "State", ""]} loading={loading} error={error} onRetry={reload} empty={filtered.length === 0}>
          {filtered.map((c) => (
            <tr key={c.id}>
              <td><button className="code-chip" onClick={() => { navigator.clipboard?.writeText(c.code); toast(`${c.code} copied`, { tone: "info" }); }}><Copy size={12} />{c.code}</button></td>
              <td><strong>{c.discount_type === "percent" ? `${c.discount_value}% off` : `${money(c.discount_value)} off`}</strong></td>
              <td>{c.min_order_amount > 0 ? money(c.min_order_amount) : "None"}</td>
              <td>
                {c.used_count}{c.max_uses ? ` / ${c.max_uses}` : ""}
                {c.max_uses && <span className="meter"><span style={{ "--p": c.used_count / c.max_uses } as React.CSSProperties} /></span>}
              </td>
              <td><small>{c.starts_at ? date(c.starts_at) : "Now"} → {c.expires_at ? date(c.expires_at) : "No end"}</small></td>
              <td><Status value={couponState(c)} /></td>
              <td className="row-actions">
                <button className="icon-btn" aria-label={`Edit ${c.code}`} onClick={() => setEditing(c)}><Pencil size={16} /></button>
                <button className="icon-btn danger" aria-label={`Delete ${c.code}`} onClick={() => remove(c)}><Trash2 size={16} /></button>
              </td>
            </tr>
          ))}
        </DataTable>
      </section>
      {editing && <CouponEditor initial={editing} onClose={() => setEditing(null)} onSaved={(m) => { toast(m); setEditing(null); reload(); }} />}
    </div>
  );
}

function CouponEditor({ initial, onClose, onSaved }: { initial: Draft; onClose: () => void; onSaved: (m: string) => void }) {
  const { toast } = useUi();
  const [f, setF] = useState(initial);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (f.discount_type === "percent" && f.discount_value > 100) return toast("A percentage can't be more than 100.", { tone: "error" });
    setBusy(true);
    const { id, ...rest } = f;
    const row = { ...rest, code: f.code.trim().toUpperCase().replace(/\s+/g, ""), max_uses: f.max_uses || null };
    const { error } = id ? await supabase.from("coupons").update(row).eq("id", id) : await supabase.from("coupons").insert(row);
    setBusy(false);
    if (error) return toast(error.code === "23505" ? "That code already exists." : errorText(error), { tone: "error" });
    onSaved(id ? "Coupon updated" : "Coupon created");
  };

  return (
    <Overlay title={f.id ? `Edit ${f.code}` : "New coupon"} onClose={onClose} footer={<>
      <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
      <button className="btn primary" form="coupon-form" disabled={busy}>{busy ? "Saving…" : "Save coupon"}</button>
    </>}>
      <form id="coupon-form" className="form" onSubmit={save}>
        <Field label="Code" hint="Shoppers type this. Saved in capitals." wide><input className="input mono" required value={f.code} onChange={(e) => set("code", e.target.value.toUpperCase())} /></Field>
        <Field label="Type">
          <select className="input" value={f.discount_type} onChange={(e) => set("discount_type", e.target.value as Draft["discount_type"])}>
            <option value="percent">Percentage</option><option value="fixed">Fixed amount (₹)</option>
          </select>
        </Field>
        <Field label={f.discount_type === "percent" ? "Percent off" : "Rupees off"}><input className="input" type="number" min="1" required value={f.discount_value} onChange={(e) => set("discount_value", Number(e.target.value))} /></Field>
        <Field label="Minimum order (₹)"><input className="input" type="number" min="0" value={f.min_order_amount} onChange={(e) => set("min_order_amount", Number(e.target.value))} /></Field>
        <Field label="Usage limit" hint="Empty means unlimited"><input className="input" type="number" min="1" value={f.max_uses ?? ""} onChange={(e) => set("max_uses", e.target.value ? Number(e.target.value) : null)} /></Field>
        <Field label="Starts"><input className="input" type="datetime-local" value={toLocal(f.starts_at)} onChange={(e) => set("starts_at", e.target.value ? new Date(e.target.value).toISOString() : null)} /></Field>
        <Field label="Ends"><input className="input" type="datetime-local" value={toLocal(f.expires_at)} onChange={(e) => set("expires_at", e.target.value ? new Date(e.target.value).toISOString() : null)} /></Field>
        <div className="wide switch-row"><Switch label="Coupon is on" checked={f.active} onChange={(v) => set("active", v)} /></div>
      </form>
    </Overlay>
  );
}
