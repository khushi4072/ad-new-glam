import { useMemo } from "react";
import { supabase } from "../lib/supabase";
import { date, errorText, money } from "../lib/format";
import { useParam } from "../lib/router";
import { PAYMENT_STATUSES, type PageKey, type Payment, type PaymentStatus } from "../types";
import { DataTable, PageHeader, Segmented, Toolbar, useRows, useUi } from "../components/ui";

export function PaymentsPage({ navigate }: { navigate: (p: PageKey, params?: Record<string, string>) => void }) {
  const { toast, confirm } = useUi();
  const [q, setQ] = useParam("q");
  const [status, setStatus] = useParam("status", "all");
  const { rows, setRows, loading, error, reload } = useRows<Payment>(
    () => supabase.from("payments").select("*, orders(number)").order("created_at", { ascending: false }),
  );
  const filtered = useMemo(() => rows.filter((p) =>
    (status === "all" || p.status === status) &&
    (!q || `${p.orders?.number ?? ""} ${p.method} ${p.provider_reference ?? ""}`.toLowerCase().includes(q.toLowerCase().replace("#", ""))),
  ), [rows, q, status]);
  const received = rows.filter((p) => p.status === "succeeded").reduce((s, p) => s + Number(p.amount), 0);
  const waiting = rows.filter((p) => p.status === "pending").reduce((s, p) => s + Number(p.amount), 0);

  const change = async (p: Payment, next: PaymentStatus) => {
    if (next === "refunded" && !(await confirm({ title: "Mark as refunded?", body: "This only records the refund. Send the money back through your payment provider.", confirm: "Mark refunded", danger: true }))) return;
    const { error: err } = await supabase.from("payments").update({ status: next }).eq("id", p.id);
    if (err) return toast(errorText(err), { tone: "error" });
    setRows((list) => list.map((x) => (x.id === p.id ? { ...x, status: next } : x)));
    toast(`Payment marked ${next}`);
  };

  return (
    <div className="page">
      <PageHeader eyebrow="Sales" title="Payments" subtitle={`${money(received)} received · ${money(waiting)} waiting`} />
      <section className="panel">
        <Toolbar search={q} onSearch={setQ} placeholder="Order #, method or reference…">
          <Segmented label="Status" value={status} onChange={setStatus} options={[{ value: "all", label: "All" }, ...PAYMENT_STATUSES.map((s) => ({ value: s, label: s[0].toUpperCase() + s.slice(1) }))]} />
        </Toolbar>
        <DataTable headers={["Order", "Amount", "Method", "Reference", "Status", "Date"]} loading={loading} error={error} onRetry={reload} empty={filtered.length === 0}>
          {filtered.map((p) => (
            <tr key={p.id}>
              <td><button className="link-btn" onClick={() => navigate("orders", { open: p.order_id })}>#{p.orders?.number ?? p.order_id.slice(0, 8)}</button></td>
              <td><strong>{money(p.amount)}</strong></td>
              <td className="upper">{p.method}</td>
              <td><code>{p.provider_reference ?? "—"}</code></td>
              <td>
                <select className={`status-select ${p.status}`} aria-label="Payment status" value={p.status} onChange={(e) => change(p, e.target.value as PaymentStatus)}>
                  {PAYMENT_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </td>
              <td>{date(p.created_at, true)}</td>
            </tr>
          ))}
        </DataTable>
      </section>
    </div>
  );
}
